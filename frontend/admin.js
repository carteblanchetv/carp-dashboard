import { app, checkAuth, fetchWithAuth, API_BASE } from './auth.js?v=5.1.1';
import { performSearch, renderSearchResults } from './js/search.js?v=5.1.2';
import { openStoryLegalFormsModal } from './js/legal_forms_modal.js?v=5.5.6';
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const db = getFirestore(app);
const loadingOverlay = document.getElementById('loadingOverlay');
const loadingText = document.getElementById('loadingText');

let globalProposals = [];
let globalSubmissions = null;
let activeProducerFilter = null;
let activeProducerFilterName = '';
let activeTxDateFilter = null;
let activeSearchResultIds = null;
let activeSearchParams = null;
let activeSearchSummary = '';
let searchRequestSeq = 0;
let currentPages = {
    pending: 1,
    commissioned: 1,
    paid: 1,
    decommissioned: 1
};
const PAGE_SIZE = 10;

async function init() {

// Dynamically inject Episode Modal if not present
if (!document.getElementById('episodeModal')) {
    const modalHTML = `
    <div id="episodeModal" class="modal-backdrop">
        <div class="modal-card" style="max-width: 900px;">
            <div class="modal-header">
                <h3 id="episodeModalTitle">Episode: </h3>
                <button class="close-modal" onclick="document.getElementById('episodeModal').classList.remove('active'); document.body.style.overflow = '';">&times;</button>
            </div>
            <div class="modal-body">
                <ul id="episodeModalList" class="episode-modal-list">
                </ul>
            </div>
        </div>
    </div>`;
    document.body.insertAdjacentHTML('beforeend', modalHTML);
}

    try {
        const user = await checkAuth();
        if (!user) return;

        if (window.auth.isEditorialProduction(user)) {
            // Editorial dashboard specific init could go here
        }

        loadProducers(); // Load producers in parallel without blocking proposals

        globalProposals = await loadProposals(user);
        updateStats(globalProposals);

        // Define Change Page Handler
        window.changePage = (type, delta) => {
            currentPages[type] += delta;
            renderProposals(globalProposals, window.auth.isAdmin(user), false);
        };

        // Populate Navigation
        const nameEl = document.getElementById('userNameDisplay');
        const emailEl = document.getElementById('userEmailDisplay');
        if (nameEl) nameEl.textContent = user.displayDisplayName || user.displayName || user.email;
        if (emailEl) emailEl.textContent = user.displayEmail || user.email;

        const gnavAdminBtn = document.getElementById('gnavAdminBtn');
        if (gnavAdminBtn && (window.auth.isAdmin(user) || window.auth.isSuperAdmin(user))) {
            gnavAdminBtn.style.display = 'flex';
        }

        // --- SEARCH LOGIC ---
        const searchInput = document.getElementById('globalSearchInput');
        const toggleBtn = document.getElementById('toggleFiltersBtn');
        const advancedFilters = document.getElementById('advancedFilters');
        const resultsContainer = document.getElementById('searchResults');

        const handleSearch = async (hideDropdownAfter = false) => {
            if (!searchInput) return;
            const params = {
                q: (searchInput.value || '').trim(),
                commNum: (document.getElementById('filterCommNum')?.value || '').trim(),
                uid: (document.getElementById('filterUid')?.value || '').trim(),
                season: (document.getElementById('filterSeason')?.value || '').trim(),
                episode: (document.getElementById('filterEpisode')?.value || '').trim(),
                user: (document.getElementById('filterUser')?.value || '').trim()
            };

            const reqSeq = ++searchRequestSeq;

            if (!params.q && !params.commNum && !params.uid && !params.season && !params.episode && !params.user) {
                if (resultsContainer) resultsContainer.classList.add('hidden');
                if (activeSearchResultIds !== null || activeSearchParams !== null) {
                    activeSearchResultIds = null;
                    activeSearchParams = null;
                    activeSearchSummary = '';
                    currentPages = { pending: 1, commissioned: 1, paid: 1, decommissioned: 1 };
                    updateFilterBarUI(user);
                    renderProposals(globalProposals, window.auth.isAdmin(user), false);
                }
                return;
            }

            const summaryParts = [];
            if (params.q) summaryParts.push(`"${params.q}"`);
            if (params.commNum) summaryParts.push(`Comm #${params.commNum}`);
            if (params.uid) summaryParts.push(`UID ${params.uid}`);
            if (params.season) summaryParts.push(`S${params.season}`);
            if (params.episode) summaryParts.push(`E${params.episode}`);
            if (params.user) summaryParts.push(`Producer: ${params.user}`);

            // Apply instant client-side table filtering across all 4 tables immediately
            activeSearchResultIds = null;
            activeSearchParams = params;
            activeSearchSummary = summaryParts.join(' • ');
            currentPages = { pending: 1, commissioned: 1, paid: 1, decommissioned: 1 };
            updateFilterBarUI(user);
            renderProposals(globalProposals, window.auth.isAdmin(user), false);

            const result = await performSearch(params);
            if (reqSeq !== searchRequestSeq) return; // Ignore stale response

            if (result.success) {
                const matchedResults = Array.isArray(result.results) ? result.results : [];
                if (resultsContainer) {
                    if (hideDropdownAfter) {
                        resultsContainer.classList.add('hidden');
                    } else {
                        renderSearchResults(matchedResults, resultsContainer);
                    }
                }
                activeSearchResultIds = new Set(matchedResults.map(r => r.id));
                currentPages = { pending: 1, commissioned: 1, paid: 1, decommissioned: 1 };
                updateFilterBarUI(user);
                renderProposals(globalProposals, window.auth.isAdmin(user), false);
            }
        };

        if (searchInput) {
            const debouncedSearch = debounce(() => handleSearch(false), 400);
            searchInput.addEventListener('input', debouncedSearch);
            searchInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSearch(true);
                } else if (e.key === 'Escape' && resultsContainer) {
                    resultsContainer.classList.add('hidden');
                }
            });
            document.querySelectorAll('.filter-input').forEach(input => {
                input.addEventListener('input', debouncedSearch);
                input.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSearch(true);
                    }
                });
            });

            if (toggleBtn && advancedFilters) {
                toggleBtn.addEventListener('click', () => {
                    advancedFilters.classList.toggle('hidden');
                    toggleBtn.classList.toggle('active');
                });
            }

            document.addEventListener('click', (e) => {
                if (resultsContainer && !e.target.closest('.search-container-modern')) {
                    resultsContainer.classList.add('hidden');
                }
            });
        }

        // Danger Zone Visibility (Super Admin only)
        const dangerZone = document.getElementById('dangerZone');
        if (dangerZone && window.auth.isSuperAdmin(user)) {
            dangerZone.style.display = 'block';
        }
    } catch (err) {
        console.error("Initialising failed:", err);
    }
}

function prepareProposalsSortKey(proposals) {
    if (!Array.isArray(proposals)) return;
    for (let i = 0; i < proposals.length; i++) {
        const p = proposals[i];
        let ts = 0;
        if (p.txDate) {
            const d = new Date(p.txDate).getTime();
            if (!isNaN(d)) ts = d;
        }
        if (!ts && p.paidAt) {
            const d = p.paidAt._seconds ? p.paidAt._seconds * 1000 : new Date(p.paidAt).getTime();
            if (!isNaN(d)) ts = d;
        }
        p._paidSortTs = ts;
    }
}

async function loadProposals(passedUser = null) {
    const user = passedUser || await window.auth.checkAuth();
    const canDelete = window.auth.isAdmin(user);
    const cacheKey = `carp_admin_proposals_v2_${user?.uid || 'anon'}`;

    // Stale-while-revalidate: render cached proposals immediately if available
    let renderedFromCache = false;
    if (passedUser && globalProposals.length === 0) {
        try {
            const cachedRaw = localStorage.getItem(cacheKey);
            if (cachedRaw) {
                const cached = JSON.parse(cachedRaw);
                if (Array.isArray(cached) && cached.length > 0) {
                    prepareProposalsSortKey(cached);
                    globalProposals = cached;
                    renderProposals(globalProposals, canDelete, true);
                    updateStats(globalProposals);
                    renderedFromCache = true;
                }
            }
        } catch (e) {
            console.warn("Cache read skipped:", e);
        }
    }

    if (!renderedFromCache) {
        loadingOverlay.classList.add('active');
    }

    try {
        const response = await window.auth.fetchWithAuth(`/api/admin/proposals?_cb=${Date.now()}`);
        const result = await response.json();

        if (result.success) {
            prepareProposalsSortKey(result.proposals);
            globalProposals = result.proposals;
            renderProposals(globalProposals, canDelete, true);
            updateStats(globalProposals);
            updateFilterBarUI(user);
            try {
                localStorage.setItem(cacheKey, JSON.stringify(globalProposals));
            } catch (e) {}
            return globalProposals;
        } else {
            throw new Error(result.error || "Failed to fetch proposals");
        }
    } catch (err) {
        console.error("Load proposals failed:", err);
        return globalProposals;
    } finally {
        loadingOverlay.classList.remove('active');
    }
}

async function loadProducers() {
    try {
        const response = await fetchWithAuth('/api/list-producers');
        const data = await response.json();
        if (data.success) {
            window.producersCache = data.producers;
        }
    } catch (err) {
        console.error("Failed to load producers:", err);
    }
}


let showAllEpisodes = false;

function populateEpisodesSidebar(proposals) {
    const sidebarList = document.getElementById('episodesSidebarList');
    if (!sidebarList) return;

    const txDatesMap = new Map();
    proposals.forEach(p => {
        const allDates = Array.isArray(p.txDates) && p.txDates.length > 0 ? p.txDates : (p.txDate ? [p.txDate] : []);
        if (p.txDate && !allDates.includes(p.txDate)) {
            allDates.unshift(p.txDate);
        }
        allDates.forEach(d => {
            if (d) {
                const formatted = formatDate(d);
                if (formatted !== '—' && !txDatesMap.has(formatted)) {
                    const ts = new Date(d).getTime();
                    txDatesMap.set(formatted, isNaN(ts) ? 0 : ts);
                }
            }
        });
    });

    const sortedDates = Array.from(txDatesMap.keys()).sort((a, b) => txDatesMap.get(b) - txDatesMap.get(a));

    sidebarList.innerHTML = '';
    
    if (sortedDates.length === 0) {
        sidebarList.innerHTML = '<li><span style="padding: 0.6rem 0.8rem; display: block; color: var(--text-muted); font-size: 0.9rem;">No episodes yet.</span></li>';
        return;
    }

    const datesToShow = showAllEpisodes ? sortedDates : sortedDates.slice(0, 10);

    datesToShow.forEach(date => {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.textContent = date;
        btn.onclick = () => window.setTxDateFilter(date);
        li.appendChild(btn);
        sidebarList.appendChild(li);
    });

    if (sortedDates.length > 10) {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        if (showAllEpisodes) {
            btn.textContent = 'Show Less';
            btn.onclick = () => {
                showAllEpisodes = false;
                populateEpisodesSidebar(proposals);
            };
        } else {
            btn.textContent = 'View All Episodes';
            btn.onclick = () => {
                showAllEpisodes = true;
                populateEpisodesSidebar(proposals);
            };
        }
        btn.style.color = 'var(--primary)';
        btn.style.fontWeight = '600';
        btn.style.textAlign = 'center';
        li.appendChild(btn);
        sidebarList.appendChild(li);
    }
}

function renderCommNumberHtml(commNum) {
    if (!commNum || commNum === '—') return '—';
    const isLive = commNum.toString().startsWith('CB');
    if (isLive) {
        return `<strong style="color: #f59e0b;">#${commNum}</strong>`;
    }
    return `<strong>#${commNum}</strong>`;
}

function matchesLocalSearch(p, params) {
    if (!params) return true;
    const q = (params.q || '').toLowerCase();
    const commNum = (params.commNum || '').toLowerCase();
    const userQ = (params.user || '').toLowerCase();

    const title = String(p.story_title || '').toLowerCase();
    const comm = String(p.commissionNumber || '').toLowerCase();
    const submitter = [
        p.submittedByName,
        p.submittedBySurname,
        p.historicalSubmitterName,
        p.producerName,
        p.producer,
        p.submittedByEmail
    ].filter(Boolean).join(' ').toLowerCase();
    const reason = String(p.decommissionReason || '').toLowerCase();
    const txCombined = [
        p.txDate,
        ...(Array.isArray(p.txDates) ? p.txDates : [])
    ].filter(Boolean).map(d => {
        const se = getSeasonEpisodeInfo(d);
        return `${d} ${formatDate(d)} ${se ? se.code : ''}`;
    }).join(' ').toLowerCase();

    if (q) {
        const hitQ = title.includes(q) || comm.includes(q) || submitter.includes(q) || reason.includes(q) || txCombined.includes(q);
        if (!hitQ) return false;
    }
    if (commNum && !comm.includes(commNum)) return false;
    if (userQ && !submitter.includes(userQ)) return false;

    // If only server-side episode/UID filters are active (without q/commNum/user), defer to server IDs
    if (!q && !commNum && !userQ && (params.uid || params.season || params.episode)) {
        return false;
    }
    return true;
}

function getFilteredProposals(proposals) {
    let list = Array.isArray(proposals) ? proposals : [];
    if (activeProducerFilter) {
        list = list.filter(p => {
            if (activeProducerFilter && activeProducerFilter !== 'HISTORICAL_IMPORT' && p.submittedBy === activeProducerFilter) return true;
            const filterName = (activeProducerFilterName || document.getElementById('masqueradeBtn')?.dataset?.name || '').toLowerCase().trim();
            if (filterName) {
                const subDisp = ((p.submittedByName && p.submittedBySurname) ? `${p.submittedByName} ${p.submittedBySurname}` : (p.historicalSubmitterName || p.producerName || p.producer || p.submittedByName || p.submittedByEmail || '')).toLowerCase().trim();
                if (subDisp && subDisp === filterName) return true;
            }
            return false;
        });
    }
    if (activeSearchParams !== null || activeSearchResultIds !== null) {
        list = list.filter(p => {
            const matchedServer = activeSearchResultIds !== null && activeSearchResultIds.has(p.id);
            const matchedLocal = activeSearchParams !== null && matchesLocalSearch(p, activeSearchParams);
            return matchedServer || matchedLocal;
        });
    }
    return list;
}

function updateFilterBarUI(user = null) {
    const filterBar = document.getElementById('filterBar');
    const filterText = document.getElementById('filterText');
    const masqBtn = document.getElementById('masqueradeBtn');
    if (!filterBar || !filterText) return;

    const hasProducer = Boolean(activeProducerFilter);
    const hasSearch = activeSearchParams !== null || activeSearchResultIds !== null;

    if (!hasProducer && !hasSearch) {
        filterBar.style.display = 'none';
        if (masqBtn) masqBtn.style.display = 'none';
        return;
    }

    const parts = [];
    if (hasProducer) parts.push(`Producer: ${activeProducerFilterName || 'Selected Producer'}`);
    if (hasSearch) {
        const matchCount = getFilteredProposals(globalProposals).length;
        parts.push(`Search: ${activeSearchSummary} (${matchCount} ${matchCount === 1 ? 'story' : 'stories'})`);
    }

    filterText.textContent = `Filtering by — ${parts.join('  |  ')}`;
    filterBar.style.display = 'flex';

    if (masqBtn) {
        const realEmail = (user?.realEmail || user?.email || '').toLowerCase();
        if (hasProducer && realEmail === 'lezanne@carteblanche.co.za') {
            masqBtn.style.display = 'inline-block';
            masqBtn.dataset.uid = activeProducerFilter;
            masqBtn.dataset.name = activeProducerFilterName;
        } else if (!hasProducer) {
            masqBtn.style.display = 'none';
        }
    }
}

function renderProposals(proposals, canDelete, refreshSidebar = true) {
    if (refreshSidebar) {
        populateEpisodesSidebar(globalProposals);
    }
    const propTableBody = document.getElementById('proposalTableBody');
    const commTableBody = document.getElementById('commissionedTableBody');
    const paidTableBody = document.getElementById('paidTableBody');
    const decompTableBody = document.getElementById('decommissionedTableBody');

    if (!propTableBody || !commTableBody || !paidTableBody) {
        console.error("One or more table bodies not found in the DOM.");
        return;
    }

    const filtered = getFilteredProposals(proposals);
    const isSearching = activeSearchParams !== null || activeSearchResultIds !== null;
    updateStats(filtered);

    const safeEsc = (val) => String(val || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');

    // 1. Pending Proposals
    propTableBody.innerHTML = '';
    const pending = filtered.filter(p => p.status && p.status.toLowerCase() === 'pending');
    pending.sort((a, b) => {
        const getSortDate = (p) => {
            if (p.submittedAt) return p.submittedAt._seconds ? new Date(p.submittedAt._seconds * 1000) : new Date(p.submittedAt);
            return new Date(0);
        };
        return getSortDate(b) - getSortDate(a);
    });
    const totalPagesPending = Math.max(1, Math.ceil(pending.length / PAGE_SIZE));
    if (currentPages.pending > totalPagesPending) currentPages.pending = totalPagesPending;
    if (currentPages.pending < 1) currentPages.pending = 1;

    if (pending.length === 0) {
        propTableBody.innerHTML = `<tr><td colspan="4" class="table-empty-msg">${isSearching ? 'No matching pending proposals.' : 'No pending proposals.'}</td></tr>`;
        document.getElementById('pendingViewMoreContainer').style.display = 'none';
    } else {
        const startIndex = (currentPages.pending - 1) * PAGE_SIZE;
        const toShow = pending.slice(startIndex, startIndex + PAGE_SIZE);
        toShow.forEach(p => {
            const tr = document.createElement('tr');
            const date = formatDate(p.submittedAt);
            const titleDisplay = String(p.story_title || 'Untitled');
            const submitterDisplay = String(((p.submittedByName && p.submittedBySurname) ? `${p.submittedByName} ${p.submittedBySurname}` : (p.historicalSubmitterName || p.producerName || p.producer || p.submittedByName || p.submittedByEmail)) || 'Unknown');
            tr.innerHTML = `
                <td data-label="Date">${date}</td>
                <td data-label="Story Title" class="col-story-title">
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                        <a href="proposal?id=${p.id}&view=admin" class="story-title-link">${titleDisplay}</a>
                        <button type="button" onclick="window.viewStoryLegalForms('${p.id}', '${p.commissionNumber || ''}', '${safeEsc(titleDisplay)}')" title="View or import signed releases and legal forms" style="background: none; border: none; font-size: 1.05rem; cursor: pointer; padding: 0; opacity: 0.85; transition: opacity 0.2s;" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0.85'">📑</button>
                    </div>
                </td>
                <td data-label="Submitted By"><a href="#" class="producer-filter-link" onclick="event.preventDefault(); window.setProducerFilter('${p.submittedBy || ''}', '${safeEsc(submitterDisplay)}')">${submitterDisplay}</a></td>
                <td data-label="Actions">
                    <div style="display: flex; gap: 0.5rem; flex-wrap: nowrap; align-items: center;">
                        <a href="proposal?id=${p.id}&view=admin" class="btn-admin-cell primary">Review</a>
                        <button class="btn-admin-cell success" onclick="window.handleProposalAction('${p.id}', 'accept')">Accept</button>
                        <button class="btn-admin-cell warning" onclick="window.handleProposalAction('${p.id}', 'reject')">Reject</button>
                        ${canDelete ? `<button class="btn-admin-cell danger" onclick="window.deleteProposal('${p.id}', '${safeEsc(titleDisplay)}')">Delete</button>` : ''}
                    </div>
                </td>
            `;
            propTableBody.appendChild(tr);
        });
        
        const container = document.getElementById('pendingViewMoreContainer');
        if (container) {
            container.style.display = 'block';
            container.innerHTML = `
                <div style="display: flex; justify-content: ${pending.length <= 10 ? 'center' : 'space-between'}; align-items: center; width: 100%; max-width: 500px; margin: 0 auto; gap: 1rem;">
                    <button class="btn-soft" style="flex: 1; padding: 0.5rem; ${pending.length <= 10 ? 'display: none;' : ''}" ${currentPages.pending === 1 ? 'disabled' : ''} onclick="window.changePage('pending', -1)">&larr; Previous</button>
                    <span style="font-weight: 600; font-size: 0.9rem; color: var(--text-muted); min-width: 120px; text-align: center;">Page ${currentPages.pending} of ${totalPagesPending}</span>
                    <button class="btn-soft" style="flex: 1; padding: 0.5rem; ${pending.length <= 10 ? 'display: none;' : ''}" ${currentPages.pending === totalPagesPending ? 'disabled' : ''} onclick="window.changePage('pending', 1)">Next &rarr;</button>
                </div>
            `;
        }
    }

    // 2. Commissioned Stories (In Production)
    commTableBody.innerHTML = '';
    const accepted = filtered.filter(p => p.status && p.status.toLowerCase() === 'accepted');
    accepted.sort((a, b) => {
        const isCbA = (a.commissionNumber || '').toString().startsWith('CB');
        const isCbB = (b.commissionNumber || '').toString().startsWith('CB');
        
        if (isCbA && !isCbB) return -1;
        if (!isCbA && isCbB) return 1;
        
        if (isCbA && isCbB) {
            const numA = parseInt(a.commissionNumber.replace(/\D/g, '')) || 0;
            const numB = parseInt(b.commissionNumber.replace(/\D/g, '')) || 0;
            if (numA !== numB) return numB - numA;
            return b.commissionNumber.toString().localeCompare(a.commissionNumber.toString());
        }
        
        const numA = parseInt(a.commissionNumber) || 0;
        const numB = parseInt(b.commissionNumber) || 0;
        return numB - numA;
    });
    const totalPagesComm = Math.max(1, Math.ceil(accepted.length / PAGE_SIZE));
    if (currentPages.commissioned > totalPagesComm) currentPages.commissioned = totalPagesComm;
    if (currentPages.commissioned < 1) currentPages.commissioned = 1;

    if (accepted.length === 0) {
        commTableBody.innerHTML = `<tr><td colspan="5" class="table-empty-msg">${isSearching ? 'No matching commissioned stories.' : 'No commissioned stories.'}</td></tr>`;
        document.getElementById('commissionedViewMoreContainer').style.display = 'none';
    } else {
        const startIndex = (currentPages.commissioned - 1) * PAGE_SIZE;
        const toShow = accepted.slice(startIndex, startIndex + PAGE_SIZE);
        toShow.forEach(p => {
            const tr = document.createElement('tr');
            const titleDisplay = String(p.story_title || 'Untitled');
            const submitterDisplay = String(((p.submittedByName && p.submittedBySurname) ? `${p.submittedByName} ${p.submittedBySurname}` : (p.historicalSubmitterName || p.producerName || p.producer || p.submittedByName || p.submittedByEmail)) || 'Unknown');
            tr.innerHTML = `
                <td data-label="Comm #">${renderCommNumberHtml(p.commissionNumber)}</td>
                <td data-label="Story Title">
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                        <a href="proposal?id=${p.id}&view=admin" class="story-title-link">${titleDisplay}</a>
                        <a href="commission_agreement.html?id=${p.id}" target="_blank" title="Commission Agreement" style="text-decoration: none; font-size: 1.1rem; transition: opacity 0.2s; opacity: 0.85;" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0.85'">⚖️</a>
                        <button type="button" onclick="window.viewStoryLegalForms('${p.id}', '${p.commissionNumber || ''}', '${safeEsc(titleDisplay)}')" title="View contributor releases and legal forms" style="background: none; border: none; font-size: 1.05rem; cursor: pointer; padding: 0; opacity: 0.85; transition: opacity 0.2s;" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0.85'">📑</button>
                    </div>
                </td>
                <td data-label="Producer" class="col-producer"><a href="#" class="producer-filter-link" onclick="event.preventDefault(); window.setProducerFilter('${p.submittedBy || ''}', '${safeEsc(submitterDisplay)}')">${submitterDisplay}</a></td>
                <td data-label="Actions">
                    <div style="display: flex; gap: 0.5rem; flex-wrap: nowrap; align-items: center;">
                        <a href="proposal?id=${p.id}&view=admin" class="btn-admin-cell secondary">Preview</a>
                        <button class="btn-admin-cell info" onclick="window.openEditCommissionModal('${p.id}')">Edit Details</button>
                        <button class="btn-admin-cell success" onclick="window.handleProposalAction('${p.id}', 'pay')">Delivered</button>
                        <button class="btn-admin-cell danger" onclick="window.openDecommissionModal('${p.id}')">Decom</button>
                        <button class="btn-admin-cell warning" onclick="window.handleProposalAction('${p.id}', 'revert-to-pending')">Revert</button>
                    </div>
                </td>
            `;
            commTableBody.appendChild(tr);
        });
        
        const container = document.getElementById('commissionedViewMoreContainer');
        if (container) {
            container.style.display = 'block';
            container.innerHTML = `
                <div style="display: flex; justify-content: ${accepted.length <= 10 ? 'center' : 'space-between'}; align-items: center; width: 100%; max-width: 500px; margin: 0 auto; gap: 1rem;">
                    <button class="btn-soft" style="flex: 1; padding: 0.5rem; ${accepted.length <= 10 ? 'display: none;' : ''}" ${currentPages.commissioned === 1 ? 'disabled' : ''} onclick="window.changePage('commissioned', -1)">&larr; Previous</button>
                    <span style="font-weight: 600; font-size: 0.9rem; color: var(--text-muted); min-width: 120px; text-align: center;">Page ${currentPages.commissioned} of ${totalPagesComm}</span>
                    <button class="btn-soft" style="flex: 1; padding: 0.5rem; ${accepted.length <= 10 ? 'display: none;' : ''}" ${currentPages.commissioned === totalPagesComm ? 'disabled' : ''} onclick="window.changePage('commissioned', 1)">Next &rarr;</button>
                </div>
            `;
        }
    }

    // 3. Paid Stories (Delivered)
    paidTableBody.innerHTML = '';
    const paid = filtered.filter(p => p.status && (p.status.toLowerCase() === 'paid' || p.status.toLowerCase() === 'delivered'));
    paid.sort((a, b) => {
        const hasCommA = a.commissionNumber && a.commissionNumber.toString().trim() !== '—';
        const hasCommB = b.commissionNumber && b.commissionNumber.toString().trim() !== '—';
        
        if (hasCommA && !hasCommB) return -1;
        if (!hasCommA && hasCommB) return 1;

        const tsA = a._paidSortTs !== undefined ? a._paidSortTs : (a.txDate ? new Date(a.txDate).getTime() || 0 : 0);
        const tsB = b._paidSortTs !== undefined ? b._paidSortTs : (b.txDate ? new Date(b.txDate).getTime() || 0 : 0);
        return tsB - tsA;
    });
    const totalPagesPaid = Math.max(1, Math.ceil(paid.length / PAGE_SIZE));
    if (currentPages.paid > totalPagesPaid) currentPages.paid = totalPagesPaid;
    if (currentPages.paid < 1) currentPages.paid = 1;

    if (paid.length === 0) {
        paidTableBody.innerHTML = `<tr><td colspan="6" class="table-empty-msg">${isSearching ? 'No matching delivered stories.' : 'No delivered stories.'}</td></tr>`;
        document.getElementById('paidViewMoreContainer').style.display = 'none';
    } else {
        const startIndex = (currentPages.paid - 1) * PAGE_SIZE;
        const toShow = paid.slice(startIndex, startIndex + PAGE_SIZE);
        toShow.forEach(p => {
            const tr = document.createElement('tr');
            const paidDate = formatDate(p.paidAt);
            const rawTxList = [];
            if (p.txDate) rawTxList.push(p.txDate);
            if (Array.isArray(p.txDates)) {
                p.txDates.forEach(d => {
                    if (d && !rawTxList.includes(d)) rawTxList.push(d);
                });
            }
            const seenFormatted = new Set();
            const txEntries = [];
            rawTxList.forEach(d => {
                const formatted = formatDate(d);
                if (!formatted || formatted === '—' || seenFormatted.has(formatted)) return;
                seenFormatted.add(formatted);
                txEntries.push({ raw: d, formatted });
            });
            const formattedTxLinks = txEntries.map((entry, idx) =>
                `<a href="#" onclick="event.preventDefault(); window.setTxDateFilter('${entry.formatted}')" style="color: var(--primary); text-decoration: underline;" title="${idx > 0 ? 'Repeat broadcast episode' : 'View all stories for this episode'}">${entry.formatted}${idx > 0 ? ' <span style="font-size: 0.75rem; color: var(--text-muted); text-decoration: none;">(Repeat)</span>' : ''}</a>`
            );
            const txDateDisplay = formattedTxLinks.length > 0
                ? formattedTxLinks.join('<br>')
                : paidDate;
            const seasonEpDisplay = txEntries.length > 0
                ? txEntries.map((entry, idx) => {
                    const se = getSeasonEpisodeInfo(entry.raw);
                    if (!se) return '<span style="color: var(--text-muted);">—</span>';
                    const cls = idx > 0 ? 'season-ep-code is-repeat' : 'season-ep-code';
                    return `<span class="${cls}" title="Season ${se.season}, Episode ${se.episode}">${se.code}</span>`;
                }).join('<br>')
                : '<span style="color: var(--text-muted);">—</span>';
            const titleDisplay = String(p.story_title || 'Untitled');
            const submitterDisplay = String(((p.submittedByName && p.submittedBySurname) ? `${p.submittedByName} ${p.submittedBySurname}` : (p.historicalSubmitterName || p.producerName || p.producer || p.submittedByName || p.submittedByEmail)) || 'Unknown');
            tr.innerHTML = `
                <td data-label="Comm #">${renderCommNumberHtml(p.commissionNumber)}</td>
                <td data-label="Story Title">
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                        <a href="proposal?id=${p.id}&view=admin" class="story-title-link">${titleDisplay}</a>
                        <a href="commission_agreement.html?id=${p.id}" target="_blank" title="Commission Agreement" style="text-decoration: none; font-size: 1.1rem; transition: opacity 0.2s; opacity: 0.85;" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0.85'">⚖️</a>
                        <button type="button" onclick="window.viewStoryLegalForms('${p.id}', '${p.commissionNumber || ''}', '${safeEsc(titleDisplay)}')" title="View or import signed releases and legal forms" style="background: none; border: none; font-size: 1.05rem; cursor: pointer; padding: 0; opacity: 0.85; transition: opacity 0.2s;" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0.85'">📑</button>
                    </div>
                </td>
                <td data-label="TX Date" class="col-tx-date">${txDateDisplay}</td>
                <td data-label="Season / Ep" class="col-season-ep">${seasonEpDisplay}</td>
                <td data-label="Producer" class="col-producer"><a href="#" class="producer-filter-link" onclick="event.preventDefault(); window.setProducerFilter('${p.submittedBy || ''}', '${safeEsc(submitterDisplay)}')">${submitterDisplay}</a></td>
                <td data-label="Actions">
                    <div style="display: flex; gap: 0.5rem; flex-wrap: nowrap; align-items: center;">
                        <a href="proposal?id=${p.id}&view=admin" class="btn-admin-cell secondary">Full Report</a>
                        <button class="btn-admin-cell info" onclick="window.editBroadcastDate('${p.id}', '${safeEsc(titleDisplay)}')">Edit TX Dates</button>
                        <button class="btn-admin-cell warning" onclick="window.handleProposalAction('${p.id}', 'revert')">Revert</button>
                    </div>
                </td>
            `;
            paidTableBody.appendChild(tr);
        });
        
        const container = document.getElementById('paidViewMoreContainer');
        if (container) {
            container.style.display = 'block';
            container.innerHTML = `
                <div style="display: flex; justify-content: ${paid.length <= 10 ? 'center' : 'space-between'}; align-items: center; width: 100%; max-width: 500px; margin: 0 auto; gap: 1rem;">
                    <button class="btn-soft" style="flex: 1; padding: 0.5rem; ${paid.length <= 10 ? 'display: none;' : ''}" ${currentPages.paid === 1 ? 'disabled' : ''} onclick="window.changePage('paid', -1)">&larr; Previous</button>
                    <span style="font-weight: 600; font-size: 0.9rem; color: var(--text-muted); min-width: 120px; text-align: center;">Page ${currentPages.paid} of ${totalPagesPaid}</span>
                    <button class="btn-soft" style="flex: 1; padding: 0.5rem; ${paid.length <= 10 ? 'display: none;' : ''}" ${currentPages.paid === totalPagesPaid ? 'disabled' : ''} onclick="window.changePage('paid', 1)">Next &rarr;</button>
                </div>
            `;
        }
    }

    // 4. Decommissioned Stories
    if (decompTableBody) {
        decompTableBody.innerHTML = '';
        const decommissioned = filtered.filter(p => p.status && p.status.toLowerCase() === 'decommissioned');
        decommissioned.sort((a, b) => {
            const getSortDate = (p) => {
                if (p.decommissionedAt) return p.decommissionedAt._seconds ? new Date(p.decommissionedAt._seconds * 1000) : new Date(p.decommissionedAt);
                return new Date(0);
            };
            return getSortDate(b) - getSortDate(a);
        });
        const totalPagesDecomp = Math.max(1, Math.ceil(decommissioned.length / PAGE_SIZE));
        if (currentPages.decommissioned > totalPagesDecomp) currentPages.decommissioned = totalPagesDecomp;
        if (currentPages.decommissioned < 1) currentPages.decommissioned = 1;

        if (decommissioned.length === 0) {
            decompTableBody.innerHTML = `<tr><td colspan="6" class="table-empty-msg">${isSearching ? 'No matching decommissioned stories.' : 'No decommissioned stories.'}</td></tr>`;
            document.getElementById('decommissionedViewMoreContainer').style.display = 'none';
        } else {
            const startIndex = (currentPages.decommissioned - 1) * PAGE_SIZE;
            const toShow = decommissioned.slice(startIndex, startIndex + PAGE_SIZE);
            toShow.forEach(p => {
                const tr = document.createElement('tr');
                const decDate = formatDate(p.decommissionedAt);
                const titleDisplay = String(p.story_title || 'Untitled');
                const submitterDisplay = String(((p.submittedByName && p.submittedBySurname) ? `${p.submittedByName} ${p.submittedBySurname}` : (p.historicalSubmitterName || p.producerName || p.producer || p.submittedByName || p.submittedByEmail)) || 'Unknown');
                const reason = p.decommissionReason ? p.decommissionReason : '<i>No reason provided</i>';
                tr.innerHTML = `
                    <td data-label="Comm #">${renderCommNumberHtml(p.commissionNumber)}</td>
                    <td data-label="Story Title" class="col-story-title">
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                        <a href="proposal?id=${p.id}&view=admin" class="story-title-link">${titleDisplay}</a>
                        <button type="button" onclick="window.viewStoryLegalForms('${p.id}', '${p.commissionNumber || ''}', '${safeEsc(titleDisplay)}')" title="View or import signed releases and legal forms" style="background: none; border: none; font-size: 1.05rem; cursor: pointer; padding: 0; opacity: 0.85; transition: opacity 0.2s;" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0.85'">📑</button>
                    </div>
                </td>
                    <td data-label="Decommissioned Date">${decDate}</td>
                    <td data-label="Reason" style="max-width: 250px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${safeEsc(p.decommissionReason)}">${reason}</td>
                    <td data-label="Producer" class="col-producer"><a href="#" class="producer-filter-link" onclick="event.preventDefault(); window.setProducerFilter('${p.submittedBy || ''}', '${safeEsc(submitterDisplay)}')">${submitterDisplay}</a></td>
                    <td data-label="Actions">
                        <button class="btn-admin-cell warning" onclick="window.handleProposalAction('${p.id}', 'revert')">Revert to Commissioned</button>
                    </td>
                `;
                decompTableBody.appendChild(tr);
            });
            
            const container = document.getElementById('decommissionedViewMoreContainer');
            if (container) {
                container.style.display = 'block';
                container.innerHTML = `
                    <div style="display: flex; justify-content: ${decommissioned.length <= 10 ? 'center' : 'space-between'}; align-items: center; width: 100%; max-width: 500px; margin: 0 auto; gap: 1rem;">
                        <button class="btn-soft" style="flex: 1; padding: 0.5rem; ${decommissioned.length <= 10 ? 'display: none;' : ''}" ${currentPages.decommissioned === 1 ? 'disabled' : ''} onclick="window.changePage('decommissioned', -1)">&larr; Previous</button>
                        <span style="font-weight: 600; font-size: 0.9rem; color: var(--text-muted); min-width: 120px; text-align: center;">Page ${currentPages.decommissioned} of ${totalPagesDecomp}</span>
                        <button class="btn-soft" style="flex: 1; padding: 0.5rem; ${decommissioned.length <= 10 ? 'display: none;' : ''}" ${currentPages.decommissioned === totalPagesDecomp ? 'disabled' : ''} onclick="window.changePage('decommissioned', 1)">Next &rarr;</button>
                    </div>
                `;
            }
        }
    }

    // Keep all 4 table sections visible so every category is clearly filtered
    ['proposals-section', 'commissioned-section', 'paid-section', 'decommissioned-section'].forEach(sectionId => {
        const el = document.getElementById(sectionId);
        if (el) el.style.display = '';
    });
}

window.setProducerFilter = (uid, name) => {
    activeProducerFilter = uid;
    activeProducerFilterName = name || '';
    currentPages = { pending: 1, commissioned: 1, paid: 1, decommissioned: 1 };
    checkAuth().then(user => {
        updateFilterBarUI(user);
        renderProposals(globalProposals, window.auth.isAdmin(user), false);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
};

window.changePage = (type, delta) => {
    currentPages[type] += delta;
    checkAuth().then(user => {
        renderProposals(globalProposals, window.auth.isAdmin(user));
    });
};

window.masqueradeAsFiltered = () => {
    const masqBtn = document.getElementById('masqueradeBtn');
    let uid = masqBtn.dataset.uid || '';
    const name = masqBtn.dataset.name || '';
    let role = 'producer';
    let email = '';

    const nameNorm = name.toLowerCase().trim();
    if (Array.isArray(window.producersCache)) {
        const matchedProd = window.producersCache.find(prod => {
            const pFull = `${prod.name || ''} ${prod.surname || ''}`.toLowerCase().trim();
            return (uid && uid !== 'HISTORICAL_IMPORT' && prod.id === uid) || (nameNorm && pFull === nameNorm);
        });
        if (matchedProd) {
            uid = matchedProd.id || uid;
            email = matchedProd.email || '';
            role = matchedProd.role || 'producer';
        }
    }

    if (!email && Array.isArray(globalProposals)) {
        const matchedProp = globalProposals.find(p => {
            const subDisp = ((p.submittedByName && p.submittedBySurname) ? `${p.submittedByName} ${p.submittedBySurname}` : (p.historicalSubmitterName || p.producerName || p.producer || '')).toLowerCase().trim();
            return (uid && uid !== 'HISTORICAL_IMPORT' && p.submittedBy === uid) || (nameNorm && subDisp === nameNorm);
        });
        if (matchedProp) {
            const candEmail = (matchedProp.producerEmail || matchedProp.submittedByEmail || '').toLowerCase().trim();
            if (candEmail && candEmail !== 'imported@carteblanche.co.za') {
                email = candEmail;
            }
            if ((!uid || uid === 'HISTORICAL_IMPORT') && matchedProp.submittedBy && matchedProp.submittedBy !== 'HISTORICAL_IMPORT') {
                uid = matchedProp.submittedBy;
            }
        }
    }

    window.auth.startMasquerade(uid, name, role, email);
};


window.setTxDateFilter = async (txDate) => {
    if (!txDate || txDate === 'undefined') return;

    const modalList = document.getElementById('episodeModalList');
    const modalTitle = document.getElementById('episodeModalTitle');
    
    // Set basic title while loading
    if (modalTitle) {
        modalTitle.textContent = `Episode: ${txDate}`;
    }

    if (modalList) {
        modalList.innerHTML = '<div style="padding: 2rem; text-align: center; color: var(--text-muted);">Fetching document... <span class="spinner" style="display:inline-block; margin-left: 10px;">⏳</span></div>';
    }

    document.getElementById('episodeModal').classList.add('active');
    document.body.style.overflow = 'hidden';

    try {
        const response = await window.auth.fetchWithAuth(`/api/episode-data?txDate=${encodeURIComponent(txDate)}`);
        const data = await response.json();
        if (!data.success) throw new Error(data.error || 'Failed to fetch episode data');

        const { fcc, stories } = data;

        let storiesHtml = '';
        if (stories && stories.length > 0) {
            storiesHtml += '<div style="margin-bottom: 1.5rem; border-bottom: 1px solid var(--border); padding-bottom: 1.2rem;">';
            storiesHtml += '<h4 style="margin-bottom: 0.8rem; color: var(--text-main); font-size: 1rem; font-weight: 600;">Stories in this Episode</h4>';
            storiesHtml += '<ul style="list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.5rem;">';
            stories.forEach(story => {
                const repeatBadge = story.isRepeat
                    ? ' <span style="font-size: 0.72rem; padding: 0.15rem 0.45rem; border-radius: 999px; background: rgba(249, 115, 22, 0.14); color: #f97316; font-weight: 600; margin-left: auto;">Repeat</span>'
                    : '';
                storiesHtml += `<li style="padding: 0.6rem 0.8rem; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border); border-radius: var(--radius-sm); display: flex; align-items: center; gap: 0.8rem; transition: border-color 0.2s;"><span class="comm-num" style="font-size: 0.85rem; color: var(--text-muted); font-weight: 600; min-width: 45px;">#${story.commissionNumber || '—'}</span> <a href="proposal?id=${story.id}&view=admin" target="_blank" class="story-title" style="color: var(--primary); text-decoration: none; font-weight: 500; cursor: pointer; transition: color 0.2s;" onmouseover="this.style.color='var(--primary-hover)'; this.style.textDecoration='underline'" onmouseout="this.style.color='var(--primary)'; this.style.textDecoration='none'">${story.story_title || 'Untitled'}</a>${repeatBadge}</li>`;
            });
            storiesHtml += '</ul></div>';
        }

        if (fcc) {
            // Update Title with Metadata from FCC
            if (modalTitle) {
                modalTitle.innerHTML = `
                    Episode: ${data.txDate || txDate}
                    <div style="font-size: 0.95rem; color: var(--text-muted); font-weight: 500; margin-top: 0.4rem; letter-spacing: 0.5px;">
                        UID: ${fcc.uid || '—'} &nbsp;&bull;&nbsp; Season: ${fcc.season || '—'} &nbsp;&bull;&nbsp; Episode: ${fcc.episode || '—'}
                    </div>
                `;
            }

            // Inject Stories and then iFrame
            if (modalList) {
                const token = await window.auth.getIdToken();
                modalList.innerHTML = storiesHtml + `<iframe src="/api/admin/get-file?path=${encodeURIComponent(fcc.storagePath)}&inline=true&token=${token}" class="fcc-iframe"></iframe>`;
            }
        } else {
            if (modalList) {
                modalList.innerHTML = storiesHtml + '<div style="padding: 2.5rem; text-align: center; color: var(--text-muted); background: rgba(255, 255, 255, 0.02); border-radius: var(--radius-md); border: 1px dashed var(--border); margin-bottom: 1rem;">No FCC Document has been uploaded for this broadcast yet.</div>';
            }
        }
    } catch (e) {
        if (modalList) {
            modalList.innerHTML = `<div style="padding: 2rem; text-align: center; color: #cc0000;">Error: ${e.message}</div>`;
        }
    }
};

window.clearFilters = () => {
    activeProducerFilter = null;
    activeProducerFilterName = '';
    activeTxDateFilter = null;
    activeSearchResultIds = null;
    activeSearchParams = null;
    activeSearchSummary = '';
    searchRequestSeq++;
    currentPages = { pending: 1, commissioned: 1, paid: 1, decommissioned: 1 };

    const searchInput = document.getElementById('globalSearchInput');
    if (searchInput) searchInput.value = '';
    document.querySelectorAll('.filter-input').forEach(inp => { inp.value = ''; });
    const resultsContainer = document.getElementById('searchResults');
    if (resultsContainer) resultsContainer.classList.add('hidden');

    checkAuth().then(user => {
        updateFilterBarUI(user);
        renderProposals(globalProposals, window.auth.isAdmin(user), false);
    });
};

window.clearProducerFilter = () => {
    activeProducerFilter = null;
    activeProducerFilterName = '';
    checkAuth().then(user => {
        updateFilterBarUI(user);
        renderProposals(globalProposals, window.auth.isAdmin(user), false);
    });
};

const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
];
const _formatDateCache = new Map();
const _seasonEpisodeCache = new Map();
const SEASON_BASE_YEAR = 1987; // Season 39 starts on the first Sunday of April 2026 (2026 - 1987 = 39)

function parseTxDateToUtcMidnight(input) {
    if (!input) return null;
    if (typeof input === 'object' && input._seconds) {
        const d = new Date(input._seconds * 1000);
        if (isNaN(d.getTime())) return null;
        return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
    }
    if (typeof input === 'string') {
        const trimmed = input.trim();
        if (!trimmed) return null;
        const isoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(trimmed);
        if (isoMatch) {
            const y = Number(isoMatch[1]);
            const m = Number(isoMatch[2]);
            const day = Number(isoMatch[3]);
            if (y < 1988 || m < 1 || m > 12 || day < 1 || day > 31) return null;
            const utcMs = Date.UTC(y, m - 1, day);
            const verify = new Date(utcMs);
            if (verify.getUTCFullYear() !== y || verify.getUTCMonth() !== m - 1 || verify.getUTCDate() !== day) {
                return null;
            }
            return utcMs;
        }
        const d = new Date(trimmed);
        if (isNaN(d.getTime())) return null;
        const y = d.getFullYear();
        if (y < 1988) return null;
        return Date.UTC(y, d.getMonth(), d.getDate());
    }
    const d = new Date(input);
    if (isNaN(d.getTime()) || d.getFullYear() < 1988) return null;
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

function getFirstSundayOfAprilUtc(year) {
    const apr1Dow = new Date(Date.UTC(year, 3, 1)).getUTCDay();
    const firstSundayDay = 1 + ((7 - apr1Dow) % 7);
    return Date.UTC(year, 3, firstSundayDay);
}

function getSeasonEpisodeInfo(txDate) {
    if (!txDate) return null;
    const cacheKey = typeof txDate === 'string' || typeof txDate === 'number'
        ? String(txDate)
        : (txDate._seconds ? `s:${txDate._seconds}` : null);
    if (cacheKey !== null && _seasonEpisodeCache.has(cacheKey)) {
        return _seasonEpisodeCache.get(cacheKey);
    }

    const utcMs = parseTxDateToUtcMidnight(txDate);
    if (utcMs === null) {
        if (cacheKey !== null) _seasonEpisodeCache.set(cacheKey, null);
        return null;
    }

    const year = new Date(utcMs).getUTCFullYear();
    let seasonYear = year;
    let seasonStartUtc = getFirstSundayOfAprilUtc(year);
    if (utcMs < seasonStartUtc) {
        seasonYear = year - 1;
        seasonStartUtc = getFirstSundayOfAprilUtc(seasonYear);
    }

    const season = seasonYear - SEASON_BASE_YEAR;
    if (season < 1) {
        if (cacheKey !== null) _seasonEpisodeCache.set(cacheKey, null);
        return null;
    }

    const diffDays = Math.floor((utcMs - seasonStartUtc) / 86400000);
    const episode = Math.floor(diffDays / 7) + 1;
    const code = `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
    const info = { season, episode, code };

    if (cacheKey !== null) {
        _seasonEpisodeCache.set(cacheKey, info);
    }
    return info;
}

function formatDate(timestamp) {
    if (!timestamp) return '—';
    const cacheKey = typeof timestamp === 'string' || typeof timestamp === 'number'
        ? timestamp
        : (timestamp._seconds ? `s:${timestamp._seconds}` : null);
    if (cacheKey !== null && _formatDateCache.has(cacheKey)) {
        return _formatDateCache.get(cacheKey);
    }

    const date = timestamp._seconds ? new Date(timestamp._seconds * 1000) : new Date(timestamp);
    if (isNaN(date.getTime())) return '—';

    const day = date.getDate().toString().padStart(2, '0');
    const month = MONTH_NAMES[date.getMonth()];
    const year = date.getFullYear();

    const formatted = `${day} ${month} ${year}`;
    if (cacheKey !== null) {
        _formatDateCache.set(cacheKey, formatted);
    }
    return formatted;
}

function updateStats(proposals) {
    if (!proposals) return;
    const list = proposals === globalProposals ? getFilteredProposals(proposals) : proposals;
    
    const pending = list.filter(p => p.status && p.status.toLowerCase() === 'pending').length;
    const accepted = list.filter(p => p.status && p.status.toLowerCase() === 'accepted').length;
    const paid = list.filter(p => p.status && (p.status.toLowerCase() === 'paid' || p.status.toLowerCase() === 'delivered')).length;
    const decommissioned = list.filter(p => p.status && p.status.toLowerCase() === 'decommissioned').length;

    const pEl = document.getElementById('proposalCount');
    const aEl = document.getElementById('commissionedCount');
    const dEl = document.getElementById('paidCount');
    const decEl = document.getElementById('decommissionedCount');
    
    if (pEl) pEl.textContent = pending;
    if (aEl) aEl.textContent = accepted;
    if (dEl) dEl.textContent = paid;
    if (decEl) decEl.textContent = decommissioned;
}

window.deleteProposal = async (id, title) => {
    if (!confirm(`Are you sure you want to PERMANENTLY delete the proposal: "${title}"?\n\nThis cannot be undone.`)) return;
    
    loadingOverlay.classList.add('active');
    try {
        const response = await window.auth.fetchWithAuth('/api/delete-proposal', {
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
            alert(`Proposal deleted successfully.`);
            await loadProposals();
            updateStats(globalProposals);
        } else {
            throw new Error(result.error);
        }
    } catch (err) {
        alert("Delete failed: " + err.message);
    } finally {
        loadingOverlay.classList.remove('active');
    }
};

window.handleProposalAction = async (id, action) => {
    if (action === 'pay') {
        window.openDeliveryModal(id);
        return;
    }
    
    if (action === 'accept') {
        window.openAcceptanceModal(id);
        return;
    }
    
    if (action === 'revert-to-pending') {
        if (!confirm(`Are you sure you want to revert this story to Pending?\n\nThis will clear its Commission Number and move it back to Story Proposals.`)) return;
        await executeProposalAction(id, 'revert-to-pending');
        return;
    }
    
    let actionLabel = action === 'pay' ? 'Delivered' : (action === 'accept' ? 'Accept' : action);
    if (action === 'revert') actionLabel = 'Move back to Commissioned';
    
    if (!confirm(`Are you sure you want to ${actionLabel} this story?`)) return;
    
    await executeProposalAction(id, action);
};

function toIsoDateValue(d) {
    if (!d) return '';
    if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim())) return d.trim();
    const date = d._seconds ? new Date(d._seconds * 1000) : new Date(d);
    if (isNaN(date.getTime())) return '';
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

const txDatesModal = document.getElementById('txDatesModal');
const txDatesForm = document.getElementById('txDatesForm');
const txRepeatDatesList = document.getElementById('txRepeatDatesList');
const addRepeatTxDateBtn = document.getElementById('addRepeatTxDateBtn');

function renderEmptyRepeatState() {
    if (!txRepeatDatesList) return;
    if (txRepeatDatesList.querySelectorAll('.tx-repeat-row').length === 0) {
        txRepeatDatesList.innerHTML = '<div class="tx-repeat-empty" style="font-size: 0.85rem; color: var(--text-muted); padding: 0.65rem 0.8rem; border: 1px dashed var(--border); border-radius: var(--radius-sm); text-align: center;">No repeat broadcast dates added yet.</div>';
    }
}

function addRepeatDateRow(initialValue = '', shouldFocus = false) {
    if (!txRepeatDatesList) return;
    const emptyMsg = txRepeatDatesList.querySelector('.tx-repeat-empty');
    if (emptyMsg) emptyMsg.remove();

    const row = document.createElement('div');
    row.className = 'tx-repeat-row';
    row.style.cssText = 'display: flex; align-items: center; gap: 0.6rem;';

    const input = document.createElement('input');
    input.type = 'date';
    input.className = 'tx-repeat-date-input';
    input.value = toIsoDateValue(initialValue);
    input.style.cssText = 'flex: 1;';

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-soft';
    removeBtn.title = 'Remove repeat date';
    removeBtn.textContent = 'Remove';
    removeBtn.style.cssText = 'padding: 0.55rem 0.75rem; font-size: 0.8rem; color: var(--danger); border-color: rgba(239, 68, 68, 0.35);';
    removeBtn.onclick = () => {
        row.remove();
        renderEmptyRepeatState();
    };

    row.appendChild(input);
    row.appendChild(removeBtn);
    txRepeatDatesList.appendChild(row);

    if (shouldFocus) {
        input.focus();
    }
}

function closeTxDatesModal() {
    if (txDatesModal) txDatesModal.classList.remove('active');
}

if (addRepeatTxDateBtn) {
    addRepeatTxDateBtn.onclick = () => addRepeatDateRow('', true);
}

const txDatesCloseBtn = document.getElementById('txDatesModalCloseBtn');
const txDatesCancelBtn = document.getElementById('txDatesModalCancelBtn');
if (txDatesCloseBtn) txDatesCloseBtn.onclick = closeTxDatesModal;
if (txDatesCancelBtn) txDatesCancelBtn.onclick = closeTxDatesModal;
if (txDatesModal) {
    txDatesModal.addEventListener('click', (e) => {
        if (e.target === txDatesModal) closeTxDatesModal();
    });
}

window.editBroadcastDate = async (id, currentTitle) => {
    const proposal = globalProposals.find(p => p.id === id);
    if (!txDatesModal || !proposal) return;

    document.getElementById('txDatesProposalId').value = id;
    const labelEl = document.getElementById('txDatesStoryLabel');
    if (labelEl) {
        const commPrefix = proposal.commissionNumber ? `#${proposal.commissionNumber} — ` : '';
        labelEl.textContent = `${commPrefix}${proposal.story_title || currentTitle || 'Untitled Story'}`;
    }

    const primaryIso = toIsoDateValue(proposal.txDate || (Array.isArray(proposal.txDates) ? proposal.txDates[0] : ''));
    document.getElementById('txPrimaryDate').value = primaryIso;

    if (txRepeatDatesList) {
        txRepeatDatesList.innerHTML = '';
        const allIsoDates = Array.isArray(proposal.txDates)
            ? proposal.txDates.map(toIsoDateValue).filter(Boolean)
            : [];
        const repeatDates = Array.from(new Set(allIsoDates.filter(d => d !== primaryIso)));
        if (repeatDates.length > 0) {
            repeatDates.forEach(d => addRepeatDateRow(d, false));
        } else {
            renderEmptyRepeatState();
        }
    }

    txDatesModal.classList.add('active');
};

if (txDatesForm) {
    txDatesForm.onsubmit = async (e) => {
        e.preventDefault();
        const id = document.getElementById('txDatesProposalId').value;
        const primaryDate = document.getElementById('txPrimaryDate').value.trim();
        const repeatInputs = Array.from(document.querySelectorAll('#txRepeatDatesList .tx-repeat-date-input'));
        const repeatDates = repeatInputs.map(inp => inp.value.trim()).filter(Boolean);

        const finalPrimary = primaryDate || repeatDates[0] || '';
        const uniqueRepeats = Array.from(new Set(repeatDates.filter(d => d !== finalPrimary))).sort();
        const txDates = finalPrimary ? [finalPrimary, ...uniqueRepeats] : [];

        closeTxDatesModal();
        await executeProposalAction(id, 'update-date', {
            txDate: finalPrimary || null,
            txDates
        });
    };
}

async function executeProposalAction(id, action, extraData = {}) {
    loadingOverlay.classList.add('active');
    try {
        const response = await window.auth.fetchWithAuth('/api/admin/handle-proposal', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id, action, ...extraData })
        });
        
        if (!response.ok) {
            const text = await response.text();
            throw new Error(`Server returned error (${response.status}): ${text.substring(0, 100)}`);
        }

        const result = await response.json();
        if (result.success) {
            let actionLabel = action === 'pay' ? 'Delivered' : (action === 'accept' ? 'Accepted' : action + 'ed');
            if (action === 'update-date') actionLabel = 'TX Dates Updated';
            if (action === 'revert') actionLabel = 'Reverted to Commissioned';
            if (action === 'revert-to-pending') actionLabel = `Reverted to Pending${result.freedCommNumber ? ` (Comm #${result.freedCommNumber} freed)` : ''}`;
            if (action === 'edit-commission') actionLabel = 'Commission Details Updated';
            if (action === 'decommission') actionLabel = 'Decommissioned';
            
            alert(`Story ${actionLabel} successfully!`);
            await loadProposals();
            updateStats(globalProposals);
            return result;
        } else {
            throw new Error(result.error);
        }
    } catch (err) {
        console.error("Action failed:", err);
        alert("Action failed: " + err.message);
    } finally {
        loadingOverlay.classList.remove('active');
    }
}

window.purgeSystem = async () => {
    if (!confirm("⚠️ WARNING: This will PERMANENTLY delete all proposals, forms, and files. This cannot be undone. \n\nAre you sure you want to proceed?")) return;
    if (!confirm("LAST CHANCE: Are you absolutely certain you want to reset the system to a clean slate?")) return;

    loadingText.textContent = "Purging System Data...";
    loadingOverlay.classList.add('active');

    try {
        const response = await window.auth.fetchWithAuth('/api/admin/purge-data', {
            method: 'POST'
        });
        const result = await response.json();
        if (result.success) {
            alert("System purged successfully! All test data has been cleared.");
            await loadProposals();
            updateStats(globalProposals);
        } else {
            throw new Error(result.error);
        }
    } catch (err) {
        alert("Purge failed: " + err.message);
    } finally {
        loadingOverlay.classList.remove('active');
        loadingText.textContent = "Loading Submissions...";
    }
};

// --- DELIVERY MODAL LOGIC ---
const deliveryModal = document.getElementById('deliveryModal');
const deliveryForm = document.getElementById('deliveryForm');

window.openDeliveryModal = (id) => {
    const proposal = globalProposals.find(p => p.id === id);
    if (!proposal) return;
    
    document.getElementById('deliveryProposalId').value = id;
    
    const acc = proposal.acceptanceDetails || {};
    document.getElementById('deliveryCommDuration').value = acc.duration || '';
    document.getElementById('deliveryDeliveredDuration').value = acc.finalDuration || acc.duration || '';
    document.getElementById('deliveryRate').value = acc.rate || '';
    
    // Default Dates
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('deliveryDeliveryDate').value = acc.deliveryDate || today;
    document.getElementById('deliveryTxDate').value = proposal.txDate || today;

    // Paid Toggle
    const isPaid = proposal.status === 'paid' || acc.isPaid === 'yes';
    const paidYes = document.querySelector('input[name="deliveryPaidToggle"][value="yes"]');
    const paidNo = document.querySelector('input[name="deliveryPaidToggle"][value="no"]');
    if (isPaid) {
        if (paidYes) paidYes.checked = true;
    } else {
        if (paidNo) paidNo.checked = true;
    }
    
    deliveryModal.classList.add('active');
};

if (deliveryForm) {
    deliveryForm.onsubmit = async (e) => {
        e.preventDefault();
        const id = document.getElementById('deliveryProposalId').value;
        const deliveryDate = document.getElementById('deliveryDeliveryDate').value;
        const txDate = document.getElementById('deliveryTxDate').value;
        const commDuration = document.getElementById('deliveryCommDuration').value;
        const deliveredDuration = document.getElementById('deliveryDeliveredDuration').value;
        const rate = document.getElementById('deliveryRate').value;
        const isPaid = document.querySelector('input[name="deliveryPaidToggle"]:checked')?.value || 'no';
        
        deliveryModal.classList.remove('active');
        await executeProposalAction(id, 'pay', { 
            deliveryDate, 
            txDate, 
            commDuration, 
            deliveredDuration, 
            rate, 
            isPaid 
        });
    };
}

const dClose = document.getElementById('deliveryModalCloseBtn');
const dCancel = document.getElementById('deliveryModalCancelBtn');
if (dClose) dClose.onclick = () => deliveryModal.classList.remove('active');
if (dCancel) dCancel.onclick = () => deliveryModal.classList.remove('active');

// --- REVIEWER LOADER HELPER ---
async function loadReviewersList(targetContainerId, selectedUids = [], checkboxName = 'permittedReviewers') {
    const container = document.getElementById(targetContainerId);
    if (!container) return;
    if (!window.reviewersCache) {
        try {
            const token = await window.auth.getIdToken();
            const res = await fetch('/api/list-reviewers', {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const data = await res.json();
            if (data.success) {
                window.reviewersCache = data.reviewers || [];
            }
        } catch (e) {
            console.error("Failed to load reviewers:", e);
        }
    }
    const reviewers = window.reviewersCache || [];
    container.innerHTML = reviewers.map(r => `
        <label style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem; padding: 0.4rem 0.6rem; background: var(--bg-light); border: 1px solid var(--border); border-radius: 4px; cursor: pointer;">
            <input type="checkbox" name="${checkboxName}" value="${r.uid}" ${selectedUids.includes(r.uid) ? 'checked' : ''}>
            <span>${r.name} ${r.surname}</span>
        </label>
    `).join('');
}

// --- ACCEPTANCE MODAL LOGIC ---
const acceptanceModal = document.getElementById('acceptanceModal');
const acceptanceForm = document.getElementById('acceptanceForm');

window.openAcceptanceModal = (id) => {
    const proposal = globalProposals.find(p => p.id === id);
    if (!proposal) return;
    
    document.getElementById('acceptanceProposalId').value = id;
    
    // Default values
    document.getElementById('acceptanceCommNum').value = '';
    document.getElementById('acceptanceDuration').value = '05:00';
    document.getElementById('acceptanceRate').value = '';
    document.getElementById('acceptanceAgreement').checked = false;
    document.getElementById('acceptanceCommFeedback').textContent = '';
    document.getElementById('acceptanceCommNum').style.borderColor = 'var(--border)';
    
    // Reset Live Studio Interview details
    const seasonInput = document.getElementById('acceptanceSeasonNum');
    if (seasonInput) seasonInput.value = '';
    const episodeInput = document.getElementById('acceptanceEpisodeNum');
    if (episodeInput) episodeInput.value = '';
    
    // Default Story Type
    const storyTypeEl = document.getElementById('acceptanceStoryType');
    if (storyTypeEl) {
        storyTypeEl.value = 'Standard';
        if (typeof storyTypeEl.dispatchEvent === 'function') {
            storyTypeEl.dispatchEvent(new Event('change'));
        }
    }
    
    // Pre-populate Presenter and Legal Req from proposal if they exist
    const presenterEl = document.getElementById('acceptancePresenter');
    if (presenterEl) {
        const savedPresenter = (proposal.details && proposal.details.presenter) || '';
        const standardPresenters = ['Catherine Rice', 'Claire Mawisa', 'Erin Bates', 'Govan Whittles', 'Lourensa Eckard', 'Macfarlane Moleli', 'Masa Kekana', 'Nickolaus Bauer', 'No Presenter'];
        if (savedPresenter && standardPresenters.includes(savedPresenter)) {
            presenterEl.value = savedPresenter;
        } else if (savedPresenter) {
            presenterEl.value = 'Other';
        } else {
            presenterEl.value = '';
        }
    }

    const legalYes = document.querySelector('input[name="acceptanceLegalReq"][value="yes"]');
    const legalNo = document.querySelector('input[name="acceptanceLegalReq"][value="no"]');
    if (proposal.legal_req === 'yes') {
        if (legalYes) legalYes.checked = true;
    } else {
        if (legalNo) legalNo.checked = true;
    }
    
    // Populate Sensitivity
    const accSensCheckbox = document.getElementById('acceptanceIsSensitive');
    const accSensWrapper = document.getElementById('acceptanceReviewerWrapper');
    if (accSensCheckbox && accSensWrapper) {
        accSensCheckbox.checked = proposal.isSensitive === true;
        if (accSensCheckbox.checked) {
            accSensWrapper.classList.remove('hidden');
        } else {
            accSensWrapper.classList.add('hidden');
        }
        loadReviewersList('acceptanceReviewerList', proposal.permittedUids || [], 'acceptancePermittedReviewers');
        accSensCheckbox.onchange = () => {
            if (accSensCheckbox.checked) {
                accSensWrapper.classList.remove('hidden');
            } else {
                accSensWrapper.classList.add('hidden');
            }
        };
    }

    // Default Delivery Date to +14 days if not set
    const future = new Date();
    future.setDate(future.getDate() + 14);
    const futureStr = future.toISOString().split('T')[0];
    document.getElementById('acceptanceDeliveryDate').value = futureStr;
    
    acceptanceModal.classList.add('active');
};

if (acceptanceForm) {
    acceptanceForm.onsubmit = async (e) => {
        e.preventDefault();
        const id = document.getElementById('acceptanceProposalId').value;
        const manualCommissionNumber = document.getElementById('acceptanceCommNum').value;
        const storyType = document.getElementById('acceptanceStoryType')?.value || 'Standard';
        const duration = document.getElementById('acceptanceDuration').value;
        const deliveryDate = document.getElementById('acceptanceDeliveryDate').value;
        const rate = document.getElementById('acceptanceRate').value;
        const contractAccepted = document.getElementById('acceptanceAgreement').checked;
        const presenter = document.getElementById('acceptancePresenter').value;
        const legal_req = document.querySelector('input[name="acceptanceLegalReq"]:checked')?.value || 'no';
        const isSensitive = document.getElementById('acceptanceIsSensitive')?.checked || false;
        const permittedUids = Array.from(document.querySelectorAll('input[name="acceptancePermittedReviewers"]:checked')).map(cb => cb.value);
        
        const liveStudioInterview = (storyType === 'Studio');
        const liveStudioSeason = liveStudioInterview ? document.getElementById('acceptanceSeasonNum')?.value || null : null;
        const liveStudioEpisode = liveStudioInterview ? document.getElementById('acceptanceEpisodeNum')?.value || null : null;
        
        acceptanceModal.classList.remove('active');
        const res = await executeProposalAction(id, 'accept', { 
            manualCommissionNumber: storyType === 'TFU' ? null : manualCommissionNumber,
            storyType,
            duration, 
            deliveryDate, 
            rate, 
            contractAccepted,
            presenter,
            legal_req,
            liveStudioInterview,
            liveStudioSeason,
            liveStudioEpisode,
            isSensitive,
            permittedUids
        });

        if (res && res.success) {
            window.open(`commission_agreement.html?id=${id}`, '_blank');
        }
    };
}

const aClose = document.getElementById('acceptanceModalCloseBtn');
const aCancel = document.getElementById('acceptanceModalCancelBtn');
if (aClose) aClose.onclick = () => acceptanceModal.classList.remove('active');
if (aCancel) aCancel.onclick = () => acceptanceModal.classList.remove('active');

// --- EDIT COMMISSION MODAL LOGIC ---
const editCommissionModal = document.getElementById('editCommissionModal');
const editCommissionForm = document.getElementById('editCommissionForm');

window.openEditCommissionModal = (id) => {
    const proposal = globalProposals.find(p => p.id === id);
    if (!proposal) return;

    const acc = proposal.acceptanceDetails || {};
    document.getElementById('editCommProposalId').value = id;
    document.getElementById('editCommNum').value = proposal.commissionNumber || '';
    document.getElementById('editCommDeliveryDate').value = acc.deliveryDate || '';
    document.getElementById('editCommDuration').value = acc.duration || '';
    document.getElementById('editCommRate').value = acc.rate || '';

    // Pre-populate Presenter and Legal Req
    const presenterEl = document.getElementById('editCommPresenter');
    if (presenterEl) {
        presenterEl.value = acc.presenter || '';
    }
    const legalReq = acc.legal_req || proposal.legal_req || 'no';
    const legalRadio = document.querySelector(`input[name="editCommLegalReq"][value="${legalReq}"]`);
    if (legalRadio) legalRadio.checked = true;

    // Populate Sensitivity
    const editSensCheckbox = document.getElementById('editCommIsSensitive');
    const editSensWrapper = document.getElementById('editCommReviewerWrapper');
    if (editSensCheckbox && editSensWrapper) {
        editSensCheckbox.checked = proposal.isSensitive === true;
        if (editSensCheckbox.checked) {
            editSensWrapper.classList.remove('hidden');
        } else {
            editSensWrapper.classList.add('hidden');
        }
        loadReviewersList('editCommReviewerList', proposal.permittedUids || [], 'editCommPermittedReviewers');
        editSensCheckbox.onchange = () => {
            if (editSensCheckbox.checked) {
                editSensWrapper.classList.remove('hidden');
            } else {
                editSensWrapper.classList.add('hidden');
            }
        };
    }

    // Populate Producers Dropdown
    const producerSelect = document.getElementById('editCommProducer');
    if (producerSelect) {
        producerSelect.innerHTML = '<option value="">-- Keep Current Producer --</option>';
        if (window.producersCache) {
            window.producersCache.forEach(prod => {
                const opt = document.createElement('option');
                opt.value = prod.id;
                opt.textContent = `${prod.name} ${prod.surname}`;
                if (prod.id === proposal.submittedBy) {
                    opt.selected = true;
                }
                producerSelect.appendChild(opt);
            });
        }
    }

    editCommissionModal.classList.add('active');
    validateCommissionNumber(document.getElementById('editCommNum'), document.getElementById('editCommFeedback'), id);
};

function validateCommissionNumber(inputEl, feedbackEl, currentId) {
    const val = inputEl.value.trim();
    if (!val) {
        feedbackEl.textContent = '';
        inputEl.style.borderColor = 'var(--border)';
        return;
    }
    
    const duplicate = globalProposals.find(p => p.commissionNumber === val && p.id !== currentId);
    if (duplicate) {
        feedbackEl.textContent = `⚠ Already used for "${duplicate.story_title}"`;
        feedbackEl.style.color = 'var(--danger)';
        inputEl.style.borderColor = 'var(--danger)';
    } else {
        feedbackEl.textContent = '✓ Available';
        feedbackEl.style.color = '#10b981';
        inputEl.style.borderColor = '#10b981';
    }
}

document.getElementById('acceptanceCommNum').addEventListener('input', (e) => {
    validateCommissionNumber(e.target, document.getElementById('acceptanceCommFeedback'), document.getElementById('acceptanceProposalId').value);
});

document.getElementById('editCommNum').addEventListener('input', (e) => {
    validateCommissionNumber(e.target, document.getElementById('editCommFeedback'), document.getElementById('editCommProposalId').value);
});

if (editCommissionForm) {
    editCommissionForm.onsubmit = async (e) => {
        e.preventDefault();
        const id = document.getElementById('editCommProposalId').value;
        const commissionNumber = document.getElementById('editCommNum').value.trim();
        const deliveryDate = document.getElementById('editCommDeliveryDate').value;
        const duration = document.getElementById('editCommDuration').value.trim();
        const rate = document.getElementById('editCommRate').value;
        const presenter = document.getElementById('editCommPresenter').value;
        const legal_req = document.querySelector('input[name="editCommLegalReq"]:checked')?.value || 'no';
        const newProducerId = document.getElementById('editCommProducer')?.value || '';
        const isSensitive = document.getElementById('editCommIsSensitive')?.checked || false;
        const permittedUids = Array.from(document.querySelectorAll('input[name="editCommPermittedReviewers"]:checked')).map(cb => cb.value);

        editCommissionModal.classList.remove('active');
        await executeProposalAction(id, 'edit-commission', { 
            commissionNumber, 
            deliveryDate, 
            duration, 
            rate, 
            presenter, 
            legal_req,
            newProducerId,
            isSensitive,
            permittedUids
        });
    };
}

const ecClose = document.getElementById('editCommModalCloseBtn');
const ecCancel = document.getElementById('editCommModalCancelBtn');
if (ecClose) ecClose.onclick = () => editCommissionModal.classList.remove('active');
if (ecCancel) ecCancel.onclick = () => editCommissionModal.classList.remove('active');

// --- TFU / STORY TYPE LOGIC ---
const acceptanceStoryTypeEl = document.getElementById('acceptanceStoryType');
const acceptanceCommNumGroup = document.getElementById('acceptanceCommNumGroup');
const acceptanceLiveStudioGroupEl = document.getElementById('acceptanceLiveStudioGroup');
const acceptanceSeasonNumEl = document.getElementById('acceptanceSeasonNum');
const acceptanceEpisodeNumEl = document.getElementById('acceptanceEpisodeNum');
const acceptanceCommNumEl = document.getElementById('acceptanceCommNum');
const acceptanceCommFeedbackEl = document.getElementById('acceptanceCommFeedback');

function updateLiveStudioCommNum() {
    const isStudio = (acceptanceStoryTypeEl && acceptanceStoryTypeEl.value === 'Studio');
    if (isStudio) {
        const season = (acceptanceSeasonNumEl ? acceptanceSeasonNumEl.value.trim() : '');
        const episode = (acceptanceEpisodeNumEl ? acceptanceEpisodeNumEl.value.trim() : '');
        if (season || episode) {
            acceptanceCommNumEl.value = `CB${season}${episode}`;
        } else {
            acceptanceCommNumEl.value = '';
        }
        // Trigger validation
        validateCommissionNumber(acceptanceCommNumEl, acceptanceCommFeedbackEl, document.getElementById('acceptanceProposalId').value);
    }
}

if (acceptanceStoryTypeEl) {
    acceptanceStoryTypeEl.addEventListener('change', (e) => {
        const type = e.target.value;
        
        if (type === 'TFU') {
            if (acceptanceCommNumGroup) acceptanceCommNumGroup.style.display = 'none';
            if (acceptanceLiveStudioGroupEl) acceptanceLiveStudioGroupEl.style.display = 'none';
            if (acceptanceCommNumEl) {
                acceptanceCommNumEl.readOnly = false;
                acceptanceCommNumEl.value = '';
                if (acceptanceCommFeedbackEl) acceptanceCommFeedbackEl.textContent = '';
                acceptanceCommNumEl.style.borderColor = 'var(--border)';
            }
        } else if (type === 'Studio') {
            if (acceptanceCommNumGroup) acceptanceCommNumGroup.style.display = 'block';
            if (acceptanceLiveStudioGroupEl) acceptanceLiveStudioGroupEl.style.display = 'grid';
            if (acceptanceCommNumEl) {
                acceptanceCommNumEl.readOnly = true;
                updateLiveStudioCommNum();
            }
        } else {
            if (acceptanceCommNumGroup) acceptanceCommNumGroup.style.display = 'block';
            if (acceptanceLiveStudioGroupEl) acceptanceLiveStudioGroupEl.style.display = 'none';
            if (acceptanceCommNumEl) {
                acceptanceCommNumEl.readOnly = false;
                acceptanceCommNumEl.value = '';
                if (acceptanceCommFeedbackEl) acceptanceCommFeedbackEl.textContent = '';
                acceptanceCommNumEl.style.borderColor = 'var(--border)';
            }
        }
    });
}

if (acceptanceSeasonNumEl) acceptanceSeasonNumEl.addEventListener('input', updateLiveStudioCommNum);
if (acceptanceEpisodeNumEl) acceptanceEpisodeNumEl.addEventListener('input', updateLiveStudioCommNum);


// --- DECOMMISSION MODAL LOGIC ---
const decommissionModal = document.getElementById('decommissionModal');
const decommissionForm = document.getElementById('decommissionForm');

window.openDecommissionModal = (id) => {
    const proposal = globalProposals.find(p => p.id === id);
    if (!proposal) return;
    
    document.getElementById('decommissionProposalId').value = id;
    document.getElementById('decommissionReason').value = '';
    
    decommissionModal.classList.add('active');
};

if (decommissionForm) {
    decommissionForm.onsubmit = async (e) => {
        e.preventDefault();
        const id = document.getElementById('decommissionProposalId').value;
        const decommissionReason = document.getElementById('decommissionReason').value.trim();
        
        decommissionModal.classList.remove('active');
        await executeProposalAction(id, 'decommission', { decommissionReason });
    };
}

const decClose = document.getElementById('decommissionModalCloseBtn');
const decCancel = document.getElementById('decommissionModalCancelBtn');
if (decClose) decClose.onclick = () => decommissionModal.classList.remove('active');
if (decCancel) decCancel.onclick = () => decommissionModal.classList.remove('active');

window.previewAgreement = () => {
    const id = document.getElementById('acceptanceProposalId').value;
    const manualCommNum = document.getElementById('acceptanceCommNum').value;
    const duration = document.getElementById('acceptanceDuration').value;
    const rate = document.getElementById('acceptanceRate').value;
    const presenter = document.getElementById('acceptancePresenter').value;
    const deliveryDate = document.getElementById('acceptanceDeliveryDate').value;
    
    let url = `commission_agreement.html?id=${id}&preview=true`;
    if (manualCommNum) url += `&commNum=${encodeURIComponent(manualCommNum)}`;
    if (duration) url += `&duration=${encodeURIComponent(duration)}`;
    if (rate) url += `&rate=${encodeURIComponent(rate)}`;
    if (presenter) url += `&presenter=${encodeURIComponent(presenter)}`;
    if (deliveryDate) url += `&deliveryDate=${encodeURIComponent(deliveryDate)}`;
    
    window.open(url, '_blank');
};

function debounce(func, wait) {
    let timeout;
    return function(...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => func.apply(this, args), wait);
    };
}

window.viewStoryLegalForms = async (proposalId, commNum, storyTitle) => {
    return openStoryLegalFormsModal({ proposalId, commNum, storyTitle, forceCanDelete: true, openFormsHubInNewTab: true });
};

window.deleteStoryLegalForm = async (formId, contributorName, formType, btnEl) => {
    const confirmMsg = `Are you sure you want to permanently delete this ${formType} for "${contributorName}"?\n\nThis will remove the submission and all attached signed documents from the server. This action cannot be undone.`;
    if (!confirm(confirmMsg)) return;

    const rowEl = btnEl.closest('.legal-form-item');
    const origContent = btnEl.innerHTML;
    btnEl.disabled = true;
    btnEl.innerHTML = '<span class="spinner-small" style="display:inline-block; vertical-align:middle; width:12px; height:12px; border-width:2px; margin-right:4px;"></span> Deleting...';

    try {
        const token = await window.auth.getIdToken();
        const res = await fetch('/api/admin/delete-legal-form', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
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

init();
