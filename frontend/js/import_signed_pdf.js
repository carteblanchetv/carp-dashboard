// import_signed_pdf.js — Reusable Import Signed PDF to Story & Story-Linking UI for CARP Dashboard

export const LEGAL_FORM_TYPE_OPTIONS = [
    { value: 'participant_release', label: 'Participant Release Form', icon: '👤' },
    { value: 'minor_release', label: 'Minor Release Form', icon: '🧒' },
    { value: 'location_agreement', label: 'Location Agreement', icon: '📍' },
    { value: 'footage_agreement', label: 'Footage Agreement', icon: '🎞️' },
    { value: 'music_agreement', label: 'Music Agreement', icon: '🎵' },
    { value: 'insert_sheet', label: 'Insert Sheet', icon: '📝' },
    { value: 'travel_booking', label: 'Travel Booking Form', icon: '✈️' },
    { value: 'other_release', label: 'Other Signed Release / Legal Form', icon: '📄' }
];

const PAGE_FORM_MAP = {
    'participant_release': { formType: 'participant_release', title: 'Participant Release Form 2026', accent: '#008fbe' },
    'minor_release': { formType: 'minor_release', title: 'Minor Release Form 2026', accent: '#9333ea' },
    'location_agreement': { formType: 'location_agreement', title: 'Location Agreement 2026', accent: '#10b981' },
    'footage_release_agreement': { formType: 'footage_agreement', title: 'Footage Agreement 2026', accent: '#d97706' },
    'music_agreement': { formType: 'music_agreement', title: 'Music Agreement 2026', accent: '#db2777' },
    'insert_sheet': { formType: 'insert_sheet', title: 'Insert Sheet 2026', accent: '#4f46e5' },
    'travel_booking': { formType: 'travel_booking', title: 'Travel Booking Form 2026', accent: '#0284c7' }
};

function escHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function guessFormTypeFromFilename(filename, fallback = 'participant_release') {
    const lower = String(filename || '').toLowerCase();
    if (/\bminor\b|\bmrf\b|parent|guardian/.test(lower)) return 'minor_release';
    if (/\blocation\b|\bloc\b|premises|property/.test(lower)) return 'location_agreement';
    if (/\bfootage\b|archive|video/.test(lower)) return 'footage_agreement';
    if (/\bmusic\b|track|audio|composer/.test(lower)) return 'music_agreement';
    if (/insert[\s_-]*sheet/.test(lower)) return 'insert_sheet';
    if (/\btravel\b|booking|flight/.test(lower)) return 'travel_booking';
    if (/\bparticipant\b|\bprf\b/.test(lower)) return 'participant_release';
    return null;
}

function detectFormTypeFromPdfText(text) {
    if (!text) return null;
    const t = String(text).toLowerCase();
    if (/minor\s+release\s+form|parent\s*\/?\s*legal\s+guardian|parental\s+or\s+legal\s+guardian|childname|minorname|children\s+under\s+18/.test(t)) {
        return 'minor_release';
    }
    if (/location\s+agreement|location\s+release|locationownername|property\s+address|filming\s+on\s+the\s+premises|enter\s+the\s+premises|premises\s+owner/.test(t)) {
        return 'location_agreement';
    }
    if (/footage\s+(release\s+)?agreement|footageownername|footage\s+description|courtesy\s+credit|third[\s-]+party\s+footage|licence.*footage/.test(t)) {
        return 'footage_agreement';
    }
    if (/music\s+(synchroni[sz]ation\s+)?agreement|musicownername|musictracks|trackduration|synchroni[sz]ation\s+licence|musical\s+composition/.test(t)) {
        return 'music_agreement';
    }
    if (/insert\s+sheet|on[\s-]+screen\s+supers|lower\s+thirds|post[\s-]+production\s+graphics/.test(t)) {
        return 'insert_sheet';
    }
    if (/travel\s+booking\s+form|travel\s*&\s*logistics|flight\s+details|car\s+hire|travelername|accommodation\s+details/.test(t)) {
        return 'travel_booking';
    }
    if (/participant\s+release\s+form|participantname|interview\s+on\s+camera|film\s+my\s+image\s+and\s+record\s+my\s+voice/.test(t)) {
        return 'participant_release';
    }
    return null;
}

function decodePdfHexString(hex) {
    const clean = String(hex || '').replace(/\s+/g, '');
    if (clean.length < 4 || clean.length % 2 !== 0) return '';
    // Handle UTF-16BE BOM (FEFF)
    if (clean.toUpperCase().startsWith('FEFF') && clean.length >= 8 && clean.length % 4 === 0) {
        let out = '';
        for (let i = 4; i < clean.length; i += 4) {
            const code = parseInt(clean.slice(i, i + 4), 16);
            if (code >= 32 && code <= 126) out += String.fromCharCode(code);
            else if (code === 10 || code === 13 || code === 9) out += ' ';
        }
        return out;
    }
    let out = '';
    for (let i = 0; i < clean.length; i += 2) {
        const code = parseInt(clean.slice(i, i + 2), 16);
        if (code >= 32 && code <= 126) out += String.fromCharCode(code);
        else if (code === 10 || code === 13 || code === 9) out += ' ';
    }
    return out;
}

async function inflateDeflateBytes(uint8) {
    if (typeof DecompressionStream === 'undefined' || !uint8 || uint8.byteLength < 8) return null;
    try {
        const stream = new Blob([uint8]).stream().pipeThrough(new DecompressionStream('deflate'));
        const buf = await new Response(stream).arrayBuffer();
        if (!buf || buf.byteLength === 0 || buf.byteLength > 260000) return null;
        return new Uint8Array(buf);
    } catch (e) {
        return null;
    }
}

function bytesToLatin1(bytes) {
    let out = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return out;
}

function extractStringsFromPdfContent(txt) {
    const parts = [];
    const hexRe = /<([0-9A-Fa-f]{4,})>/g;
    let hm;
    while ((hm = hexRe.exec(txt)) !== null) {
        const dec = decodePdfHexString(hm[1]).trim();
        if (dec.length >= 2) parts.push(dec);
    }
    const litRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let lm;
    while ((lm = litRe.exec(txt)) !== null) {
        const dec = lm[1].replace(/\\([()\\])/g, '$1').trim();
        if (dec.length >= 2) parts.push(dec);
    }
    return parts;
}

async function inspectPdfFileForAutoDetect(file) {
    try {
        const arrayBuf = await file.arrayBuffer();
        const bytes = new Uint8Array(arrayBuf);
        // Only scan up to first 6MB to keep detection near-instant even on huge scanned PDFs
        const scanSlice = bytes.length > 6 * 1024 * 1024 ? bytes.subarray(0, 6 * 1024 * 1024) : bytes;
        const latin1 = bytesToLatin1(scanSlice);
        const collected = [];

        // 1. Scan uncompressed text / AcroForm field names & values directly
        const titleOrMetaMatches = latin1.match(/\/(?:Title|Subject|T|V)\s*(?:\(([^()\\]*(?:\\.[^()\\]*)*)\)|<([0-9A-Fa-f]{4,})>)/g);
        if (titleOrMetaMatches) {
            for (const m of titleOrMetaMatches.slice(0, 80)) {
                const sub = extractStringsFromPdfContent(m);
                if (sub.length) collected.push(...sub);
            }
        }

        // 2. Inflate text-sized FlateDecode streams (skipping large image streams > 180KB compressed)
        const streamRe = /stream(?:\r\n|\n|\r)/g;
        let match;
        let inspectedStreams = 0;
        while ((match = streamRe.exec(latin1)) !== null && inspectedStreams < 40) {
            const start = match.index + match[0].length;
            const end = latin1.indexOf('endstream', start);
            if (end === -1) break;
            const rawLen = end - start;
            if (rawLen >= 10 && rawLen <= 180000) {
                let trimEnd = end;
                while (trimEnd > start && (scanSlice[trimEnd - 1] === 10 || scanSlice[trimEnd - 1] === 13)) {
                    trimEnd--;
                }
                const inflated = await inflateDeflateBytes(scanSlice.subarray(start, trimEnd));
                if (inflated) {
                    const txt = bytesToLatin1(inflated);
                    const strings = extractStringsFromPdfContent(txt);
                    if (strings.length > 0) {
                        collected.push(...strings);
                        // Early exit as soon as we positively identify the form type
                        const quickType = detectFormTypeFromPdfText(collected.join(' '));
                        if (quickType) {
                            return { formType: quickType, extractedText: collected.join(' ') };
                        }
                    }
                    inspectedStreams++;
                }
            }
        }

        const fullText = collected.join(' ').replace(/\s+/g, ' ');
        return { formType: detectFormTypeFromPdfText(fullText), extractedText: fullText };
    } catch (e) {
        return { formType: null, extractedText: '' };
    }
}

function smartFormatContributorName(rawName) {
    const cleaned = String(rawName || '').trim();
    if (!cleaned) return '';
    // Only title-case if the string is ALL UPPERCASE or all lowercase
    const isAllUpper = cleaned === cleaned.toUpperCase() && /[A-Z]/.test(cleaned);
    const isAllLower = cleaned === cleaned.toLowerCase() && /[a-z]/.test(cleaned);
    if (!isAllUpper && !isAllLower) return cleaned;

    const lowerParticles = new Set(['van', 'der', 'de', 'du', 'la', 'le', 'von', 'den', 'ten', 'ter', 'of', 'and']);
    return cleaned
        .toLowerCase()
        .split(/\s+/)
        .map((word, idx) => {
            if (idx > 0 && lowerParticles.has(word)) return word;
            return word.charAt(0).toUpperCase() + word.slice(1);
        })
        .join(' ');
}

function guessContributorFromFilename(filename, storyTitle = '') {
    let name = String(filename || '')
        .replace(/\.pdf$/i, '')
        .replace(/^(executed|dualsigned|dual_signed|signed|completed|carte_blanche|cb)[_\-\s]+/gi, '')
        .replace(/(participant[_\-\s]*release|minor[_\-\s]*release|location[_\-\s]*agreement|footage[_\-\s]*(release[_\-\s]*)?agreement|music[_\-\s]*agreement|insert[_\-\s]*sheet|travel[_\-\s]*booking|release[_\-\s]*form)[_\-\s]*/gi, '')
        .replace(/\b20\d{2}\b/g, '')
        .replace(/[_\-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (storyTitle && storyTitle.trim().length >= 3) {
        const cleanStory = storyTitle.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const stripped = name.replace(new RegExp(cleanStory, 'ig'), '').replace(/\s+/g, ' ').trim();
        if (stripped.length >= 2) name = stripped;
    }

    const fallback = String(filename || 'Signed Form').replace(/\.pdf$/i, '').replace(/[_\-]+/g, ' ').trim();
    return smartFormatContributorName(name || fallback);
}

function broadcastLegalFormsUpdate(status = 'IMPORTED') {
    try {
        localStorage.setItem('carp_legal_form_last_updated', String(Date.now()));
    } catch (e) {}
    try {
        const bc = new BroadcastChannel('carp_legal_forms_sync');
        bc.postMessage({ type: 'LEGAL_FORM_UPDATED', status, timestamp: Date.now() });
        setTimeout(() => { try { bc.close(); } catch (e) {} }, 250);
    } catch (e) {}
    try {
        if (typeof window.refreshCurrentLegalFormsModal === 'function') {
            window.refreshCurrentLegalFormsModal();
        }
    } catch (e) {}
}

async function authedFetch(url, options = {}) {
    if (window.auth && typeof window.auth.fetchWithAuth === 'function') {
        return window.auth.fetchWithAuth(url, options);
    }
    const headers = { ...(options.headers || {}) };
    if (window.auth && typeof window.auth.getIdToken === 'function') {
        const token = await window.auth.getIdToken();
        if (token) headers['Authorization'] = `Bearer ${token}`;
    }
    return fetch(url, { ...options, headers });
}

async function searchStories(query = '') {
    const res = await authedFetch(`/api/legal-forms/stories/search?q=${encodeURIComponent(query)}`);
    if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(errText || `Failed to search stories (${res.status})`);
    }
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Could not load stories');
    return data.stories || [];
}

function getStatusBadgeHtml(status) {
    const s = String(status || 'pending').toLowerCase();
    if (s === 'paid' || s === 'delivered') {
        return `<span style="font-size: 0.68rem; font-weight: 700; padding: 0.12rem 0.45rem; border-radius: 999px; background: rgba(16, 185, 129, 0.14); color: #10b981;">Delivered</span>`;
    }
    if (s === 'accepted') {
        return `<span style="font-size: 0.68rem; font-weight: 700; padding: 0.12rem 0.45rem; border-radius: 999px; background: rgba(0, 143, 190, 0.14); color: var(--primary, #008fbe);">Commissioned</span>`;
    }
    return `<span style="font-size: 0.68rem; font-weight: 700; padding: 0.12rem 0.45rem; border-radius: 999px; background: rgba(245, 158, 11, 0.14); color: #d97706;">Pending</span>`;
}

function getCurrentUserProducerName() {
    try {
        const u = window.auth?.getCurrentUser?.() || window.auth?.currentUser;
        if (!u) return '';
        return `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.displayName || '';
    } catch (e) {
        return '';
    }
}

/**
 * Opens the interactive "Import Signed PDF(s) to Story" modal.
 */
export function openImportSignedPdfModal({
    proposalId = '',
    commNum = '',
    storyTitle = '',
    producerName = '',
    defaultFormType = 'participant_release',
    lockStory = false,
    onImported = null
} = {}) {
    const existing = document.getElementById('carpImportSignedPdfModal');
    if (existing) existing.remove();

    const cleanComm = (commNum && commNum !== 'N/A' && commNum !== '—') ? String(commNum).trim() : '';
    let selectedStory = (proposalId || (lockStory && (cleanComm || storyTitle)))
        ? {
            id: proposalId || '',
            proposalId: proposalId || '',
            storyTitle: storyTitle || '',
            commissionNumber: cleanComm,
            producerName: producerName || ''
        }
        : null;

    let currentDefaultType = LEGAL_FORM_TYPE_OPTIONS.some(o => o.value === defaultFormType)
        ? defaultFormType
        : 'participant_release';

    const fileQueue = []; // { id, file, contributorName, formType, customType, status, errorMsg }
    let nextFileSeq = 1;
    let isUploading = false;
    let importedCountTotal = 0;

    const overlay = document.createElement('div');
    overlay.id = 'carpImportSignedPdfModal';
    overlay.style.cssText = 'position: fixed; inset: 0; background: rgba(15, 23, 42, 0.72); backdrop-filter: blur(5px); display: flex; align-items: center; justify-content: center; z-index: 100000; padding: 1rem; overflow-y: auto;';

    overlay.innerHTML = `
        <div style="background: var(--bg-card, #ffffff); color: var(--text-main, #0f172a); border: 1px solid var(--border, #cbd5e1); border-radius: 14px; max-width: 720px; width: 100%; max-height: 90vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.35);">
            <!-- Header -->
            <div style="padding: 1.2rem 1.5rem; border-bottom: 1px solid var(--border, #e2e8f0); background: var(--bg-light, #f8fafc); display: flex; justify-content: space-between; align-items: center; gap: 1rem;">
                <div style="display: flex; align-items: center; gap: 0.75rem;">
                    <div style="width: 40px; height: 40px; border-radius: 10px; background: rgba(0, 143, 190, 0.12); color: var(--primary, #008fbe); display: flex; align-items: center; justify-content: center; font-size: 1.3rem; flex-shrink: 0;">📥</div>
                    <div>
                        <h3 style="margin: 0; font-size: 1.15rem; font-weight: 800; color: var(--text-main, #0f172a);">Import Signed PDF to Story</h3>
                        <p style="margin: 0.15rem 0 0; font-size: 0.82rem; color: var(--text-muted, #64748b);">Upload one or multiple already-signed release forms and attach them directly to a story proposal.</p>
                    </div>
                </div>
                <button type="button" id="impCloseTopBtn" style="background: none; border: none; font-size: 1.6rem; color: var(--text-muted); cursor: pointer; line-height: 1; padding: 0.2rem;">&times;</button>
            </div>

            <!-- Body -->
            <div style="padding: 1.35rem 1.5rem; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 1.15rem;">

                <!-- 1. Story Picker / Locked Banner -->
                <div>
                    <label style="display: block; font-size: 0.78rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted, #64748b); margin-bottom: 0.45rem;">
                        Target Story / Proposal <span style="color: var(--danger, #ef4444);">*</span>
                    </label>
                    ${lockStory && selectedStory ? `
                        <div style="background: rgba(0, 143, 190, 0.08); border: 1.5px solid rgba(0, 143, 190, 0.35); border-radius: 10px; padding: 0.75rem 1rem; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem;">
                            <div style="display: flex; align-items: center; gap: 0.6rem; min-width: 0;">
                                <span style="font-size: 1.15rem;">📌</span>
                                <div style="min-width: 0;">
                                    <div style="font-weight: 700; font-size: 0.95rem; color: var(--text-main); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escHtml(selectedStory.storyTitle || 'Selected Story')}</div>
                                    <div style="font-size: 0.78rem; color: var(--text-muted);">
                                        ${selectedStory.commissionNumber ? `Comm #<strong>${escHtml(selectedStory.commissionNumber)}</strong>` : 'Pending / No Comm # yet'}
                                        ${selectedStory.producerName ? ` &bull; Producer: ${escHtml(selectedStory.producerName)}` : ''}
                                    </div>
                                </div>
                            </div>
                            <span style="font-size: 0.72rem; font-weight: 700; color: var(--primary, #008fbe); background: var(--bg-card, #fff); border: 1px solid rgba(0, 143, 190, 0.3); padding: 0.2rem 0.55rem; border-radius: 999px; white-space: nowrap;">Locked</span>
                        </div>
                    ` : `
                        <div style="position: relative;">
                            <div id="impSelectedStoryChip" style="display: ${selectedStory ? 'flex' : 'none'}; align-items: center; justify-content: space-between; gap: 0.75rem; background: rgba(0, 143, 190, 0.08); border: 1.5px solid var(--primary, #008fbe); border-radius: 10px; padding: 0.65rem 0.9rem;">
                                <div style="min-width: 0;">
                                    <div id="impSelectedStoryTitle" style="font-weight: 700; font-size: 0.92rem; color: var(--text-main);">${escHtml(selectedStory?.storyTitle || '')}</div>
                                    <div id="impSelectedStoryMeta" style="font-size: 0.78rem; color: var(--text-muted);">${selectedStory ? (selectedStory.commissionNumber ? `Comm #${escHtml(selectedStory.commissionNumber)}` : 'Pending / No Comm # yet') : ''}</div>
                                </div>
                                <button type="button" id="impChangeStoryBtn" class="btn-soft" style="font-size: 0.75rem; padding: 0.3rem 0.65rem; border-radius: 6px; cursor: pointer; white-space: nowrap;">Change Story</button>
                            </div>
                            <div id="impStorySearchWrapper" style="display: ${selectedStory ? 'none' : 'block'}; position: relative;">
                                <input type="text" id="impStorySearchInput" autocomplete="off" placeholder="Search by story title, commission #, or producer (e.g. Philippie East Crime)..." style="width: 100%; box-sizing: border-box; padding: 0.7rem 0.9rem; border-radius: 8px; border: 1px solid var(--border, #cbd5e1); background: var(--bg-light, #f8fafc); color: var(--text-main, #0f172a); font-size: 0.9rem;">
                                <div id="impStoryResults" style="display: none; position: absolute; top: calc(100% + 4px); left: 0; right: 0; max-height: 230px; overflow-y: auto; background: var(--bg-card, #ffffff); border: 1px solid var(--border, #cbd5e1); border-radius: 8px; box-shadow: 0 12px 24px rgba(0,0,0,0.2); z-index: 20;"></div>
                            </div>
                        </div>
                    `}
                </div>

                <!-- 2. Producer Name -->
                <div>
                    <label for="impProducerName" style="display: block; font-size: 0.78rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted, #64748b); margin-bottom: 0.4rem;">
                        Producer Name
                    </label>
                    <input type="text" id="impProducerName" value="${escHtml(producerName || selectedStory?.producerName || getCurrentUserProducerName())}" placeholder="Auto-filled from story or account" style="width: 100%; box-sizing: border-box; padding: 0.65rem 0.8rem; border-radius: 8px; border: 1px solid var(--border, #cbd5e1); background: var(--bg-light, #f8fafc); color: var(--text-main, #0f172a); font-size: 0.88rem;">
                </div>

                <!-- 3. Dropzone -->
                <div>
                    <label style="display: block; font-size: 0.78rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted, #64748b); margin-bottom: 0.45rem;">
                        Signed PDF File(s) <span style="color: var(--danger, #ef4444);">*</span>
                    </label>
                    <div id="impDropzone" style="border: 2px dashed rgba(0, 143, 190, 0.45); background: rgba(0, 143, 190, 0.04); border-radius: 12px; padding: 1.35rem 1rem; text-align: center; cursor: pointer; transition: all 0.2s;">
                        <input type="file" id="impFileInput" accept=".pdf,application/pdf" multiple style="display: none;">
                        <div style="font-size: 1.8rem; line-height: 1; margin-bottom: 0.4rem;">📄</div>
                        <div style="font-weight: 700; font-size: 0.92rem; color: var(--text-main);">Drag &amp; drop signed PDFs here, or <span style="color: var(--primary, #008fbe); text-decoration: underline;">browse files</span></div>
                        <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 0.25rem;">Supports selecting multiple signed PDFs at once (max 20 MB per file)</div>
                    </div>
                    <div id="impFileWarning" style="display: none; margin-top: 0.5rem; font-size: 0.8rem; color: #b91c1c; background: rgba(239, 68, 68, 0.08); border: 1px solid rgba(239, 68, 68, 0.25); padding: 0.5rem 0.75rem; border-radius: 6px;"></div>
                </div>

                <!-- 4. Queued PDF List -->
                <div id="impFileListSection" style="display: none;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.5rem;">
                        <span id="impQueueCountLabel" style="font-size: 0.8rem; font-weight: 700; color: var(--text-main);">0 PDFs selected</span>
                        <button type="button" id="impAddMoreBtn" style="background: none; border: none; color: var(--primary, #008fbe); font-size: 0.8rem; font-weight: 700; cursor: pointer; padding: 0;">+ Add More PDFs</button>
                    </div>
                    <div id="impFileList" style="display: flex; flex-direction: column; gap: 0.55rem; max-height: 230px; overflow-y: auto; padding-right: 2px;"></div>
                </div>

                <!-- 5. Optional Email Toggle -->
                <label style="display: flex; align-items: center; gap: 0.6rem; font-size: 0.82rem; color: var(--text-muted); cursor: pointer; user-select: none; padding: 0.2rem 0;">
                    <input type="checkbox" id="impSendEmailCheckbox" style="width: 16px; height: 16px; accent-color: var(--primary, #008fbe); cursor: pointer;">
                    <span>Also email imported PDF copies to the producer and <strong>release@carteblanche.co.za</strong></span>
                </label>

                <!-- 6. Status Banner -->
                <div id="impStatusBanner" style="display: none; padding: 0.75rem 1rem; border-radius: 8px; font-size: 0.86rem; font-weight: 600;"></div>
            </div>

            <!-- Footer -->
            <div style="padding: 1rem 1.5rem; border-top: 1px solid var(--border, #e2e8f0); background: var(--bg-light, #f8fafc); display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap;">
                <div style="font-size: 0.76rem; color: var(--text-muted);">
                    🔒 Imported PDFs are encrypted at rest and linked to the story's Legal Releases.
                </div>
                <div style="display: flex; gap: 0.6rem; align-items: center;">
                    <button type="button" id="impCancelBtn" class="btn-soft" style="padding: 0.6rem 1.1rem; font-size: 0.86rem; border-radius: 8px; cursor: pointer;">Cancel</button>
                    <button type="button" id="impUploadBtn" class="submit-btn" style="margin-top: 0; padding: 0.6rem 1.35rem; font-size: 0.86rem; background: var(--primary, #008fbe); color: white; border: none; border-radius: 8px; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 0.4rem;">
                        <span>📥</span> Import to Story
                    </button>
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);

    const dropzone = overlay.querySelector('#impDropzone');
    const fileInput = overlay.querySelector('#impFileInput');
    const fileWarning = overlay.querySelector('#impFileWarning');
    const fileListSection = overlay.querySelector('#impFileListSection');
    const fileListEl = overlay.querySelector('#impFileList');
    const queueCountLabel = overlay.querySelector('#impQueueCountLabel');
    const producerInput = overlay.querySelector('#impProducerName');
    const sendEmailCheckbox = overlay.querySelector('#impSendEmailCheckbox');
    const statusBanner = overlay.querySelector('#impStatusBanner');
    const uploadBtn = overlay.querySelector('#impUploadBtn');
    const cancelBtn = overlay.querySelector('#impCancelBtn');

    const closeModal = () => {
        if (isUploading) return;
        overlay.remove();
        if (importedCountTotal > 0 && typeof onImported === 'function') {
            onImported(importedCountTotal);
        }
    };

    overlay.querySelector('#impCloseTopBtn').addEventListener('click', closeModal);
    cancelBtn.addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeModal();
    });

    // Story Search (when not locked)
    const searchInput = overlay.querySelector('#impStorySearchInput');
    const searchResults = overlay.querySelector('#impStoryResults');
    const selectedChip = overlay.querySelector('#impSelectedStoryChip');
    const selectedTitleEl = overlay.querySelector('#impSelectedStoryTitle');
    const selectedMetaEl = overlay.querySelector('#impSelectedStoryMeta');
    const searchWrapper = overlay.querySelector('#impStorySearchWrapper');
    const changeStoryBtn = overlay.querySelector('#impChangeStoryBtn');

    function setSelectedStory(story) {
        selectedStory = story;
        if (!lockStory && selectedChip && searchWrapper) {
            if (story) {
                selectedTitleEl.textContent = story.storyTitle || 'Untitled Story';
                const commPart = story.commissionNumber ? `Comm #${story.commissionNumber}` : 'Pending / No Comm # yet';
                const prodPart = story.producerName ? ` • Producer: ${story.producerName}` : '';
                selectedMetaEl.textContent = `${commPart}${prodPart}`;
                selectedChip.style.display = 'flex';
                searchWrapper.style.display = 'none';
                if (story.producerName && !producerInput.value.trim()) {
                    producerInput.value = story.producerName;
                }
            } else {
                selectedChip.style.display = 'none';
                searchWrapper.style.display = 'block';
                setTimeout(() => searchInput?.focus(), 50);
            }
        }
    }

    if (changeStoryBtn) {
        changeStoryBtn.addEventListener('click', () => {
            if (isUploading) return;
            setSelectedStory(null);
            if (searchInput) {
                searchInput.value = '';
                runStorySearch('');
            }
        });
    }

    let searchTimer = null;
    async function runStorySearch(q) {
        if (!searchResults) return;
        searchResults.style.display = 'block';
        searchResults.innerHTML = `<div style="padding: 0.75rem 1rem; font-size: 0.82rem; color: var(--text-muted);">Searching stories...</div>`;
        try {
            const stories = await searchStories(q);
            if (stories.length === 0) {
                searchResults.innerHTML = `<div style="padding: 0.85rem 1rem; font-size: 0.82rem; color: var(--text-muted);">No matching stories found${q ? ` for "${escHtml(q)}"` : ''}.</div>`;
                return;
            }
            searchResults.innerHTML = stories.map(s => `
                <button type="button" class="imp-story-opt" data-id="${escHtml(s.proposalId)}" style="width: 100%; text-align: left; background: transparent; border: none; border-bottom: 1px solid var(--border, #e2e8f0); padding: 0.65rem 0.9rem; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; color: var(--text-main);">
                    <div style="min-width: 0;">
                        <div style="font-weight: 700; font-size: 0.88rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escHtml(s.storyTitle)}</div>
                        <div style="font-size: 0.75rem; color: var(--text-muted); margin-top: 0.1rem;">
                            ${s.commissionNumber ? `<strong>#${escHtml(s.commissionNumber)}</strong>` : 'No Comm #'}
                            ${s.producerName ? ` &bull; ${escHtml(s.producerName)}` : ''}
                        </div>
                    </div>
                    <div style="flex-shrink: 0;">${getStatusBadgeHtml(s.status)}</div>
                </button>
            `).join('');

            searchResults.querySelectorAll('.imp-story-opt').forEach((btn, idx) => {
                btn.addEventListener('mouseenter', () => { btn.style.background = 'rgba(0, 143, 190, 0.08)'; });
                btn.addEventListener('mouseleave', () => { btn.style.background = 'transparent'; });
                btn.addEventListener('click', () => {
                    setSelectedStory(stories[idx]);
                    searchResults.style.display = 'none';
                });
            });
        } catch (err) {
            searchResults.innerHTML = `<div style="padding: 0.75rem 1rem; font-size: 0.82rem; color: #b91c1c;">Error loading stories: ${escHtml(err.message)}</div>`;
        }
    }

    if (searchInput) {
        searchInput.addEventListener('focus', () => {
            runStorySearch(searchInput.value.trim());
        });
        searchInput.addEventListener('input', () => {
            clearTimeout(searchTimer);
            searchTimer = setTimeout(() => runStorySearch(searchInput.value.trim()), 200);
        });
        document.addEventListener('click', (e) => {
            if (searchWrapper && !searchWrapper.contains(e.target) && searchResults) {
                searchResults.style.display = 'none';
            }
        });

        // If storyTitle or commNum was pre-supplied without proposalId, try auto-matching once
        if (!selectedStory && (cleanComm || storyTitle)) {
            const initialQuery = cleanComm || storyTitle;
            searchInput.value = initialQuery;
            searchStories(initialQuery).then(stories => {
                const exact = stories.find(s =>
                    (cleanComm && s.commissionNumber.toLowerCase() === cleanComm.toLowerCase()) ||
                    (storyTitle && s.storyTitle.toLowerCase() === storyTitle.trim().toLowerCase())
                );
                if (exact) {
                    setSelectedStory(exact);
                }
            }).catch(() => {});
        }
    }

    function showFileWarning(msg) {
        if (!msg) {
            fileWarning.style.display = 'none';
            fileWarning.textContent = '';
            return;
        }
        fileWarning.style.display = 'block';
        fileWarning.textContent = msg;
    }

    function addFiles(filesList) {
        showFileWarning('');
        const rejected = [];
        for (const f of Array.from(filesList || [])) {
            const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
            if (!isPdf) {
                rejected.push(`${f.name} (not a PDF)`);
                continue;
            }
            if (f.size > 20 * 1024 * 1024) {
                rejected.push(`${f.name} (exceeds 20 MB)`);
                continue;
            }
            if (f.size === 0) {
                rejected.push(`${f.name} (empty file)`);
                continue;
            }
            const duplicate = fileQueue.some(q => q.file.name === f.name && q.file.size === f.size && q.status !== 'done');
            if (duplicate) continue;

            const fromName = guessFormTypeFromFilename(f.name);
            const entry = {
                id: nextFileSeq++,
                file: f,
                contributorName: guessContributorFromFilename(f.name, selectedStory?.storyTitle || storyTitle),
                formType: fromName || currentDefaultType,
                autoDetected: Boolean(fromName),
                customType: false,
                status: 'ready', // ready | uploading | done | error
                errorMsg: ''
            };
            fileQueue.push(entry);

            // Inspect PDF content asynchronously to auto-detect form type (works even when filename is just a person's name!)
            inspectPdfFileForAutoDetect(f).then(({ formType: detectedType }) => {
                if (detectedType && !entry.customType && entry.status === 'ready') {
                    entry.formType = detectedType;
                    entry.autoDetected = true;
                    renderQueue();
                }
            }).catch(() => {});
        }
        if (rejected.length > 0) {
            showFileWarning(`Skipped: ${rejected.join(', ')}`);
        }
        renderQueue();
    }

    function renderQueue() {
        if (fileQueue.length === 0) {
            fileListSection.style.display = 'none';
            return;
        }
        fileListSection.style.display = 'block';
        const readyCount = fileQueue.filter(i => i.status === 'ready' || i.status === 'error').length;
        const doneCount = fileQueue.filter(i => i.status === 'done').length;
        queueCountLabel.textContent = `${fileQueue.length} PDF${fileQueue.length === 1 ? '' : 's'} queued${doneCount > 0 ? ` (${doneCount} imported)` : ''}`;

        if (!isUploading) {
            if (readyCount > 0) {
                cancelBtn.style.display = '';
                cancelBtn.textContent = 'Cancel';
                uploadBtn.disabled = false;
                uploadBtn.innerHTML = `<span>📥</span> Import ${readyCount} PDF${readyCount === 1 ? '' : 's'} to Story`;
            } else if (doneCount > 0) {
                cancelBtn.style.display = 'none';
                uploadBtn.disabled = false;
                uploadBtn.innerHTML = `<span>✓</span> Done`;
            } else {
                cancelBtn.style.display = '';
                cancelBtn.textContent = 'Cancel';
                uploadBtn.disabled = true;
                uploadBtn.innerHTML = `<span>📥</span> Import to Story`;
            }
        }

        fileListEl.innerHTML = fileQueue.map(item => {
            const statusPill = item.status === 'done'
                ? `<span style="font-size: 0.72rem; font-weight: 700; color: #15803d; background: #dcfce7; padding: 0.15rem 0.5rem; border-radius: 999px;">✓ Imported</span>`
                : item.status === 'uploading'
                    ? `<span style="font-size: 0.72rem; font-weight: 700; color: #0369a1; background: #e0f2fe; padding: 0.15rem 0.5rem; border-radius: 999px;">⏳ Uploading...</span>`
                    : item.status === 'error'
                        ? `<span style="font-size: 0.72rem; font-weight: 700; color: #b91c1c; background: #fee2e2; padding: 0.15rem 0.5rem; border-radius: 999px;" title="${escHtml(item.errorMsg)}">⚠️ Failed</span>`
                        : `<span style="font-size: 0.72rem; font-weight: 600; color: var(--text-muted);">${formatBytes(item.file.size)}</span>`;

            const disabledAttr = (item.status === 'done' || item.status === 'uploading') ? 'disabled' : '';
            const rowTypeOptions = LEGAL_FORM_TYPE_OPTIONS.map(o =>
                `<option value="${o.value}" ${o.value === item.formType ? 'selected' : ''}>${escHtml(o.label)}</option>`
            ).join('');

            return `
                <div data-q-id="${item.id}" style="background: var(--bg-light, #f8fafc); border: 1px solid ${item.status === 'done' ? 'rgba(16, 185, 129, 0.4)' : item.status === 'error' ? 'rgba(239, 68, 68, 0.45)' : 'var(--border, #e2e8f0)'}; border-radius: 9px; padding: 0.65rem 0.75rem; display: flex; flex-direction: column; gap: 0.45rem;">
                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;">
                        <div style="display: flex; align-items: center; gap: 0.45rem; min-width: 0;">
                            <span>📄</span>
                            <span style="font-size: 0.8rem; font-weight: 700; color: var(--text-main); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${escHtml(item.file.name)}">${escHtml(item.file.name)}</span>
                        </div>
                        <div style="display: flex; align-items: center; gap: 0.45rem; flex-shrink: 0;">
                            ${item.autoDetected && item.status === 'ready' ? `<span style="font-size: 0.66rem; font-weight: 700; color: var(--primary, #008fbe); background: rgba(0, 143, 190, 0.12); border: 1px solid rgba(0, 143, 190, 0.3); padding: 0.1rem 0.42rem; border-radius: 999px;" title="Form type auto-detected from PDF">✨ Auto</span>` : ''}
                            ${statusPill}
                            ${item.status !== 'uploading' && item.status !== 'done' ? `
                                <button type="button" class="imp-remove-row" data-q-id="${item.id}" title="Remove file" style="background: none; border: none; color: var(--text-muted); font-size: 1.15rem; cursor: pointer; line-height: 1; padding: 0 0.2rem;">&times;</button>
                            ` : ''}
                        </div>
                    </div>
                    <div style="display: grid; grid-template-columns: 1.25fr 1fr; gap: 0.5rem;">
                        <input type="text" class="imp-row-name" data-q-id="${item.id}" value="${escHtml(item.contributorName)}" placeholder="Participant / Contributor name" ${disabledAttr} style="width: 100%; box-sizing: border-box; padding: 0.42rem 0.6rem; font-size: 0.8rem; border-radius: 6px; border: 1px solid var(--border, #cbd5e1); background: var(--bg-card, #ffffff); color: var(--text-main);">
                        <select class="imp-row-type" data-q-id="${item.id}" ${disabledAttr} style="width: 100%; box-sizing: border-box; padding: 0.42rem 0.5rem; font-size: 0.78rem; border-radius: 6px; border: 1px solid var(--border, #cbd5e1); background: var(--bg-card, #ffffff); color: var(--text-main);">
                            ${rowTypeOptions}
                        </select>
                    </div>
                    ${item.status === 'error' && item.errorMsg ? `<div style="font-size: 0.75rem; color: #b91c1c;">${escHtml(item.errorMsg)}</div>` : ''}
                </div>
            `;
        }).join('');

        fileListEl.querySelectorAll('.imp-row-name').forEach(inp => {
            inp.addEventListener('input', () => {
                const found = fileQueue.find(q => q.id === Number(inp.dataset.qId));
                if (found) found.contributorName = inp.value;
            });
        });
        fileListEl.querySelectorAll('.imp-row-type').forEach(sel => {
            sel.addEventListener('change', () => {
                const found = fileQueue.find(q => q.id === Number(sel.dataset.qId));
                if (found) {
                    found.formType = sel.value;
                    found.customType = true;
                }
            });
        });
        fileListEl.querySelectorAll('.imp-remove-row').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = fileQueue.findIndex(q => q.id === Number(btn.dataset.qId));
                if (idx !== -1) {
                    fileQueue.splice(idx, 1);
                    renderQueue();
                }
            });
        });
    }

    dropzone.addEventListener('click', () => {
        if (!isUploading) fileInput.click();
    });
    overlay.querySelector('#impAddMoreBtn').addEventListener('click', () => {
        if (!isUploading) fileInput.click();
    });
    fileInput.addEventListener('change', () => {
        if (fileInput.files && fileInput.files.length > 0) {
            addFiles(fileInput.files);
            fileInput.value = '';
        }
    });

    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (isUploading) return;
        dropzone.style.borderColor = 'var(--primary, #008fbe)';
        dropzone.style.background = 'rgba(0, 143, 190, 0.1)';
    });
    dropzone.addEventListener('dragleave', () => {
        dropzone.style.borderColor = 'rgba(0, 143, 190, 0.45)';
        dropzone.style.background = 'rgba(0, 143, 190, 0.04)';
    });
    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.style.borderColor = 'rgba(0, 143, 190, 0.45)';
        dropzone.style.background = 'rgba(0, 143, 190, 0.04)';
        if (isUploading) return;
        if (e.dataTransfer?.files?.length) {
            addFiles(e.dataTransfer.files);
        }
    });

    function showStatusBanner(msg, type = 'info') {
        statusBanner.style.display = 'block';
        if (type === 'success') {
            statusBanner.style.background = 'rgba(16, 185, 129, 0.14)';
            statusBanner.style.border = '1px solid rgba(16, 185, 129, 0.4)';
            statusBanner.style.color = 'var(--success, #10b981)';
        } else if (type === 'error') {
            statusBanner.style.background = 'rgba(239, 68, 68, 0.12)';
            statusBanner.style.border = '1px solid rgba(239, 68, 68, 0.4)';
            statusBanner.style.color = 'var(--danger, #ef4444)';
        } else {
            statusBanner.style.background = 'rgba(0, 143, 190, 0.1)';
            statusBanner.style.border = '1px solid rgba(0, 143, 190, 0.3)';
            statusBanner.style.color = 'var(--primary, #008fbe)';
        }
        statusBanner.textContent = msg;
    }

    uploadBtn.addEventListener('click', async () => {
        if (isUploading) return;

        if (!selectedStory || (!selectedStory.proposalId && !selectedStory.commissionNumber)) {
            showStatusBanner('Please select a target story / proposal first.', 'error');
            searchInput?.focus();
            return;
        }

        const pendingItems = fileQueue.filter(i => i.status === 'ready' || i.status === 'error');
        if (pendingItems.length === 0) {
            if (importedCountTotal > 0) {
                closeModal();
            } else {
                showStatusBanner('Please select at least one signed PDF file to import.', 'error');
            }
            return;
        }

        isUploading = true;
        uploadBtn.disabled = true;
        cancelBtn.disabled = true;

        let successThisRun = 0;
        let failThisRun = 0;

        for (let i = 0; i < pendingItems.length; i++) {
            const item = pendingItems[i];
            item.status = 'uploading';
            item.errorMsg = '';
            uploadBtn.innerHTML = `<span>⏳</span> Importing ${i + 1} of ${pendingItems.length}...`;
            showStatusBanner(`Uploading "${item.file.name}" (${i + 1}/${pendingItems.length})...`, 'info');
            renderQueue();

            try {
                const fd = new FormData();
                fd.append('pdf', item.file, item.file.name);
                fd.append('formType', item.formType || currentDefaultType);
                if (selectedStory.proposalId) fd.append('proposalId', selectedStory.proposalId);
                if (selectedStory.commissionNumber) fd.append('commissionNumber', selectedStory.commissionNumber);
                if (selectedStory.storyTitle) fd.append('storyTitle', selectedStory.storyTitle);
                fd.append('contributorName', (item.contributorName || '').trim() || item.file.name.replace(/\.pdf$/i, ''));
                if (producerInput.value.trim()) fd.append('producerName', producerInput.value.trim());
                if (sendEmailCheckbox.checked) fd.append('sendEmail', 'true');

                const res = await authedFetch('/api/import-signed-legal-pdf', {
                    method: 'POST',
                    body: fd
                });
                const result = await res.json().catch(() => ({}));
                if (!res.ok || !result.success) {
                    throw new Error(result.error || `Server error (${res.status})`);
                }
                item.status = 'done';
                successThisRun++;
                importedCountTotal++;
            } catch (err) {
                console.error('[ImportSignedPDF] Upload failed for', item.file.name, err);
                item.status = 'error';
                item.errorMsg = err.message || 'Upload failed';
                failThisRun++;
            }
            renderQueue();
        }

        isUploading = false;
        cancelBtn.disabled = false;

        if (successThisRun > 0) {
            broadcastLegalFormsUpdate('IMPORTED');
        }

        if (failThisRun === 0) {
            showStatusBanner(
                `✓ Successfully imported ${successThisRun} signed PDF${successThisRun === 1 ? '' : 's'} to "${selectedStory.storyTitle || selectedStory.commissionNumber}"!`,
                'success'
            );
            renderQueue();
        } else {
            showStatusBanner(
                `Imported ${successThisRun} PDF${successThisRun === 1 ? '' : 's'}; ${failThisRun} failed. You can retry the failed file(s).`,
                'error'
            );
            uploadBtn.disabled = false;
            renderQueue();
        }
    });
}

/**
 * Opens a compact modal to link an already-submitted online legal form to a story/proposal.
 */
export function openLinkFormToStoryModal({
    submissionId,
    formTitle = 'Signed Form',
    onLinked = null
} = {}) {
    if (!submissionId) return;
    const existing = document.getElementById('carpLinkStoryModal');
    if (existing) existing.remove();

    let pickedStory = null;

    const overlay = document.createElement('div');
    overlay.id = 'carpLinkStoryModal';
    overlay.style.cssText = 'position: fixed; inset: 0; background: rgba(15, 23, 42, 0.72); backdrop-filter: blur(5px); display: flex; align-items: center; justify-content: center; z-index: 100001; padding: 1rem;';
    overlay.innerHTML = `
        <div style="background: var(--bg-card, #ffffff); color: var(--text-main, #0f172a); border: 1px solid var(--border, #cbd5e1); border-radius: 14px; max-width: 520px; width: 100%; overflow: hidden; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.35);">
            <div style="padding: 1.1rem 1.35rem; border-bottom: 1px solid var(--border, #e2e8f0); background: var(--bg-light, #f8fafc); display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <h3 style="margin: 0; font-size: 1.05rem; font-weight: 800;">📌 Link Signed Form to Story</h3>
                    <p style="margin: 0.15rem 0 0; font-size: 0.8rem; color: var(--text-muted);">${escHtml(formTitle)}</p>
                </div>
                <button type="button" id="lnkCloseBtn" style="background: none; border: none; font-size: 1.5rem; color: var(--text-muted); cursor: pointer;">&times;</button>
            </div>
            <div style="padding: 1.25rem 1.35rem; display: flex; flex-direction: column; gap: 0.85rem;">
                <input type="text" id="lnkStoryInput" autocomplete="off" placeholder="Search story title, commission #, or producer..." style="width: 100%; box-sizing: border-box; padding: 0.7rem 0.9rem; border-radius: 8px; border: 1px solid var(--border, #cbd5e1); background: var(--bg-light, #f8fafc); color: var(--text-main); font-size: 0.9rem;">
                <div id="lnkStoryResults" style="max-height: 240px; overflow-y: auto; border: 1px solid var(--border, #e2e8f0); border-radius: 8px; background: var(--bg-card, #ffffff);"></div>
                <div id="lnkStatus" style="display: none; font-size: 0.84rem; font-weight: 600; padding: 0.6rem 0.8rem; border-radius: 6px;"></div>
            </div>
            <div style="padding: 0.9rem 1.35rem; border-top: 1px solid var(--border, #e2e8f0); background: var(--bg-light, #f8fafc); display: flex; justify-content: flex-end; gap: 0.6rem;">
                <button type="button" id="lnkCancelBtn" class="btn-soft" style="padding: 0.55rem 1rem; font-size: 0.85rem; border-radius: 6px; cursor: pointer;">Cancel</button>
                <button type="button" id="lnkConfirmBtn" class="submit-btn" disabled style="margin-top: 0; padding: 0.55rem 1.2rem; font-size: 0.85rem; background: var(--primary, #008fbe); color: white; border: none; border-radius: 6px; font-weight: 700; cursor: pointer;">Link to Story</button>
            </div>
        </div>
    `;

    document.body.appendChild(overlay);
    const input = overlay.querySelector('#lnkStoryInput');
    const listEl = overlay.querySelector('#lnkStoryResults');
    const confirmBtn = overlay.querySelector('#lnkConfirmBtn');
    const statusEl = overlay.querySelector('#lnkStatus');

    const close = () => overlay.remove();
    overlay.querySelector('#lnkCloseBtn').addEventListener('click', close);
    overlay.querySelector('#lnkCancelBtn').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

    async function loadList(q = '') {
        listEl.innerHTML = `<div style="padding: 0.85rem; font-size: 0.82rem; color: var(--text-muted); text-align: center;">Loading stories...</div>`;
        try {
            const stories = await searchStories(q);
            if (stories.length === 0) {
                listEl.innerHTML = `<div style="padding: 0.85rem; font-size: 0.82rem; color: var(--text-muted); text-align: center;">No matching stories found.</div>`;
                return;
            }
            listEl.innerHTML = stories.map(s => `
                <button type="button" class="lnk-opt" data-id="${escHtml(s.proposalId)}" style="width: 100%; text-align: left; background: ${pickedStory?.proposalId === s.proposalId ? 'rgba(0, 143, 190, 0.12)' : 'transparent'}; border: none; border-bottom: 1px solid var(--border, #e2e8f0); padding: 0.65rem 0.85rem; cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 0.65rem; color: var(--text-main);">
                    <div style="min-width: 0;">
                        <div style="font-weight: 700; font-size: 0.88rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escHtml(s.storyTitle)}</div>
                        <div style="font-size: 0.75rem; color: var(--text-muted);">${s.commissionNumber ? `#${escHtml(s.commissionNumber)}` : 'No Comm #'}${s.producerName ? ` &bull; ${escHtml(s.producerName)}` : ''}</div>
                    </div>
                    <div>${getStatusBadgeHtml(s.status)}</div>
                </button>
            `).join('');

            listEl.querySelectorAll('.lnk-opt').forEach((btn, idx) => {
                btn.addEventListener('click', () => {
                    pickedStory = stories[idx];
                    confirmBtn.disabled = false;
                    listEl.querySelectorAll('.lnk-opt').forEach(b => { b.style.background = 'transparent'; });
                    btn.style.background = 'rgba(0, 143, 190, 0.14)';
                });
            });
        } catch (err) {
            listEl.innerHTML = `<div style="padding: 0.85rem; font-size: 0.82rem; color: #b91c1c;">${escHtml(err.message)}</div>`;
        }
    }

    let timer = null;
    input.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => loadList(input.value.trim()), 200);
    });
    loadList('');

    confirmBtn.addEventListener('click', async () => {
        if (!pickedStory) return;
        confirmBtn.disabled = true;
        confirmBtn.textContent = 'Linking...';
        try {
            const res = await authedFetch('/api/link-legal-form-to-story', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    submissionId,
                    proposalId: pickedStory.proposalId
                })
            });
            const data = await res.json();
            if (!res.ok || !data.success) throw new Error(data.error || 'Failed to link form to story.');
            broadcastLegalFormsUpdate('LINKED');
            if (typeof onLinked === 'function') onLinked(pickedStory);
            close();
        } catch (err) {
            statusEl.style.display = 'block';
            statusEl.style.background = 'rgba(239, 68, 68, 0.1)';
            statusEl.style.color = '#b91c1c';
            statusEl.textContent = err.message;
            confirmBtn.disabled = false;
            confirmBtn.textContent = 'Link to Story';
        }
    });
}

/**
 * Auto-detects if the current page is one of the legal/production form pages
 * (and NOT an external co-signer view) and injects:
 *  1. An "Import Signed PDF" button in the top actions bar
 *  2. A compact "Link to Story" story-picker bar above the form fields
 */
export function initFormPageImportAndStoryTools() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const params = new URLSearchParams(window.location.search);
    const hasId = params.has('id');
    const isProducerAction = params.get('mode') === 'edit' || params.get('action') === 'approve' || params.get('action') === 'countersign';
    const isExternalCoSign = (hasId && !isProducerAction) ||
        document.documentElement.classList.contains('co-sign-mode') ||
        document.body?.classList.contains('co-sign-mode');

    if (isExternalCoSign) return;

    const pathSlug = (window.location.pathname || '').split('/').pop().replace(/\.html$/i, '').toLowerCase();
    const pageMeta = PAGE_FORM_MAP[pathSlug];
    if (!pageMeta) return;

    const runInjection = () => {
        if (document.body?.classList.contains('co-sign-mode')) return;

        // 1. Inject "Import Signed PDF" button into .form-top-actions
        const topActions = document.querySelector('.form-top-actions');
        if (topActions && !document.getElementById('importSignedPdfTopBtn')) {
            const btnGroup = topActions.querySelector('div') || topActions;
            const importBtn = document.createElement('button');
            importBtn.type = 'button';
            importBtn.id = 'importSignedPdfTopBtn';
            importBtn.className = 'btn-soft';
            importBtn.style.cssText = `font-size: 0.85rem; padding: 0.5rem 1rem; border: 1.5px solid ${pageMeta.accent}; color: ${pageMeta.accent}; font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 0.35rem;`;
            importBtn.innerHTML = '<span>📥</span> Import Signed PDF';
            importBtn.title = 'Upload an already-signed PDF copy and link it directly to a story proposal';
            importBtn.addEventListener('click', () => {
                const commEl = document.getElementById('commissionNumber') || document.getElementById('commNum');
                const storyEl = document.getElementById('storyName') || document.getElementById('storyTitle');
                const prodEl = document.getElementById('producerName');
                openImportSignedPdfModal({
                    proposalId: window.__selectedLegalFormProposalId || params.get('proposalId') || '',
                    commNum: (commEl?.value || params.get('comm') || params.get('commNum') || '').trim(),
                    storyTitle: (storyEl?.value || params.get('story') || '').trim(),
                    producerName: (prodEl?.value || params.get('producer') || '').trim(),
                    defaultFormType: pageMeta.formType,
                    lockStory: false
                });
            });
            btnGroup.prepend(importBtn);
        }

        // 2. Inject subtle "Link to Story" quick-picker bar at the top of the form (for logged-in producers/admins)
        const formEl = document.querySelector('.form-card-container form');
        if (formEl && !document.getElementById('carpStoryQuickLinkBar')) {
            const bar = document.createElement('div');
            bar.id = 'carpStoryQuickLinkBar';
            bar.style.cssText = 'background: rgba(0, 143, 190, 0.05); border: 1px solid rgba(0, 143, 190, 0.22); border-radius: 10px; padding: 0.75rem 1rem; margin-bottom: 1.5rem; position: relative;';
            bar.innerHTML = `
                <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap;">
                    <div style="display: flex; align-items: center; gap: 0.55rem; flex: 1; min-width: 220px;">
                        <span style="font-size: 1.05rem;">📌</span>
                        <div style="flex: 1; position: relative;">
                            <input type="text" id="carpQuickStoryInput" autocomplete="off" placeholder="Optional: Search &amp; link to a Story Proposal (auto-fills Comm # &amp; Story Name)..." style="width: 100%; box-sizing: border-box; padding: 0.48rem 0.75rem; font-size: 0.85rem; border-radius: 6px; border: 1px solid var(--border, #cbd5e1); background: var(--bg-card, #ffffff); color: var(--text-main);">
                            <div id="carpQuickStoryResults" style="display: none; position: absolute; top: calc(100% + 4px); left: 0; right: 0; max-height: 220px; overflow-y: auto; background: var(--bg-card, #ffffff); border: 1px solid var(--border, #cbd5e1); border-radius: 8px; box-shadow: 0 12px 24px rgba(0,0,0,0.18); z-index: 50;"></div>
                        </div>
                    </div>
                    <div id="carpQuickStoryBadge" style="display: none; align-items: center; gap: 0.45rem; font-size: 0.78rem; font-weight: 700; color: #15803d; background: rgba(16, 185, 129, 0.14); padding: 0.28rem 0.65rem; border-radius: 999px;">
                        <span id="carpQuickStoryBadgeText">Linked</span>
                        <button type="button" id="carpQuickStoryClearBtn" style="background: none; border: none; color: inherit; cursor: pointer; font-weight: 800; padding: 0 0.15rem;" title="Unlink story">&times;</button>
                    </div>
                </div>
            `;
            formEl.prepend(bar);

            const qInput = bar.querySelector('#carpQuickStoryInput');
            const qResults = bar.querySelector('#carpQuickStoryResults');
            const qBadge = bar.querySelector('#carpQuickStoryBadge');
            const qBadgeText = bar.querySelector('#carpQuickStoryBadgeText');
            const qClear = bar.querySelector('#carpQuickStoryClearBtn');

            const applyPickedStory = (story) => {
                window.__selectedLegalFormProposalId = story.proposalId;
                window.__selectedLegalFormStoryTitle = story.storyTitle;
                window.__selectedLegalFormCommNum = story.commissionNumber || '';
                const commEl = document.getElementById('commissionNumber') || document.getElementById('commNum');
                const storyEl = document.getElementById('storyName') || document.getElementById('storyTitle');
                const prodEl = document.getElementById('producerName');
                if (commEl && story.commissionNumber) commEl.value = story.commissionNumber;
                if (storyEl && story.storyTitle) storyEl.value = story.storyTitle;
                if (prodEl && !prodEl.value.trim() && story.producerName) prodEl.value = story.producerName;
                qInput.value = `${story.commissionNumber ? `#${story.commissionNumber} — ` : ''}${story.storyTitle}`;
                qBadgeText.textContent = `✓ Linked to ${story.storyTitle}`;
                qBadge.style.display = 'inline-flex';
                qResults.style.display = 'none';
            };

            qClear.addEventListener('click', () => {
                window.__selectedLegalFormProposalId = '';
                window.__selectedLegalFormStoryTitle = '';
                window.__selectedLegalFormCommNum = '';
                qInput.value = '';
                qBadge.style.display = 'none';
            });

            let qTimer = null;
            const runQuickSearch = async (val) => {
                qResults.style.display = 'block';
                qResults.innerHTML = `<div style="padding: 0.6rem 0.85rem; font-size: 0.8rem; color: var(--text-muted);">Searching stories...</div>`;
                try {
                    const stories = await searchStories(val);
                    if (stories.length === 0) {
                        qResults.innerHTML = `<div style="padding: 0.65rem 0.85rem; font-size: 0.8rem; color: var(--text-muted);">No matching stories found.</div>`;
                        return;
                    }
                    qResults.innerHTML = stories.map(s => `
                        <button type="button" class="carp-qs-item" style="width: 100%; text-align: left; background: transparent; border: none; border-bottom: 1px solid var(--border, #e2e8f0); padding: 0.55rem 0.8rem; cursor: pointer; display: flex; justify-content: space-between; align-items: center; gap: 0.6rem; color: var(--text-main);">
                            <div style="min-width: 0;">
                                <div style="font-weight: 700; font-size: 0.84rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escHtml(s.storyTitle)}</div>
                                <div style="font-size: 0.74rem; color: var(--text-muted);">${s.commissionNumber ? `#${escHtml(s.commissionNumber)}` : 'No Comm #'}${s.producerName ? ` &bull; ${escHtml(s.producerName)}` : ''}</div>
                            </div>
                            ${getStatusBadgeHtml(s.status)}
                        </button>
                    `).join('');
                    qResults.querySelectorAll('.carp-qs-item').forEach((btn, idx) => {
                        btn.addEventListener('mouseenter', () => { btn.style.background = 'rgba(0, 143, 190, 0.08)'; });
                        btn.addEventListener('mouseleave', () => { btn.style.background = 'transparent'; });
                        btn.addEventListener('click', () => applyPickedStory(stories[idx]));
                    });
                } catch (err) {
                    qResults.style.display = 'none';
                }
            };

            qInput.addEventListener('focus', () => runQuickSearch(qInput.value.trim()));
            qInput.addEventListener('input', () => {
                clearTimeout(qTimer);
                qTimer = setTimeout(() => runQuickSearch(qInput.value.trim()), 200);
            });
            document.addEventListener('click', (e) => {
                if (!bar.contains(e.target)) qResults.style.display = 'none';
            });

            // Auto-resolve if ?proposalId= or ?story= / ?comm= is present in URL
            const urlPropId = params.get('proposalId') || '';
            const urlStory = params.get('story') || '';
            const urlComm = params.get('comm') || params.get('commNum') || '';
            if (urlPropId) {
                window.__selectedLegalFormProposalId = urlPropId;
                qBadgeText.textContent = `✓ Linked to ${urlStory || 'Story'}`;
                qBadge.style.display = 'inline-flex';
                qInput.value = `${urlComm ? `#${urlComm} — ` : ''}${urlStory}`;
            } else if (urlComm || urlStory) {
                setTimeout(() => {
                    searchStories(urlComm || urlStory).then(stories => {
                        const match = stories.find(s =>
                            (urlComm && s.commissionNumber.toLowerCase() === urlComm.trim().toLowerCase()) ||
                            (urlStory && s.storyTitle.toLowerCase() === urlStory.trim().toLowerCase())
                        );
                        if (match) applyPickedStory(match);
                    }).catch(() => {});
                }, 600);
            }
        }
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', runInjection);
    } else {
        runInjection();
    }
}

// Expose globally for inline onclick handlers in non-module templates if needed
if (typeof window !== 'undefined') {
    window.openImportSignedPdfModal = openImportSignedPdfModal;
    window.openLinkFormToStoryModal = openLinkFormToStoryModal;
}
