import { fetchWithAuth, checkAuth } from './auth.js?v=5.1.1';
import { openStoryLegalFormsModal } from './js/legal_forms_modal.js?v=5.5.6';

function formatStoryDate(dateInput) {
    if (!dateInput) return '—';
    const date = dateInput._seconds ? new Date(dateInput._seconds * 1000) : new Date(dateInput);
    if (isNaN(date.getTime())) return '—';

    const day = date.getDate().toString().padStart(2, '0');
    const month = date.toLocaleString('default', { month: 'long' });
    const year = date.getFullYear();

    return `${day} ${month} ${year}`;
}

document.addEventListener('DOMContentLoaded', async () => {
    const user = await checkAuth();
    
    // Initialize standardized Nav Bar
    window.auth.initNavBar(user);

    const proposalsList = document.getElementById('proposalsList');
    const tableLoading = document.getElementById('tableLoading');

    const LEZANNE_EMAIL = 'lezanne@carteblanche.co.za';
    const masqTarget = window.auth?.getMasqueradeTarget ? window.auth.getMasqueradeTarget() : null;
    const cacheKey = (masqTarget && (masqTarget.uid || masqTarget.email || masqTarget.name))
        ? `proposals_cache_v2_masq_${masqTarget.uid || masqTarget.email || masqTarget.name}`
        : `proposals_cache_v2_${user?.realUid || user?.uid || 'anon'}`;

    function isStoryLinkedToLezanne(p, lezanneUid) {
        if (!p) return false;
        const prodEmail = String(p.producerEmail || p.producer_email || '').toLowerCase().trim();
        if (prodEmail && prodEmail !== 'unknown' && prodEmail !== LEZANNE_EMAIL) return false;

        const subEmail = String(p.submittedByEmail || '').toLowerCase().trim();
        if (subEmail && subEmail !== 'unknown' && subEmail !== 'imported@carteblanche.co.za' && subEmail !== LEZANNE_EMAIL) return false;

        const subBy = String(p.submittedBy || '').trim();
        const subByLower = subBy.toLowerCase();
        if (subBy && subBy !== 'HISTORICAL_IMPORT' && subByLower !== 'unknown') {
            if (lezanneUid && subBy !== lezanneUid && subByLower !== LEZANNE_EMAIL) return false;
            if (!lezanneUid && subBy.includes('@') && subByLower !== LEZANNE_EMAIL) return false;
        }

        const prodName = String(p.producerName || p.producer || '').toLowerCase().trim();
        if (prodName && prodName !== 'unknown' && !prodName.includes('lezanne')) return false;

        const histName = String(p.historicalSubmitterName || '').toLowerCase().trim();
        if (histName && histName !== 'unknown' && !histName.includes('lezanne')) return false;

        const subFullName = `${p.submittedByName || ''} ${p.submittedBySurname || ''}`.toLowerCase().trim();
        if (subFullName && subFullName !== 'unknown' && !subFullName.includes('lezanne')) return false;

        let csProducerLinked = false;
        const crew = p.details?.callSheet?.crew;
        if (Array.isArray(crew)) {
            for (const member of crew) {
                if (!member || String(member.role || '').toLowerCase().trim() !== 'producer') continue;
                const mEmail = String(member.email || '').toLowerCase().trim();
                const mName = `${member.name || ''} ${member.surname || ''}`.toLowerCase().trim();
                if (mEmail && mEmail !== LEZANNE_EMAIL) return false;
                if (mName && !mName.includes('lezanne')) return false;
                if (mEmail === LEZANNE_EMAIL || mName.includes('lezanne')) csProducerLinked = true;
            }
        }

        return Boolean(
            (lezanneUid && subBy === lezanneUid) ||
            subByLower === LEZANNE_EMAIL ||
            subEmail === LEZANNE_EMAIL ||
            prodEmail === LEZANNE_EMAIL ||
            prodName.includes('lezanne') ||
            histName.includes('lezanne') ||
            subFullName.includes('lezanne') ||
            csProducerLinked
        );
    }

    function isStoryLinkedToTargetUser(p, target) {
        if (!p || !target) return false;
        const tUid = String(target.uid || '').trim();
        const tEmail = String(target.email || '').toLowerCase().trim();
        if (tEmail === LEZANNE_EMAIL) {
            return isStoryLinkedToLezanne(p, tUid);
        }

        const tName = String(target.name || '').toLowerCase().trim();
        const nameParts = tName.split(/\s+/).filter(Boolean);
        const tFirst = String(target.firstName || nameParts[0] || '').toLowerCase().trim();
        const tLast = String(target.lastName || nameParts.slice(1).join(' ') || '').toLowerCase().trim();

        const submitterDisplay = ((p.submittedByName && p.submittedBySurname)
            ? `${p.submittedByName} ${p.submittedBySurname}`
            : (p.historicalSubmitterName || p.producerName || p.producer || p.submittedByName || '')).toLowerCase().trim();

        if (submitterDisplay && submitterDisplay !== 'unknown' && !submitterDisplay.includes('@')) {
            if (tName && submitterDisplay === tName) return true;
            if (tFirst && tLast && submitterDisplay.includes(tFirst) && submitterDisplay.includes(tLast)) return true;
            if (tName || (tFirst && tLast)) {
                return false;
            }
        }

        const subBy = String(p.submittedBy || '').trim();
        const subEmail = String(p.submittedByEmail || '').toLowerCase().trim();
        const prodEmail = String(p.producerEmail || p.producer_email || '').toLowerCase().trim();

        if (tUid && tUid !== 'HISTORICAL_IMPORT' && subBy === tUid) return true;
        if (tEmail && (subBy.toLowerCase() === tEmail || subEmail === tEmail || prodEmail === tEmail)) return true;

        const crew = p.details?.callSheet?.crew;
        if (Array.isArray(crew)) {
            for (const member of crew) {
                if (!member) continue;
                if (tEmail && member.email && String(member.email).toLowerCase().trim() === tEmail) return true;
                if (String(member.role || '').toLowerCase().trim() === 'producer' && tFirst && tLast) {
                    const mName = `${member.name || ''} ${member.surname || ''}`.toLowerCase().trim();
                    if (mName && mName.includes(tFirst) && mName.includes(tLast)) return true;
                }
            }
        }

        return false;
    }

    function filterProposalsForUser(proposals) {
        if (!Array.isArray(proposals)) return [];
        const currentTarget = window.auth?.getMasqueradeTarget ? window.auth.getMasqueradeTarget() : masqTarget;
        const isMasqUserView = Boolean(currentTarget && (currentTarget.uid || currentTarget.email || currentTarget.name) && (currentTarget.viewMode || 'user') === 'user');
        if (isMasqUserView) {
            return proposals.filter(p => isStoryLinkedToTargetUser(p, currentTarget));
        }
        if (String(user?.realEmail || user?.email || '').toLowerCase().trim() === LEZANNE_EMAIL) {
            return proposals.filter(p => isStoryLinkedToLezanne(p, user?.realUid || user?.uid));
        }
        return proposals;
    }

    // 1. Try to load from cache immediately for "Instant" feel
    const cachedData = localStorage.getItem(cacheKey);
    if (cachedData) {
        try {
            const proposals = filterProposalsForUser(JSON.parse(cachedData));
            renderProposals(proposals);
        } catch (e) {
            console.error("Cache parse error:", e);
        }
    }

    try {
        const [propRes, scriptRes] = await Promise.all([
            fetchWithAuth('/api/proposals'),
            fetchWithAuth('/api/list-user-scripts')
        ]);
        
        const propData = await propRes.json();
        const scriptData = await scriptRes.json();

        if (propData.success) {
            const proposals = filterProposalsForUser(propData.proposals);
            // Update cache (proposals only for now)
            localStorage.setItem(cacheKey, JSON.stringify(proposals));
            renderProposals(proposals);
        } else {
            if (!cachedData) showError(propData.error || 'Failed to load proposals.');
        }

        if (scriptData.success && scriptData.scripts && scriptData.scripts.length > 0) {
            document.getElementById('scriptsSection').classList.remove('hidden');
            renderScripts(scriptData.scripts);
        }
    } catch (err) {
        console.error('Error fetching dashboard data:', err);
        if (!cachedData) showError('An error occurred while loading data.');
    } finally {
        if (tableLoading) tableLoading.style.display = 'none';
    }

    function renderScripts(scripts) {
        const scriptsList = document.getElementById('scriptsList');
        scriptsList.innerHTML = scripts.map((s, index) => {
            const submittedAt = formatStoryDate(s.submittedAt);
            return `
                <tr>
                    <td data-label="#" style="text-align: center; font-weight: 600; color: var(--text-muted); width: 40px;">${index + 1}</td>
                    <td data-label="Status" style="text-align: center; width: 120px;">
                        <span class="status-badge pending">Pending</span>
                    </td>
                    <td data-label="Script Title" class="col-title" style="font-weight: 600; color: var(--text-main);">${s.story_title || 'Untitled Script'}</td>
                    <td data-label="Comm #" style="text-align: center; width: 100px; font-weight: 700; color: var(--primary);">${s.commissionNumber || '—'}</td>
                    <td data-label="Duration" style="text-align: center; width: 120px; font-size: 0.85rem;">${s.duration || '—'}</td>
                    <td data-label="Submitted" style="text-align: center; font-size: 0.85rem; color: var(--text-muted); width: 140px;">${submittedAt}</td>
                    <td data-label="Actions" style="text-align: center; width: 200px;">
                        <div style="display: flex; gap: 0.5rem; justify-content: center; align-items: center;">
                            <a href="final_script.html?id=${s.id}" class="btn-admin-cell primary" style="text-decoration: none; font-size: 0.75rem; white-space: nowrap; padding: 0.5rem 0.8rem;">
                                ✏️ Edit
                            </a>
                            <button class="btn-admin-cell danger" style="font-size: 0.75rem; white-space: nowrap; padding: 0.5rem 0.8rem;" onclick="window.deleteSubmission('${s.id}', '${(s.storyName || 'Untitled').replace(/'/g, "\\'")}')">
                                🗑️
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    window.deleteSubmission = async (id, title) => {
        if (!confirm(`Are you sure you want to delete this script "${title}"?\n\nThis action cannot be undone.`)) return;
        try {
            const response = await fetchWithAuth('/api/delete-submission', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id })
            });

            if (!response.ok) {
                const text = await response.text();
                throw new Error(`Server error (${response.status}): ${text.substring(0, 100)}`);
            }

            const result = await response.json();
            if (result.success) window.location.reload();
            else alert('Failed to delete: ' + result.error);
        } catch (err) {
            alert('An error occurred while deleting: ' + err.message);
        }
    };

    function renderProposals(proposals) {
        if (!proposals || proposals.length === 0) {
            proposalsList.innerHTML = `
                <tr>
                    <td colspan="5" style="text-align: center; padding: 3rem; color: var(--text-muted);">
                        No proposals found. Click "New Proposal" to get started.
                    </td>
                </tr>
            `;
            return;
        }

        const getProposalTimestamp = (p) => {
            const raw = p?.submittedAt || p?.acceptedAt || p?.paidAt || p?.lastUpdatedAt;
            if (!raw) return 0;
            if (typeof raw === 'number') return raw < 1e12 ? raw * 1000 : raw;
            if (typeof raw.toMillis === 'function') return raw.toMillis();
            if (typeof raw._seconds === 'number') return raw._seconds * 1000 + Math.floor((raw._nanoseconds || 0) / 1e6);
            if (typeof raw.seconds === 'number') return raw.seconds * 1000 + Math.floor((raw.nanoseconds || 0) / 1e6);
            const parsed = new Date(raw).getTime();
            return isNaN(parsed) ? 0 : parsed;
        };

        const sorted = [...proposals].sort((a, b) => {
            return getProposalTimestamp(b) - getProposalTimestamp(a);
        });

        proposalsList.innerHTML = sorted.map((p, index) => {
            const status = p.status || 'pending';
            let statusLabel = 'Pending';
            let statusClass = 'pending';

            if (status === 'accepted' || status === 'paid') {
                statusLabel = 'Commissioned';
                statusClass = 'accepted';
            } else if (status === 'rejected') {
                statusLabel = 'Rejected';
                statusClass = 'rejected';
            }

            const lastMod = formatStoryDate(p.submittedAt || p.acceptedAt || p.paidAt || p.lastUpdatedAt);
            const deliveryDate = p.acceptanceDetails?.deliveryDate ? formatStoryDate(p.acceptanceDetails.deliveryDate) : '—';
            
            return `
                <tr>
                    <td data-label="#" style="text-align: center; font-weight: 600; color: var(--text-muted); width: 40px;">${index + 1}</td>
                    <td data-label="Status" style="text-align: center; width: 120px;">
                        <span class="status-badge ${statusClass}">${statusLabel}</span>
                    </td>
                    <td data-label="Story Title" class="col-title" style="font-weight: 600; color: var(--text-main);">
                        <div style="display: flex; align-items: center; gap: 0.5rem;">
                            ${p.story_title || 'Untitled Story'}
                            ${(status === 'accepted' || status === 'paid') ? `
                                <a href="commission_agreement.html?id=${p.id}" target="_blank" title="Commission Agreement" style="text-decoration: none; filter: grayscale(1); opacity: 0.7; transition: all 0.2s;" onmouseover="this.style.opacity='1'; this.style.filter='none'" onmouseout="this.style.opacity='0.7'; this.style.filter='grayscale(1)'">⚖️</a>
                            ` : ''}
                        </div>
                    </td>
                    <td data-label="Comm #" style="text-align: center; width: 100px; font-weight: 700; color: var(--primary);">${p.commissionNumber || '—'}</td>
                    <td data-label="Delivery" style="text-align: center; width: 120px; font-size: 0.85rem;">${deliveryDate}</td>
                    <td data-label="Last Modified" style="text-align: center; font-size: 0.85rem; color: var(--text-muted); width: 140px;">${lastMod}</td>
                        <div style="display: flex; gap: 0.5rem; justify-content: center; align-items: center; flex-wrap: wrap;">
                            <a href="proposal.html?id=${p.id}" class="btn-admin-cell primary" style="text-decoration: none; font-size: 0.75rem; white-space: nowrap; padding: 0.4rem 0.6rem;">
                                ✏️ Edit
                            </a>
                            <a href="proposal.html?id=${p.id}&view=text" class="btn-admin-cell secondary" style="text-decoration: none; font-size: 0.75rem; white-space: nowrap; padding: 0.4rem 0.6rem;">
                                📄 View
                            </a>
                            ${(status !== 'rejected') ? `
                                <button class="btn-admin-cell info" style="font-size: 0.75rem; white-space: nowrap; padding: 0.4rem 0.6rem; background: #0284c7; color: white;" onclick="window.viewStoryLegalForms('${p.id}', '${p.commissionNumber || ''}', '${(p.story_title || 'Untitled').replace(/'/g, "\\'")}')" title="View or import signed releases & legal forms for this story">
                                    📑 Releases
                                </button>
                            ` : ''}
                            <button class="btn-admin-cell danger" style="font-size: 0.75rem; white-space: nowrap; padding: 0.4rem 0.6rem;" onclick="window.deleteProposal('${p.id}', '${(p.story_title || 'Untitled').replace(/'/g, "\\'")}')">
                                🗑️
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    function showError(msg) {
        proposalsList.innerHTML = `
            <tr>
                <td colspan="5" style="text-align: center; padding: 3rem; color: var(--danger);">
                    ${msg}
                </td>
            </tr>
        `;
    }

    window.deleteProposal = async (id, title) => {
        if (!confirm(`Are you sure you want to delete the proposal "${title}"?\n\nThis action cannot be undone.`)) return;

        try {
            const response = await fetchWithAuth('/api/delete-proposal', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id })
            });

            if (!response.ok) {
                const text = await response.text();
                throw new Error(`Server error (${response.status}): ${text.substring(0, 100)}`);
            }

            const result = await response.json();
            if (result.success) {
                // Refresh the list
                window.location.reload();
            } else {
                alert('Failed to delete proposal: ' + (result.error || 'Unknown error'));
            }
        } catch (err) {
            console.error('Delete error:', err);
            alert('An error occurred while deleting the proposal: ' + err.message);
        }
    };

    // Modal to view all releases and legal forms associated with this story
    window.viewStoryLegalForms = async (proposalId, commNum, storyTitle) => {
        return openStoryLegalFormsModal({ proposalId, commNum, storyTitle });
    };

    window.deleteStoryLegalForm = async (formId, contributorName, formType, btnEl) => {
        const confirmMsg = `Are you sure you want to permanently delete this ${formType} for "${contributorName}"?\n\nThis will remove the submission and all attached signed documents from the server. This action cannot be undone.`;
        if (!confirm(confirmMsg)) return;

        const rowEl = btnEl.closest('.legal-form-item');
        const origContent = btnEl.innerHTML;
        btnEl.disabled = true;
        btnEl.innerHTML = '<span class="spinner-small" style="display:inline-block; vertical-align:middle; width:12px; height:12px; border-width:2px; margin-right:4px;"></span> Deleting...';

        try {
            const res = await fetchWithAuth('/api/admin/delete-legal-form', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: formId })
            });

            const data = await res.json();
            if (!res.ok || !data.success) {
                throw new Error(data.error || 'Failed to delete form');
            }

            if (rowEl) {
                rowEl.style.transition = 'all 0.3s ease';
                rowEl.style.opacity = '0';
                rowEl.style.transform = 'translateX(20px)';
                setTimeout(() => {
                    const listContainer = rowEl.parentElement;
                    rowEl.remove();
                    if (listContainer && listContainer.children.length === 0) {
                        const grandParent = listContainer.parentElement;
                        grandParent.innerHTML = `
                            <div style="text-align: center; padding: 2.5rem 1rem; color: var(--text-muted);">
                                <p style="font-size: 2rem; margin: 0 0 0.5rem;">📄</p>
                                <p style="font-weight: 600; color: var(--text-main); margin-bottom: 0.25rem;">No legal forms recorded</p>
                                <p style="font-size: 0.85rem; max-width: 380px; margin: 0 auto 1.25rem;">All legal release forms for this story have been removed.</p>
                            </div>
                        `;
                    }
                }, 300);
            }
        } catch (err) {
            console.error('Delete legal form failed:', err);
            alert(`Error deleting form: ${err.message}`);
            btnEl.disabled = false;
            btnEl.innerHTML = origContent;
        }
    };
});
