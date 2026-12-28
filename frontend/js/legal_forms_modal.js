// legal_forms_modal.js — Unified Releases & Legal Forms modal with collapsible sections,
// "New since last checked" tracking, clean alignment, and Import Signed PDF integration.

import { openImportSignedPdfModal } from './import_signed_pdf.js?v=5.5.3';

const CATEGORY_CONFIGS = [
    { id: 'participant_release', title: 'Participant Release Forms', icon: '👤', types: ['participant_release'] },
    { id: 'minor_release', title: 'Minor Release Forms', icon: '🧒', types: ['minor_release'] },
    { id: 'music_agreement', title: 'Music Agreement Forms', icon: '🎵', types: ['music_agreement'] },
    { id: 'location_agreement', title: 'Location Agreement Forms', icon: '📍', types: ['location_agreement'] },
    { id: 'footage_release', title: 'Footage Release Forms', icon: '🎞️', types: ['footage_agreement', 'footage_release_agreement', 'footage_release'] },
    { id: 'insert_sheet', title: 'Insert Sheets', icon: '📝', types: ['insert_sheet'] },
    { id: 'insert_footage', title: 'Story Footage Declarations', icon: '🎬', types: ['insert_footage'] },
    { id: 'travel_booking', title: 'Travel Booking Forms', icon: '✈️', types: ['travel_booking'] }
];

const FORM_PAGE_MAP = {
    'participant_release': 'participant_release.html',
    'minor_release': 'minor_release.html',
    'location_agreement': 'location_agreement.html',
    'music_agreement': 'music_agreement.html',
    'footage_agreement': 'footage_release_agreement.html',
    'footage_release_agreement': 'footage_release_agreement.html',
    'footage_release': 'footage_release_agreement.html',
    'insert_sheet': 'insert_sheet.html',
    'insert_footage': 'insert_footage_declaration.html',
    'final_script': 'final_script.html',
    'episode_footage': 'footage_agreement.html',
    'control_sheet': 'control_sheet.html',
    'travel_booking': 'travel_booking.html'
};

function escHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escJsAttr(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function getTimestampMs(ts) {
    if (!ts) return 0;
    if (typeof ts === 'number') return ts;
    if (typeof ts._seconds === 'number') return ts._seconds * 1000;
    if (typeof ts.seconds === 'number') return ts.seconds * 1000;
    if (typeof ts.toMillis === 'function') return ts.toMillis();
    const parsed = new Date(ts).getTime();
    return isNaN(parsed) ? 0 : parsed;
}

function formatShortDate(ts) {
    const ms = getTimestampMs(ts);
    if (!ms) return '';
    try {
        return new Date(ms).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch (e) {
        return '';
    }
}

function formatLastChecked(ms) {
    if (!ms) return '';
    try {
        return new Date(ms).toLocaleString('en-GB', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit'
        });
    } catch (e) {
        return '';
    }
}

function getUserStorageIdentifier() {
    try {
        const u = window.auth?.getCurrentUser?.() || window.auth?.getUser?.() || window.auth?.currentUser;
        if (u) {
            return String(u.uid || u.email || 'user').toLowerCase().replace(/[^a-z0-9_-]/g, '_');
        }
    } catch (e) {}
    return 'default';
}

function getSeenStorageKey(proposalId, commNum) {
    const storyKey = String(proposalId || commNum || 'unknown').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
    return `carp_legal_modal_seen_v1_${getUserStorageIdentifier()}_${storyKey}`;
}

function readSeenRecord(proposalId, commNum) {
    try {
        const raw = localStorage.getItem(getSeenStorageKey(proposalId, commNum));
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
            return {
                lastCheckedAt: Number(parsed.lastCheckedAt) || 0,
                seenIds: Array.isArray(parsed.seenIds) ? parsed.seenIds : []
            };
        }
    } catch (e) {}
    return null;
}

function writeSeenRecord(proposalId, commNum, formIds) {
    try {
        const uniqueIds = Array.from(new Set((formIds || []).filter(Boolean)));
        localStorage.setItem(getSeenStorageKey(proposalId, commNum), JSON.stringify({
            lastCheckedAt: Date.now(),
            seenIds: uniqueIds
        }));
    } catch (e) {}
}

function ensureModalStyles() {
    if (document.getElementById('carpLegalFormsModalStyles')) return;
    const style = document.createElement('style');
    style.id = 'carpLegalFormsModalStyles';
    style.textContent = `
        .clfm-overlay {
            position: fixed;
            inset: 0;
            background: rgba(15, 23, 42, 0.74);
            backdrop-filter: blur(5px);
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 9999;
            padding: 1rem;
        }
        .clfm-dialog {
            background: var(--bg-card, #ffffff);
            color: var(--text-main, #0f172a);
            border: 1px solid var(--border, #cbd5e1);
            border-radius: 14px;
            max-width: 780px;
            width: 100%;
            max-height: 88vh;
            display: flex;
            flex-direction: column;
            overflow: hidden;
            box-shadow: 0 24px 48px -12px rgba(0, 0, 0, 0.42);
        }
        .clfm-header {
            padding: 1.15rem 1.5rem;
            border-bottom: 1px solid var(--border, #e2e8f0);
            background: var(--bg-light, #f8fafc);
            display: flex;
            justify-content: space-between;
            align-items: center;
            gap: 1rem;
        }
        .clfm-header-right {
            display: flex;
            align-items: center;
            gap: 0.65rem;
            flex-shrink: 0;
        }
        .clfm-toggle-all-btn {
            background: transparent;
            border: 1px solid var(--border, #cbd5e1);
            color: var(--text-muted, #64748b);
            font-size: 0.74rem;
            font-weight: 700;
            padding: 0.34rem 0.68rem;
            border-radius: 6px;
            cursor: pointer;
            transition: all 0.15s ease;
            white-space: nowrap;
        }
        .clfm-toggle-all-btn:hover {
            border-color: var(--primary, #008fbe);
            color: var(--primary, #008fbe);
            background: rgba(0, 143, 190, 0.08);
        }
        .clfm-body {
            padding: 1.25rem 1.5rem;
            overflow-y: auto;
            flex: 1;
            display: flex;
            flex-direction: column;
            gap: 1rem;
        }
        .clfm-new-banner {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 0.75rem;
            flex-wrap: wrap;
            padding: 0.65rem 0.95rem;
            border-radius: 9px;
            background: rgba(245, 158, 11, 0.11);
            border: 1px solid rgba(245, 158, 11, 0.35);
            color: var(--text-main, #0f172a);
            font-size: 0.82rem;
        }
        .clfm-group {
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 10px;
            overflow: hidden;
            background: var(--bg-card, #ffffff);
        }
        .clfm-group-header {
            width: 100%;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 0.75rem;
            padding: 0.75rem 1rem;
            background: var(--bg-light, #f8fafc);
            border: none;
            border-bottom: 1px solid var(--border, #e2e8f0);
            cursor: pointer;
            text-align: left;
            color: var(--text-main, #0f172a);
            transition: background 0.15s ease;
        }
        .clfm-group.collapsed .clfm-group-header {
            border-bottom: none;
        }
        .clfm-group-header:hover {
            background: rgba(0, 143, 190, 0.07);
        }
        .clfm-group-title-wrap {
            display: flex;
            align-items: center;
            gap: 0.55rem;
            min-width: 0;
        }
        .clfm-chevron {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 20px;
            height: 20px;
            font-size: 0.85rem;
            color: var(--text-muted, #64748b);
            transition: transform 0.18s ease;
            flex-shrink: 0;
        }
        .clfm-group.collapsed .clfm-chevron {
            transform: rotate(-90deg);
        }
        .clfm-group-title {
            margin: 0;
            font-size: 0.92rem;
            font-weight: 700;
            color: var(--text-main, #0f172a);
        }
        .clfm-group-counts {
            display: flex;
            align-items: center;
            gap: 0.45rem;
            flex-shrink: 0;
        }
        .clfm-count-pill {
            font-size: 0.72rem;
            font-weight: 700;
            min-width: 24px;
            height: 22px;
            padding: 0 0.48rem;
            border-radius: 999px;
            background: rgba(148, 163, 184, 0.18);
            color: var(--text-muted, #64748b);
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }
        .clfm-new-pill {
            font-size: 0.68rem;
            font-weight: 800;
            letter-spacing: 0.03em;
            padding: 0.16rem 0.5rem;
            border-radius: 999px;
            background: rgba(245, 158, 11, 0.18);
            color: #f59e0b;
            border: 1px solid rgba(245, 158, 11, 0.4);
            text-transform: uppercase;
            white-space: nowrap;
        }
        .clfm-group-body {
            padding: 0.65rem;
            display: flex;
            flex-direction: column;
            gap: 0.55rem;
        }
        .clfm-group.collapsed .clfm-group-body {
            display: none;
        }
        .clfm-item {
            background: var(--bg-light, #f8fafc);
            border: 1px solid var(--border, #e2e8f0);
            border-radius: 9px;
            padding: 0.78rem 0.95rem;
            display: grid;
            grid-template-columns: minmax(0, 1fr) auto;
            align-items: center;
            gap: 0.9rem;
            transition: border-color 0.15s ease, background 0.15s ease;
        }
        .clfm-item:hover {
            border-color: rgba(0, 143, 190, 0.4);
        }
        .clfm-item.is-new {
            border-left: 3px solid #f59e0b;
            background: rgba(245, 158, 11, 0.045);
        }
        .clfm-item-info {
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 0.34rem;
        }
        .clfm-item-name-row {
            display: flex;
            align-items: center;
            gap: 0.5rem;
            min-width: 0;
        }
        .clfm-item-name {
            font-weight: 700;
            font-size: 0.92rem;
            color: var(--text-main, #0f172a);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            line-height: 1.25;
        }
        .clfm-badges-row {
            display: flex;
            align-items: center;
            gap: 0.4rem;
            flex-wrap: wrap;
        }
        .clfm-badge {
            display: inline-flex;
            align-items: center;
            gap: 0.25rem;
            font-size: 0.69rem;
            font-weight: 700;
            line-height: 1;
            padding: 0.24rem 0.5rem;
            border-radius: 5px;
            white-space: nowrap;
        }
        .clfm-badge-completed {
            background: rgba(16, 185, 129, 0.14);
            color: #10b981;
            border: 1px solid rgba(16, 185, 129, 0.35);
        }
        .clfm-badge-approval {
            background: rgba(14, 165, 233, 0.14);
            color: #0ea5e9;
            border: 1px solid rgba(14, 165, 233, 0.35);
        }
        .clfm-badge-awaiting {
            background: rgba(245, 158, 11, 0.14);
            color: #f59e0b;
            border: 1px solid rgba(245, 158, 11, 0.35);
        }
        .clfm-badge-imported {
            background: rgba(0, 143, 190, 0.12);
            color: var(--primary, #008fbe);
            border: 1px solid rgba(0, 143, 190, 0.3);
        }
        .clfm-badge-new {
            background: #f59e0b;
            color: #0f172a;
            border: 1px solid #f59e0b;
            letter-spacing: 0.03em;
            text-transform: uppercase;
        }
        .clfm-meta-row {
            font-size: 0.77rem;
            color: var(--text-muted, #64748b);
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
            line-height: 1.3;
        }
        .clfm-actions {
            display: flex;
            align-items: center;
            justify-content: flex-end;
            gap: 0.4rem;
            flex-shrink: 0;
        }
        .clfm-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 0.32rem;
            height: 32px;
            padding: 0 0.72rem;
            font-size: 0.74rem;
            font-weight: 700;
            letter-spacing: 0.02em;
            border-radius: 6px;
            text-decoration: none;
            cursor: pointer;
            white-space: nowrap;
            transition: all 0.15s ease;
            border: 1px solid var(--border, #cbd5e1);
            background: var(--bg-card, #ffffff);
            color: var(--text-main, #334155);
            box-sizing: border-box;
        }
        .clfm-btn:hover {
            border-color: var(--primary, #008fbe);
            color: var(--primary, #008fbe);
        }
        .clfm-btn-primary {
            background: var(--primary, #008fbe);
            border-color: var(--primary, #008fbe);
            color: #ffffff;
        }
        .clfm-btn-primary:hover {
            opacity: 0.92;
            color: #ffffff;
        }
        .clfm-btn-approve {
            background: #16a34a;
            border-color: #16a34a;
            color: #ffffff;
        }
        .clfm-btn-approve:hover {
            opacity: 0.92;
            color: #ffffff;
        }
        .clfm-btn-link {
            background: rgba(59, 130, 246, 0.12);
            border-color: rgba(59, 130, 246, 0.35);
            color: #3b82f6;
        }
        .clfm-btn-danger {
            background: rgba(239, 68, 68, 0.11);
            border-color: rgba(239, 68, 68, 0.35);
            color: #ef4444;
        }
        .clfm-btn-danger:hover {
            background: rgba(239, 68, 68, 0.2);
            border-color: #ef4444;
            color: #ef4444;
        }
        .clfm-footer {
            padding: 0.95rem 1.5rem;
            border-top: 1px solid var(--border, #e2e8f0);
            background: var(--bg-light, #f8fafc);
            display: flex;
            justify-content: space-between;
            align-items: center;
            flex-wrap: wrap;
            gap: 0.65rem;
        }
        @media (max-width: 640px) {
            .clfm-item {
                grid-template-columns: 1fr;
                gap: 0.65rem;
            }
            .clfm-actions {
                justify-content: flex-start;
                flex-wrap: wrap;
            }
        }
    `;
    document.head.appendChild(style);
}

async function deleteLegalFormRequest(formId) {
    const token = await (window.auth?.getIdToken ? window.auth.getIdToken() : null);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch('/api/admin/delete-legal-form', {
        method: 'POST',
        headers,
        cache: 'no-store',
        body: JSON.stringify({ id: formId })
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 404) {
        return { success: true, alreadyDeleted: true };
    }
    if (!res.ok || !data.success) {
        throw new Error(data.error || `Failed to delete form (${res.status})`);
    }
    return data;
}

/**
 * Opens the unified Releases & Legal Forms modal for a story proposal.
 */
export async function openStoryLegalFormsModal({
    proposalId = '',
    commNum = '',
    storyTitle = '',
    forceCanDelete = false,
    openFormsHubInNewTab = false
} = {}) {
    ensureModalStyles();

    const existing = document.getElementById('carpStoryLegalFormsModal');
    if (existing) existing.remove();

    // Snapshot the user's previous check BEFORE we update it on close
    const previousSeenRecord = readSeenRecord(proposalId, commNum);
    let baselineSeenIds = previousSeenRecord ? new Set(previousSeenRecord.seenIds) : null;
    let baselineTimestamp = previousSeenRecord ? previousSeenRecord.lastCheckedAt : 0;

    // Persist expanded section state (collapsed by default) & track optimistic deletions across live refreshes
    const expandedGroups = new Set();
    const deletedIds = new Set();
    let activeDeletes = 0;
    let suppressFocusRefreshUntil = 0;
    let latestFormIds = [];
    let currentGroups = [];

    if (!window.copyLegalFormShareLink) {
        window.copyLegalFormShareLink = async (shareUrl, btnEl) => {
            try {
                await navigator.clipboard.writeText(shareUrl);
                if (btnEl) {
                    const orig = btnEl.innerHTML;
                    btnEl.innerHTML = '✓ Copied!';
                    setTimeout(() => { btnEl.innerHTML = orig; }, 2200);
                }
            } catch (e) {
                prompt('Copy Co-Signer Link:', shareUrl);
            }
        };
    }

    const overlay = document.createElement('div');
    overlay.id = 'carpStoryLegalFormsModal';
    overlay.className = 'clfm-overlay share-modal-overlay';
    overlay.innerHTML = `
        <div class="clfm-dialog">
            <div class="clfm-header">
                <div style="min-width: 0;">
                    <h3 style="margin: 0; font-size: 1.15rem; color: var(--text-main, #0f172a); font-weight: 800; display: flex; align-items: center; gap: 0.45rem;">
                        <span>📑</span>
                        <span>Releases &amp; Legal Forms</span>
                    </h3>
                    <p style="margin: 0.2rem 0 0; font-size: 0.84rem; color: var(--text-muted, #64748b); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">
                        <strong>${escHtml(commNum || 'No Comm #')}</strong> &bull; ${escHtml(storyTitle || 'Story')}
                    </p>
                </div>
                <div class="clfm-header-right">
                    <button type="button" id="clfmToggleAllBtn" class="clfm-toggle-all-btn" style="display: none;">Collapse All</button>
                    <button type="button" id="clfmCloseTopBtn" style="background: none; border: none; font-size: 1.6rem; color: var(--text-muted); cursor: pointer; line-height: 1; padding: 0.15rem;">&times;</button>
                </div>
            </div>

            <div id="legalFormsListContainer" class="clfm-body">
                <div style="text-align: center; padding: 2.5rem 1rem; color: var(--text-muted);">
                    <div class="spinner-small" style="margin: 0 auto 0.75rem;"></div>
                    Loading signed releases for this story...
                </div>
            </div>

            <div class="clfm-footer">
                <div style="display: flex; gap: 0.55rem; flex-wrap: wrap;">
                    <button type="button" id="clfmImportPdfBtn" style="font-size: 0.84rem; padding: 0.52rem 0.95rem; background: #10b981; color: #ffffff; border: none; border-radius: 7px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 0.35rem;">
                        <span>📥</span> Import Signed PDF
                    </button>
                    <a href="forms_hub.html?proposalId=${encodeURIComponent(proposalId)}&story=${encodeURIComponent(storyTitle)}&comm=${encodeURIComponent(commNum)}" ${openFormsHubInNewTab ? 'target="_blank"' : ''} style="font-size: 0.84rem; text-decoration: none; padding: 0.52rem 0.95rem; background: var(--primary, #008fbe); color: #ffffff; border-radius: 7px; font-weight: 700; display: inline-flex; align-items: center; gap: 0.35rem;">
                        <span>➕</span> Create New Release
                    </a>
                </div>
                <button type="button" id="clfmCloseBottomBtn" class="btn-soft" style="font-size: 0.84rem; padding: 0.5rem 1rem; border-radius: 7px; cursor: pointer;">Close</button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    const toggleAllBtn = overlay.querySelector('#clfmToggleAllBtn');

    function updateToggleAllLabel() {
        if (!toggleAllBtn || currentGroups.length <= 1) {
            if (toggleAllBtn) toggleAllBtn.style.display = 'none';
            return;
        }
        toggleAllBtn.style.display = 'inline-flex';
        const allExpanded = currentGroups.every(g => expandedGroups.has(g.id));
        toggleAllBtn.textContent = allExpanded ? 'Collapse All' : 'Expand All';
    }

    if (toggleAllBtn) {
        toggleAllBtn.addEventListener('click', () => {
            const allExpanded = currentGroups.every(g => expandedGroups.has(g.id));
            if (allExpanded) {
                expandedGroups.clear();
            } else {
                currentGroups.forEach(g => expandedGroups.add(g.id));
            }
            overlay.querySelectorAll('.clfm-group').forEach(el => {
                const gid = el.dataset.groupId;
                const isCol = !expandedGroups.has(gid);
                el.classList.toggle('collapsed', isCol);
                const headerBtn = el.querySelector('.clfm-group-header');
                if (headerBtn) headerBtn.setAttribute('aria-expanded', String(!isCol));
            });
            updateToggleAllLabel();
        });
    }

    const triggerImportModal = () => {
        openImportSignedPdfModal({
            proposalId,
            commNum,
            storyTitle,
            lockStory: true,
            onImported: () => loadLegalForms(true)
        });
    };
    overlay.querySelector('#clfmImportPdfBtn')?.addEventListener('click', triggerImportModal);

    function isFormNew(form) {
        if (!baselineSeenIds) return false; // First time checking this story: establish baseline
        if (baselineSeenIds.has(form.id)) return false;
        const formMs = getTimestampMs(form.submittedAt || form.completedAt || form.approvedAt);
        // Either unseen ID added after last check, or unseen ID with missing timestamp
        return !formMs || formMs >= baselineTimestamp - 5000 || !baselineSeenIds.has(form.id);
    }

    const loadLegalForms = async (isSilent = false) => {
        if (isSilent && (activeDeletes > 0 || Date.now() < suppressFocusRefreshUntil)) {
            return;
        }
        const container = overlay.querySelector('#legalFormsListContainer');
        if (!container) return;

        if (!isSilent) {
            container.innerHTML = `
                <div style="text-align: center; padding: 2.5rem 1rem; color: var(--text-muted);">
                    <div class="spinner-small" style="margin: 0 auto 0.75rem;"></div>
                    Loading signed releases for this story...
                </div>
            `;
        }

        try {
            const url = `/api/proposal-legal-forms?proposalId=${encodeURIComponent(proposalId)}&commNum=${encodeURIComponent(commNum)}&_t=${Date.now()}`;
            let res;
            const token = await (window.auth?.getIdToken ? window.auth.getIdToken() : null);
            if (window.auth && typeof window.auth.fetchWithAuth === 'function') {
                res = await window.auth.fetchWithAuth(url, { cache: 'no-store' });
            } else {
                const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
                res = await fetch(url, { headers, cache: 'no-store' });
            }
            const data = await res.json();

            const currentUser = window.auth ? (window.auth.getCurrentUser ? window.auth.getCurrentUser() : window.auth.getUser?.()) : null;
            const canDelete = forceCanDelete || Boolean(
                currentUser && (
                    (window.auth?.isAdmin && window.auth.isAdmin(currentUser)) ||
                    (window.auth?.isSuperAdmin && window.auth.isSuperAdmin(currentUser)) ||
                    (window.auth?.isEditorialProduction && window.auth.isEditorialProduction(currentUser))
                )
            );

            const forms = (data.success && Array.isArray(data.forms))
                ? data.forms.filter(f => !deletedIds.has(f.id))
                : [];
            latestFormIds = forms.map(f => f.id);

            if (forms.length === 0) {
                currentGroups = [];
                updateToggleAllLabel();
                container.innerHTML = `
                    <div style="text-align: center; padding: 2.5rem 1rem; color: var(--text-muted);">
                        <p style="font-size: 2rem; margin: 0 0 0.5rem;">📄</p>
                        <p style="font-weight: 700; color: var(--text-main); margin-bottom: 0.3rem;">No legal forms recorded yet</p>
                        <p style="font-size: 0.85rem; max-width: 400px; margin: 0 auto 1.25rem;">Signed forms linked to <strong>${escHtml(storyTitle || commNum || 'this story')}</strong> will appear here, or you can import existing signed PDFs right now.</p>
                        <button type="button" class="js-empty-import-pdf" style="font-size: 0.85rem; padding: 0.55rem 1.05rem; background: #10b981; color: #ffffff; border: none; border-radius: 7px; font-weight: 700; cursor: pointer;">
                            📥 Import Signed PDF(s)
                        </button>
                    </div>
                `;
                container.querySelector('.js-empty-import-pdf')?.addEventListener('click', triggerImportModal);
                return;
            }

            // Group forms into ordered collapsible categories
            const groups = CATEGORY_CONFIGS.map(cat => {
                const matched = forms.filter(f => cat.types.includes(f.formType));
                return {
                    id: cat.id,
                    title: cat.title,
                    icon: cat.icon,
                    isOther: false,
                    forms: matched
                };
            }).filter(g => g.forms.length > 0);

            const knownTypes = CATEGORY_CONFIGS.flatMap(c => c.types);
            const otherForms = forms.filter(f => !knownTypes.includes(f.formType));
            if (otherForms.length > 0) {
                groups.push({
                    id: 'other_releases',
                    title: 'Other Releases & Agreements',
                    icon: '📂',
                    isOther: true,
                    forms: otherForms
                });
            }

            currentGroups = groups;
            updateToggleAllLabel();

            // Count total new forms since last check
            const newFormsTotal = forms.filter(f => isFormNew(f)).length;
            const lastCheckedLabel = baselineTimestamp ? formatLastChecked(baselineTimestamp) : '';

            const newSummaryHtml = newFormsTotal > 0 ? `
                <div class="clfm-new-banner">
                    <div style="display: flex; align-items: center; gap: 0.5rem;">
                        <span class="clfm-badge clfm-badge-new">✨ ${newFormsTotal} New</span>
                        <span><strong>${newFormsTotal}</strong> new form${newFormsTotal === 1 ? '' : 's'} added since you last checked${lastCheckedLabel ? ` (${escHtml(lastCheckedLabel)})` : ''}.</span>
                    </div>
                    <button type="button" id="clfmMarkSeenBtn" style="background: none; border: none; color: #f59e0b; font-size: 0.76rem; font-weight: 700; cursor: pointer; text-decoration: underline; padding: 0;">Mark as seen</button>
                </div>
            ` : '';

            container.innerHTML = `
                ${newSummaryHtml}
                <div id="storyLegalFormsList" style="display: flex; flex-direction: column; gap: 0.85rem;">
                    ${groups.map(group => {
                        const groupNewCount = group.forms.filter(f => isFormNew(f)).length;
                        const isCollapsed = !expandedGroups.has(group.id);

                        return `
                            <div class="clfm-group ${isCollapsed ? 'collapsed' : ''}" data-group-id="${group.id}">
                                <button type="button" class="clfm-group-header" aria-expanded="${!isCollapsed}">
                                    <div class="clfm-group-title-wrap">
                                        <span class="clfm-chevron">▾</span>
                                        <span style="font-size: 1rem; line-height: 1;">${group.icon}</span>
                                        <h4 class="clfm-group-title">${escHtml(group.title)}</h4>
                                    </div>
                                    <div class="clfm-group-counts">
                                        ${groupNewCount > 0 ? `<span class="clfm-new-pill">✨ ${groupNewCount} New</span>` : ''}
                                        <span class="clfm-count-pill">${group.forms.length}</span>
                                    </div>
                                </button>
                                <div class="clfm-group-body">
                                    ${group.forms.map(f => {
                                        const isNew = isFormNew(f);
                                        const isImported = Boolean(f.isImportedPdf);
                                        const isCountersignable = ['participant_release', 'minor_release', 'location_agreement', 'music_agreement', 'footage_agreement', 'footage_release_agreement', 'footage_release'].includes(f.formType);
                                        const isApprovedOrDone = isImported ||
                                            !isCountersignable ||
                                            f.status === 'completed' ||
                                            f.status === 'APPROVED' ||
                                            f.status === 'approved' ||
                                            f.status === 'COMPLETED' ||
                                            !!f.approvedAt ||
                                            !!f.completedAt;

                                        const hasDualFile = (f.files || []).some(file =>
                                            file.fieldname === 'dualSignedPdf' ||
                                            (file.filename && (file.filename.startsWith('DualSigned_') || file.filename.startsWith('Executed_')))
                                        );

                                        const isAwaitingApproval = !isApprovedOrDone && (
                                            hasDualFile ||
                                            f.status === 'PENDING_APPROVAL' ||
                                            f.status === 'pending_producer_approval' ||
                                            f.status === 'pending_approval' ||
                                            !!f.hasParticipantSig ||
                                            !!f.cosignedAt
                                        );

                                        let statusClass = 'clfm-badge-awaiting';
                                        let statusLabel = '⏳ Awaiting Co-Signer';
                                        if (isApprovedOrDone || (hasDualFile && f.status !== 'PENDING_APPROVAL')) {
                                            statusClass = 'clfm-badge-completed';
                                            statusLabel = '✓ Completed';
                                        } else if (isAwaitingApproval) {
                                            statusClass = 'clfm-badge-approval';
                                            statusLabel = '✍️ Awaiting Approval';
                                        }

                                        const formattedType = (f.formType || 'release').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
                                        const primaryFile = (f.files && f.files.length > 0)
                                            ? (f.files.find(file => file.fieldname === 'dualSignedPdf' || (file.filename && file.filename.startsWith('DualSigned_'))) || f.files[f.files.length - 1])
                                            : null;
                                        const targetPage = FORM_PAGE_MAP[f.formType] || `${f.formType}.html`;
                                        const dateText = formatShortDate(f.completedAt || f.approvedAt || f.submittedAt);
                                        const metaParts = [];
                                        if (group.isOther) metaParts.push(formattedType);
                                        metaParts.push(`Producer: ${f.producerName || '—'}`);
                                        if (dateText) metaParts.push(dateText);
                                        const metaLine = metaParts.join(' • ');

                                        const shareUrl = f.shareUrl || `${window.location.origin}/s/${f.shareToken || f.id}`;

                                        return `
                                            <div class="clfm-item legal-form-item ${isNew ? 'is-new' : ''}" data-form-id="${escHtml(f.id)}">
                                                <div class="clfm-item-info">
                                                    <div class="clfm-item-name-row">
                                                        <span class="clfm-item-name" title="${escHtml(f.contributorName)}">${escHtml(f.contributorName)}</span>
                                                    </div>
                                                    <div class="clfm-badges-row">
                                                        ${isNew ? `<span class="clfm-badge clfm-badge-new">✨ New</span>` : ''}
                                                        <span class="clfm-badge ${statusClass}">${statusLabel}</span>
                                                        ${isImported ? `<span class="clfm-badge clfm-badge-imported">📥 Imported PDF</span>` : ''}
                                                    </div>
                                                    <div class="clfm-meta-row" title="${escHtml(metaLine)}">${escHtml(metaLine)}</div>
                                                </div>
                                                <div class="clfm-actions">
                                                    ${primaryFile ? `
                                                        <a href="/api/get-submission-file?id=${encodeURIComponent(f.id)}&path=${encodeURIComponent(primaryFile.storagePath)}&inline=true${token ? `&token=${encodeURIComponent(token)}` : ''}" target="_blank" class="clfm-btn" title="View signed PDF">
                                                            <span>📄</span> View PDF
                                                        </a>
                                                    ` : ''}
                                                    ${isImported && primaryFile ? `
                                                        <a href="/api/get-submission-file?id=${encodeURIComponent(f.id)}&path=${encodeURIComponent(primaryFile.storagePath)}&inline=false${token ? `&token=${encodeURIComponent(token)}` : ''}" target="_blank" class="clfm-btn" title="Download signed PDF">
                                                            <span>📥</span> Download
                                                        </a>
                                                    ` : ''}
                                                    ${!isImported && isCountersignable && !isApprovedOrDone ? `
                                                        ${isAwaitingApproval ? `
                                                            <a href="${targetPage}?id=${encodeURIComponent(f.id)}&action=approve" target="_blank" class="clfm-btn clfm-btn-approve" title="Review co-signed agreement and approve">
                                                                <span>✅</span> Review &amp; Approve
                                                            </a>
                                                        ` : `
                                                            <button type="button" class="clfm-btn clfm-btn-link" onclick="window.copyLegalFormShareLink('${escJsAttr(shareUrl)}', this)" title="Copy co-signing link">
                                                                <span>🔗</span> Copy Link
                                                            </button>
                                                            <a href="${targetPage}?id=${encodeURIComponent(f.id)}&action=countersign" target="_blank" class="clfm-btn clfm-btn-primary" title="Open to countersign">
                                                                <span>✍️</span> Countersign
                                                            </a>
                                                        `}
                                                    ` : ''}
                                                    ${!isImported ? `
                                                        <a href="${targetPage}?id=${encodeURIComponent(f.id)}&action=countersign&mode=edit" target="_blank" class="clfm-btn" title="Edit details">
                                                            <span>✏️</span> Edit
                                                        </a>
                                                    ` : ''}
                                                    ${canDelete ? `
                                                        <button type="button" class="clfm-btn clfm-btn-danger js-clfm-delete-btn" data-id="${escHtml(f.id)}" data-name="${escHtml(f.contributorName || 'Form')}" data-type="${escHtml(formattedType)}" title="Delete this legal form">
                                                            <span>🗑️</span> Delete
                                                        </button>
                                                    ` : ''}
                                                </div>
                                            </div>
                                        `;
                                    }).join('')}
                                </div>
                            </div>
                        `;
                    }).join('')}
                </div>
            `;

            // Bind collapsible section toggles
            container.querySelectorAll('.clfm-group-header').forEach(headerBtn => {
                headerBtn.addEventListener('click', () => {
                    const groupEl = headerBtn.closest('.clfm-group');
                    if (!groupEl) return;
                    const gid = groupEl.dataset.groupId;
                    const willCollapse = !groupEl.classList.contains('collapsed');
                    groupEl.classList.toggle('collapsed', willCollapse);
                    headerBtn.setAttribute('aria-expanded', String(!willCollapse));
                    if (willCollapse) expandedGroups.delete(gid);
                    else expandedGroups.add(gid);
                    updateToggleAllLabel();
                });
            });

            // Bind "Mark as seen" button
            container.querySelector('#clfmMarkSeenBtn')?.addEventListener('click', () => {
                writeSeenRecord(proposalId, commNum, latestFormIds);
                if (baselineSeenIds) {
                    latestFormIds.forEach(id => baselineSeenIds.add(id));
                }
                container.querySelector('.clfm-new-banner')?.remove();
                container.querySelectorAll('.clfm-new-pill, .clfm-badge-new').forEach(el => el.remove());
                container.querySelectorAll('.clfm-item.is-new').forEach(el => el.classList.remove('is-new'));
            });

            // Bind delete buttons with immediate optimistic DOM removal
            container.querySelectorAll('.js-clfm-delete-btn').forEach(delBtn => {
                delBtn.addEventListener('click', async () => {
                    const formId = delBtn.dataset.id;
                    const contributorName = delBtn.dataset.name || 'Form';
                    const formType = delBtn.dataset.type || 'Legal Form';
                    if (!formId || deletedIds.has(formId)) return;

                    // Suppress window focus refresh triggered by closing the native confirm() dialog
                    suppressFocusRefreshUntil = Date.now() + 2500;
                    const confirmMsg = `Are you sure you want to permanently delete this ${formType} for "${contributorName}"?\n\nThis will remove the submission and all attached signed documents from the server. This action cannot be undone.`;
                    const confirmed = confirm(confirmMsg);
                    suppressFocusRefreshUntil = Date.now() + 1500;
                    if (!confirmed) return;

                    // Immediately remove from UI & update counters
                    deletedIds.add(formId);
                    latestFormIds = latestFormIds.filter(id => id !== formId);
                    activeDeletes++;

                    const rowEl = delBtn.closest('.clfm-item');
                    const groupEl = delBtn.closest('.clfm-group');
                    if (rowEl) {
                        rowEl.remove();
                    }

                    if (groupEl) {
                        const remainingRows = groupEl.querySelectorAll('.clfm-item');
                        if (remainingRows.length === 0) {
                            const gid = groupEl.dataset.groupId;
                            currentGroups = currentGroups.filter(g => g.id !== gid);
                            groupEl.remove();
                            updateToggleAllLabel();
                        } else {
                            const countPill = groupEl.querySelector('.clfm-count-pill');
                            if (countPill) countPill.textContent = String(remainingRows.length);

                            const remainingNewInGroup = groupEl.querySelectorAll('.clfm-item.is-new').length;
                            const groupNewPill = groupEl.querySelector('.clfm-new-pill');
                            if (groupNewPill) {
                                if (remainingNewInGroup > 0) {
                                    groupNewPill.textContent = `✨ ${remainingNewInGroup} New`;
                                } else {
                                    groupNewPill.remove();
                                }
                            }
                        }
                    }

                    // Update top "N new forms" banner or empty state
                    const totalRemainingNew = container.querySelectorAll('.clfm-item.is-new').length;
                    const newBanner = container.querySelector('.clfm-new-banner');
                    if (newBanner) {
                        if (totalRemainingNew === 0) {
                            newBanner.remove();
                        } else {
                            const badge = newBanner.querySelector('.clfm-badge-new');
                            if (badge) badge.textContent = `✨ ${totalRemainingNew} New`;
                        }
                    }

                    if (container.querySelectorAll('.clfm-item').length === 0) {
                        currentGroups = [];
                        updateToggleAllLabel();
                        container.innerHTML = `
                            <div style="text-align: center; padding: 2.5rem 1rem; color: var(--text-muted);">
                                <p style="font-size: 2rem; margin: 0 0 0.5rem;">📄</p>
                                <p style="font-weight: 700; color: var(--text-main); margin-bottom: 0.3rem;">No legal forms recorded</p>
                                <p style="font-size: 0.85rem; max-width: 400px; margin: 0 auto 1.25rem;">All legal release forms for <strong>${escHtml(storyTitle || commNum || 'this story')}</strong> have been removed.</p>
                                <button type="button" class="js-empty-import-pdf" style="font-size: 0.85rem; padding: 0.55rem 1.05rem; background: #10b981; color: #ffffff; border: none; border-radius: 7px; font-weight: 700; cursor: pointer;">
                                    📥 Import Signed PDF(s)
                                </button>
                            </div>
                        `;
                        container.querySelector('.js-empty-import-pdf')?.addEventListener('click', triggerImportModal);
                    }

                    try {
                        await deleteLegalFormRequest(formId);
                        try {
                            localStorage.setItem('carp_legal_form_last_updated', String(Date.now()));
                            const bc = new BroadcastChannel('carp_legal_forms_sync');
                            bc.postMessage({ type: 'LEGAL_FORM_UPDATED', status: 'DELETED', timestamp: Date.now() });
                            setTimeout(() => { try { bc.close(); } catch (e) {} }, 200);
                        } catch (e) {}
                    } catch (err) {
                        console.error('Delete legal form failed:', err);
                        deletedIds.delete(formId);
                        alert(`Error deleting form: ${err.message}`);
                        suppressFocusRefreshUntil = 0;
                        loadLegalForms(false);
                    } finally {
                        activeDeletes = Math.max(0, activeDeletes - 1);
                    }
                });
            });
        } catch (err) {
            if (!isSilent) {
                container.innerHTML = `
                    <div style="text-align: center; padding: 2rem; color: var(--danger, #ef4444);">
                        Error loading legal forms: ${escHtml(err.message)}
                    </div>
                `;
            }
        }
    };

    // Real-time synchronization
    let syncBc = null;
    try {
        syncBc = new BroadcastChannel('carp_legal_forms_sync');
        syncBc.onmessage = (ev) => {
            if (ev && ev.data && (ev.data.type === 'LEGAL_FORM_UPDATED' || ev.data.status)) {
                loadLegalForms(true);
            }
        };
    } catch (e) {}

    const storageHandler = (e) => {
        if (e.key === 'carp_legal_form_last_updated') {
            loadLegalForms(true);
        }
    };
    window.addEventListener('storage', storageHandler);

    const focusHandler = () => loadLegalForms(true);
    window.addEventListener('focus', focusHandler);

    window.refreshCurrentLegalFormsModal = () => loadLegalForms(true);

    const close = () => {
        // Record everything currently loaded as seen when the user finishes checking the modal
        writeSeenRecord(proposalId, commNum, latestFormIds);
        try { if (syncBc) syncBc.close(); } catch (e) {}
        window.removeEventListener('storage', storageHandler);
        window.removeEventListener('focus', focusHandler);
        if (window.refreshCurrentLegalFormsModal) {
            window.refreshCurrentLegalFormsModal = null;
        }
        overlay.remove();
    };

    overlay.querySelector('#clfmCloseTopBtn')?.addEventListener('click', close);
    overlay.querySelector('#clfmCloseBottomBtn')?.addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    // Initial load
    await loadLegalForms(false);

    // If this was the very first time checking this story, establish baseline now
    // so any forms added during or after this visit are highlighted as NEW
    if (!previousSeenRecord) {
        baselineSeenIds = new Set(latestFormIds);
        baselineTimestamp = Date.now();
        writeSeenRecord(proposalId, commNum, latestFormIds);
    }
}
