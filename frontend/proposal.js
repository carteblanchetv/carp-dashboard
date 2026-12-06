// proposal.js
// VERSION: 5.4.5
import { getIdToken, fetchWithAuth, checkAuth, isAdmin, isSuperAdmin, isEditorialProduction } from './auth.js?v=5.1.1';

// Force reload if restored from Safari bfcache to prevent cached query parameters and state
window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
        window.location.reload();
    }
});

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatStoryDate(dateInput) {
    if (!dateInput) return '—';
    const date = dateInput._seconds ? new Date(dateInput._seconds * 1000) : new Date(dateInput);
    if (isNaN(date.getTime())) return '—';

    const day = date.getDate().toString().padStart(2, '0');
    const month = date.toLocaleString('default', { month: 'long' });
    const year = date.getFullYear();

    return `${day} ${month} ${year}`;
}

function maskPhone(phone) {
    if (!phone) return '';
    const clean = String(phone).trim();
    if (clean.length <= 4) return '••••';
    return clean.slice(0, 3) + ' ••• ••• ' + clean.slice(-2);
}

function maskEmail(email) {
    if (!email) return '';
    const parts = String(email).trim().split('@');
    if (parts.length !== 2) return '••••@••••';
    const name = parts[0];
    const maskedName = name.length > 2 ? name[0] + '•••' + name.slice(-1) : name[0] + '••';
    return `${maskedName}@${parts[1]}`;
}

window.toggleContactReveal = function(btn) {
    const parent = btn.closest('.contact-card-info');
    if (!parent) return;
    const vals = parent.querySelectorAll('.contact-val');
    const isMasked = btn.getAttribute('data-revealed') !== 'true';
    vals.forEach(val => {
        val.textContent = isMasked ? val.getAttribute('data-raw') : val.getAttribute('data-masked');
    });
    btn.setAttribute('data-revealed', isMasked ? 'true' : 'false');
    btn.textContent = isMasked ? '🔒 Mask Details (POPIA)' : '👁️ Reveal Details (POPIA)';
};


const urlParams = new URLSearchParams(window.location.search);
const isReadOnlyMode = urlParams.get('view') === 'text';

checkAuth(!isReadOnlyMode).then(user => {
    if (user) {
        window.auth.initNavBar(user);
    }
});

window.formatDoc = function(cmd, value) {
    if (cmd === 'createLink') {
        const url = prompt("Enter the URL:");
        if (url) document.execCommand(cmd, false, url);
    } else {
        document.execCommand(cmd, false, value);
    }
};

window.toggleSection = function(sectionId) {
    const section = document.getElementById(sectionId);
    if (section) {
        section.classList.toggle('collapsed');
    }
};

window.toggleSummaryHtml = function() {
    const editor = document.getElementById('summaryEditor');
    const htmlEditor = document.getElementById('summaryHtmlEditor');
    const btn = document.getElementById('toggleHtmlBtn');
    const summaryTextarea = document.getElementById('summary');

    if (htmlEditor.classList.contains('hidden')) {
        // Switch to HTML mode
        htmlEditor.value = editor.innerHTML;
        editor.classList.add('hidden');
        htmlEditor.classList.remove('hidden');
        btn.textContent = 'ðŸ‘ï¸ VIEW';
        btn.style.color = 'var(--success)';
        htmlEditor.focus();
    } else {
        // Switch to Rich mode
        editor.innerHTML = htmlEditor.value;
        htmlEditor.classList.add('hidden');
        editor.classList.remove('hidden');
        btn.textContent = '</> HTML';
        btn.style.color = 'var(--primary)';
        summaryTextarea.value = editor.innerHTML; // Final sync
        editor.focus();
    }
};

document.addEventListener('DOMContentLoaded', () => {
    console.log('Script loaded: proposal.js');
    const form = document.getElementById('proposalForm');
    let loggedInUser = null;
    // Presenter dropdown elements bypassed for dynamic list

    const summaryEditor = document.getElementById('summaryEditor');
    const summaryHtmlEditor = document.getElementById('summaryHtmlEditor');
    const summaryTextarea = document.getElementById('summary');
    const summaryCount = document.getElementById('summaryCount');

    if (summaryEditor && summaryTextarea) {
        summaryEditor.addEventListener('input', () => {
            summaryTextarea.value = summaryEditor.innerHTML;
            // Update word count
            const text = summaryEditor.innerText.trim();
            const words = text ? text.split(/\s+/).length : 0;
            if (summaryCount) summaryCount.textContent = `${words} / 5000 words`;
        });

        // Handle keyboard shortcuts
        summaryEditor.addEventListener('keydown', (e) => {
            if (e.ctrlKey || e.metaKey) {
                let cmd = null;
                if (e.key.toLowerCase() === 'b') cmd = 'bold';
                else if (e.key.toLowerCase() === 'i') cmd = 'italic';
                else if (e.key.toLowerCase() === 'u') cmd = 'underline';
                
                if (cmd) {
                    e.preventDefault();
                    if (typeof window.formatDoc === 'function') {
                        window.formatDoc(cmd);
                    } else {
                        document.execCommand(cmd, false, null);
                        // Manually trigger input to sync textarea
                        summaryEditor.dispatchEvent(new Event('input'));
                    }
                }
            }
        });
    }

    if (summaryHtmlEditor && summaryTextarea) {
        summaryHtmlEditor.addEventListener('input', () => {
            summaryTextarea.value = summaryHtmlEditor.value;
            const temp = document.createElement('div');
            temp.innerHTML = summaryHtmlEditor.value;
            const text = temp.innerText.trim();
            const words = text ? text.split(/\s+/).length : 0;
            if (summaryCount) summaryCount.textContent = `${words} / 5000 words`;
        });
    }

    const csPresenterSelect = document.getElementById('cs_presenter_name');
    const csPresenterOtherWrapper = document.getElementById('csPresenterOtherWrapper');
    const csPresenterOtherInput = document.getElementById('cs_presenter_other');

    function toggleCsOtherPresenter() {
        if (csPresenterSelect.value === 'Other') {
            csPresenterOtherWrapper.classList.remove('hidden');
        } else {
            csPresenterOtherWrapper.classList.add('hidden');
        }
    }

    if (csPresenterSelect) {
        csPresenterSelect.onchange = toggleCsOtherPresenter;
    }
    const loadingOverlay = document.getElementById('loadingOverlay');

    const urlParams = new URLSearchParams(window.location.search);
    let proposalId = urlParams.get('id');
    const viewMode = urlParams.get('view'); 
    let isEditMode = !!proposalId;
    const isAdminView = viewMode === 'admin';
    const isPreviewView = viewMode === 'preview';
    const isTextView = viewMode === 'text';
    const isReadOnly = isAdminView || isPreviewView || isTextView;

    function getTimeOptionsHtml(selectedVal = '') {
        // Normalize time value to HH:MM format
        if (selectedVal && selectedVal.length > 5) {
            selectedVal = selectedVal.substring(0, 5);
        }
        let html = '<option value="">-- Select Time --</option>';
        for (let h = 0; h < 24; h++) {
            const hStr = h.toString().padStart(2, '0');
            for (let m = 0; m < 60; m += 15) {
                const mStr = m.toString().padStart(2, '0');
                const val = `${hStr}:${mStr}`;
                const sel = val === selectedVal ? 'selected' : '';
                html += `<option value="${val}" ${sel}>${val}</option>`;
            }
        }
        return html;
    }

    function toggleCallSheetRequired(required) {
        const container = document.getElementById('callSheetSection');
        if (!container) return;
        const inputs = container.querySelectorAll('input, select, textarea');
        inputs.forEach(input => {
            input.removeAttribute('required');
        });

        if (required) {
            const rows = container.querySelectorAll('#csCrewTableBody tr');
            rows.forEach(row => {
                const roleInp = row.querySelector('input[name="cs_crew_role[]"]');
                if (roleInp) {
                    const roleVal = (roleInp.value || '').toLowerCase();
                    if (roleVal !== 'camera assistant') {
                        const rowInputs = row.querySelectorAll('input[name="cs_crew_name[]"], input[name="cs_crew_surname[]"], input[name="cs_crew_phone[]"]');
                        rowInputs.forEach(inp => inp.setAttribute('required', 'required'));
                    }
                }
            });
        }
    }

    function checkHasCallSheetData(csData) {
        if (!csData || typeof csData !== 'object') return false;
        const hasDates = Array.isArray(csData.shoot_dates) && csData.shoot_dates.some(d => d && String(d).trim() !== '');
        const hasCrew = Array.isArray(csData.crew) && csData.crew.some(m => {
            if (!m || typeof m !== 'object') return false;
            const hasName = m.name && String(m.name).trim() !== '';
            const hasSurname = m.surname && String(m.surname).trim() !== '';
            const hasPhone = m.phone && (typeof m.phone === 'string' ? m.phone.trim() !== '' : !!m.phone._encrypted);
            return Boolean(hasName || hasSurname || hasPhone);
        });
        const hasRisk = Boolean(csData.risk_assessment && String(csData.risk_assessment).trim() !== '');
        const hasMovement = Array.isArray(csData.movement_orders) && csData.movement_orders.some(s => Array.isArray(s.items) && s.items.length > 0);
        const hasEquipment = Boolean(csData.equipment && (
            csData.equipment.as_per_dop ||
            (Array.isArray(csData.equipment.cameras) && csData.equipment.cameras.length > 0) ||
            (Array.isArray(csData.equipment.audios) && csData.equipment.audios.length > 0) ||
            (csData.equipment.camera_desc && String(csData.equipment.camera_desc).trim() !== '') ||
            (csData.equipment.audio_desc && String(csData.equipment.audio_desc).trim() !== '')
        ));
        return Boolean(hasDates || hasCrew || hasRisk || hasMovement || hasEquipment);
    }

    // --- STANDALONE CALL SHEET MODE ---
    function checkStandaloneMode() {
        console.log("[DEBUG] checkStandaloneMode - Hash:", window.location.hash);
        
        if (!isEditMode && window.location.hash) {
            window.location.hash = '';
            return;
        }

        // Redirect legacy hash if needed
        if (window.location.hash === '#callSheetSection') {
            window.location.hash = '#CallSheet';
            return; // Hash change will trigger another event
        }

        const isCallSheetMode = (window.location.hash === '#CallSheet' || window.location.hash === '#CallSheetEdit') && isEditMode;
        const isCallSheetEdit = window.location.hash === '#CallSheetEdit' && isEditMode;
        const proposalContent = document.getElementById('proposalFormContent');
        const callSheetSec = document.getElementById('callSheetSection');
        const mainTitle = document.getElementById('pageMainTitle');
        const csTitle = document.getElementById('pageCallSheetTitle');
        const productionBar = document.getElementById('productionPhaseBar');
        const form = document.getElementById('proposalForm');

        const backBtn = document.getElementById('backToProposalBtn');
        const topEditCallSheetBtn = document.getElementById('topEditCallSheetBtn');
        if (topEditCallSheetBtn) {
            topEditCallSheetBtn.classList.add('hidden');
            topEditCallSheetBtn.style.display = 'none';
        }

        if (isCallSheetMode) {
            console.log("[DEBUG] Activating Call Sheet View");
            
            const proposalPdfBtn = document.getElementById('topDownloadProposalBtn');
            if (proposalPdfBtn) {
                proposalPdfBtn.classList.add('hidden');
                proposalPdfBtn.style.display = 'none';
            }
            const topEditProposalBtn = document.getElementById('topEditProposalBtn');
            if (topEditProposalBtn) {
                topEditProposalBtn.classList.add('hidden');
                topEditProposalBtn.style.display = 'none';
            }
            
            // Check if we should show read-only preview
            const csData = window.currentProposal && window.currentProposal.details && window.currentProposal.details.callSheet;
            const hasCallSheetData = checkHasCallSheetData(csData);
            
            if (!isCallSheetEdit && hasCallSheetData) {
                if (window.currentProposal) {
                    toggleCallSheetRequired(false);
                    showCallSheetPreview(window.currentProposal, window.linkedAssets || []);
                    return;
                }
            }

            // Otherwise, show fillable call sheet form
            console.log("[DEBUG] Activating Call Sheet Edit/Form View");
            toggleCallSheetRequired(true);
            const summaryDiv = document.getElementById('proposalSummary');
            if (summaryDiv) {
                summaryDiv.classList.add('hidden');
                summaryDiv.style.display = 'none';
            }

            if (proposalContent) proposalContent.classList.add('hidden');
            if (form) form.classList.remove('hidden'); // Ensure parent form is visible
            if (callSheetSec) {
                callSheetSec.classList.remove('hidden');
                callSheetSec.style.borderTop = 'none';
                callSheetSec.style.marginTop = '0';
            }

            // Ensure Call Sheet inputs are populated (saved data or defaults)
            if (window.currentProposal) {
                console.log("[DEBUG] Populating Call Sheet with loaded proposal data");
                populateCallSheetData(window.currentProposal);
            } else {
                const datesContainer = document.getElementById('cs_shoot_dates_container');
                if (datesContainer && datesContainer.children.length === 0) {
                    console.log("[DEBUG] Call Sheet empty in DOM, populating with empty defaults");
                    populateCallSheetData(null);
                }
            }

            if (mainTitle) mainTitle.classList.add('hidden');
            if (csTitle) csTitle.classList.remove('hidden');
            const btnProposal = document.getElementById('btnStoryProposal');
            if (btnProposal) btnProposal.classList.remove('hidden');
            const btnCS = document.getElementById('btnCallSheet');
            if (btnCS) {
                btnCS.style.background = 'var(--success)';
                btnCS.style.color = 'white';
            }

            if (backBtn) {
                console.log("[DEBUG] Unhiding Back to Proposal button");
                backBtn.classList.remove('hidden');
                backBtn.style.display = 'inline-block';
                const targetView = isAdminView ? 'admin' : (isPreviewView ? 'preview' : '');
                backBtn.href = targetView ? `proposal.html?id=${proposalId}&view=${targetView}` : `proposal.html?id=${proposalId}`;
                backBtn.onclick = (e) => {
                    e.preventDefault();
                    history.pushState(null, "", window.location.pathname + window.location.search);
                    checkStandaloneMode();
                    window.scrollTo(0, 0);
                };
            }
            if (productionBar) productionBar.classList.remove('hidden'); // Keep the tools visible
            const floatingBar = document.getElementById('floatingAdminBar');
            if (floatingBar) floatingBar.style.display = 'none'; // Hide admin bar in Call Sheet mode
            const assetsSec = document.getElementById('projectAssetsSection');
            if (assetsSec) assetsSec.classList.add('hidden');
            document.title = "Call Sheet - Carte Blanche";
        } else {
            console.log("[DEBUG] Activating Proposal View");
            toggleCallSheetRequired(false);

            const btnProposal = document.getElementById('btnStoryProposal');
            if (btnProposal) btnProposal.classList.add('hidden');
            const btnCS = document.getElementById('btnCallSheet');
            if (btnCS) {
                btnCS.style.background = 'rgba(16, 185, 129, 0.05)';
                btnCS.style.color = 'var(--success)';
            }

            const csPdfBtn = document.getElementById('topDownloadCallSheetBtn');
            if (csPdfBtn) {
                csPdfBtn.classList.add('hidden');
                csPdfBtn.style.display = 'none';
            }
            const topEditCsBtn = document.getElementById('topEditCallSheetBtn');
            if (topEditCsBtn) {
                topEditCsBtn.classList.add('hidden');
                topEditCsBtn.style.display = 'none';
            }
            if (backBtn) {
                backBtn.classList.add('hidden');
                backBtn.style.display = 'none';
            }
            if (mainTitle) mainTitle.classList.remove('hidden');
            if (csTitle) csTitle.classList.add('hidden');

            const summaryDiv = document.getElementById('proposalSummary');
            if (proposalContent) proposalContent.classList.remove('hidden');
            if (callSheetSec) {
                callSheetSec.classList.add('hidden');
                callSheetSec.style.borderTop = '2px solid var(--success)';
                callSheetSec.style.marginTop = '3rem';
            }

            const assetsSec = document.getElementById('projectAssetsSection');
            if (assetsSec && (isAdminView || isPreviewView)) assetsSec.classList.remove('hidden');

            if (window.currentProposal && isReadOnly) {
                showProposalPreview(window.currentProposal, window.linkedAssets || []);
            } else if (summaryDiv && isReadOnly) {
                summaryDiv.classList.remove('hidden');
                summaryDiv.style.display = 'block';
            }
            document.title = (window.currentProposal?.story_title || (isEditMode ? "Edit Proposal" : "New Proposal")) + " - Carte Blanche";
        }
    }
    window.addEventListener('hashchange', checkStandaloneMode);
    checkStandaloneMode();

    console.log("[DEBUG] View Mode:", viewMode, "isAdmin:", isAdminView, "isReadOnly:", isReadOnly);

    // Global Error Handler for debugging
    window.onerror = function(msg, url, lineNo, columnNo, error) {
        const errorMsg = `Error: ${msg} at ${lineNo}:${columnNo}`;
        console.error(errorMsg);
        const content = document.getElementById('proposalSummary');
        if (content) {
            content.innerHTML = `<div style="padding: 2rem; color: var(--danger); background: rgba(220, 53, 69, 0.1); border: 1px solid var(--danger); border-radius: 8px;">
                <h3>âš ï¸ JavaScript Error Detected</h3>
                <p>${errorMsg}</p>
                <p><small>${url}</small></p>
            </div>`;
            content.classList.remove('hidden');
        }
        return false;
    };

    // --- AUTO-COLLAPSE FOR EDIT MODE ---
    if (isEditMode) {
        const sectionsToCollapse = ['budgetSection', 'caseStudiesSection', 'expertsSection', 'additionalInfoSection'];
        sectionsToCollapse.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add('collapsed');
        });
    }

    // --- COUNTERS ---
    // --- COUNTERS ---
    const oneLiner = document.getElementById('one_liner');
    const oneLinerCount = document.getElementById('oneLinerCount');
    
    // summaryTextarea and summaryCount are already declared at the top

    oneLiner.addEventListener('input', () => {
        const count = oneLiner.value.length;
        oneLinerCount.textContent = `${count} / 300 characters`;
        oneLinerCount.style.color = count >= 300 ? 'var(--danger)' : 'var(--text-muted)';
    });

    if (summaryTextarea) {
        summaryTextarea.addEventListener('input', () => {
            const words = summaryTextarea.value.trim().split(/\s+/).filter(w => w.length > 0);
            const count = words.length;
            if (summaryCount) {
                summaryCount.textContent = `${count} / 5000 words`;
                summaryCount.style.color = count >= 5000 ? 'var(--danger)' : 'var(--text-muted)';
            }
        });
    }

    // --- TOGGLE BUDGET ---
    const budgetToggle = document.getElementById('extra_budget_toggle');
    const budgetContainer = document.getElementById('budgetItemsContainer');
    budgetToggle.addEventListener('change', (e) => {
        if (e.target.checked) {
            budgetContainer.classList.remove('hidden');
            if (document.getElementById('budgetTableBody').children.length === 0) addBudgetRow();
        } else {
            budgetContainer.classList.add('hidden');
        }
    });

    // --- SENSITIVITY TOGGLE ---
    const sensitivityToggle = document.getElementById('isSensitive');
    const reviewerWrapper = document.getElementById('reviewerSelectionWrapper');
    const reviewerList = document.getElementById('reviewerList');
    
    sensitivityToggle.addEventListener('change', async (e) => {
        if (e.target.checked) {
            reviewerWrapper.classList.remove('hidden');
            await loadReviewers();
        } else {
            reviewerWrapper.classList.add('hidden');
        }
    });

    // --- FOREIGN SPECIAL TOGGLE (Removed) ---
    const isForeignSpecial = false; 
    const sectionsToHide = ['budgetSection', 'caseStudiesSection', 'expertsSection', 'additionalInfoSection', 'sensitivitySection'];

    async function loadReviewers() {
        try {
            const token = await window.auth.getIdToken();
            const response = await fetch('/api/list-reviewers', {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            const result = await response.json();
            if (result.success) {
                reviewerList.innerHTML = result.reviewers.map(r => `
                    <label style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem; padding: 0.5rem; background: var(--bg-card); border: 1px solid var(--border); border-radius: 4px; cursor: pointer;">
                        <input type="checkbox" name="permittedReviewers" value="${r.uid}">
                        <span>${r.name} ${r.surname}</span>
                    </label>
                `).join('');
            }
        } catch (err) {
            reviewerList.innerHTML = '<div style="color:var(--danger);">Failed to load reviewers.</div>';
        }
    }

    // --- DYNAMIC TABLES ---
    function createGenericRow(tableId, html) {
        const tbody = document.getElementById(tableId);
        const tr = document.createElement('tr');
        tr.innerHTML = html + `<td><button type="button" class="remove-btn" title="Remove">&times;</button></td>`;
        tr.querySelector('.remove-btn').onclick = () => tr.remove();
        tbody.appendChild(tr);
        return tr;
    }

    function addBudgetRow() {
        return createGenericRow('budgetTableBody', `
            <td><input type="text" name="b_item[]" class="table-input" placeholder="Item..."></td>
            <td><input type="text" name="b_reason[]" class="table-input" placeholder="Reason..."></td>
        `);
    }

    function addCaseStudyRow() {
        return createGenericRow('caseStudiesTableBody', `
            <td><input type="text" name="cs_name[]" class="table-input" placeholder="First Name"></td>
            <td><input type="text" name="cs_surname[]" class="table-input" placeholder="Surname"></td>
            <td><input type="text" name="cs_role[]" class="table-input" placeholder="e.g. Victim, Whistleblower"></td>
            <td><input type="tel" name="cs_phone[]" class="table-input" placeholder="082 123 4567"></td>
            <td><input type="email" name="cs_email[]" class="table-input" placeholder="contact@domain.co.za"></td>
            <td style="text-align: center; vertical-align: middle;">
                <label style="cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 0.2rem; margin: 0; font-size: 0.75rem;" title="Flag as Confidential Source under POPIA">
                    <input type="checkbox" name="cs_confidential[]" value="true" style="cursor: pointer;">
                    <span>🔒</span>
                </label>
            </td>
        `);
    }

    function addExpertRow() {
        return createGenericRow('expertsTableBody', `
            <td><input type="text" name="ex_name[]" class="table-input" placeholder="First Name"></td>
            <td><input type="text" name="ex_surname[]" class="table-input" placeholder="Surname"></td>
            <td><input type="text" name="ex_role[]" class="table-input" placeholder="e.g. Forensic Analyst"></td>
            <td><input type="tel" name="ex_phone[]" class="table-input" placeholder="082 123 4567"></td>
            <td><input type="email" name="ex_email[]" class="table-input" placeholder="expert@domain.co.za"></td>
        `);
    }

    function addShootScheduleRow(data = {}) {
        return createGenericRow('shootScheduleTableBody', `
            <td><input type="date" name="ss_date[]" class="table-input" value="${data.date || ''}"></td>
            <td><input type="text" name="ss_time[]" class="table-input" value="${data.time || ''}" placeholder="e.g. 09:00"></td>
            <td><input type="text" name="ss_from[]" class="table-input" value="${data.from || ''}"></td>
            <td><input type="text" name="ss_to[]" class="table-input" value="${data.to || ''}"></td>
            <td><input type="text" name="ss_transport[]" class="table-input" value="${data.transport || ''}" placeholder="Car/Flight..."></td>
            <td><input type="text" name="ss_owner[]" class="table-input" value="${data.owner || ''}"></td>
            <td><input type="text" name="ss_driver[]" class="table-input" value="${data.driver || ''}"></td>
            <td><input type="text" name="ss_what[]" class="table-input" value="${data.what || ''}"></td>
        `);
    }

    function updateAllMovementOrderDateOptions() {
        const dateInputs = document.querySelectorAll('#cs_shoot_dates_container input[name="cs_shoot_dates[]"]');
        const dates = Array.from(dateInputs).map(inp => inp.value).filter(val => val !== '');
        document.querySelectorAll('.cs-mo-shoot-date').forEach(select => {
            const currentVal = select.value;
            select.innerHTML = '<option value="">-- Select Date --</option>';
            dates.forEach(d => {
                const opt = document.createElement('option');
                opt.value = d;
                opt.textContent = d;
                select.appendChild(opt);
            });
            select.value = currentVal;
        });
    }

    function addCsShootDate(dateVal = '') {
        const container = document.getElementById('cs_shoot_dates_container');
        if (!container) return;
        const rowId = 'cs_date_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        const div = document.createElement('div');
        div.id = rowId;
        div.className = 'cs-shoot-date-row';
        div.style.cssText = 'display: flex; gap: 0.5rem; align-items: center; min-width: 180px; max-width: 250px; flex: 1;';
        div.innerHTML = `
            <input type="date" class="cs-shoot-date-item" name="cs_shoot_dates[]" value="${dateVal}" style="flex: 1; min-width: 0;">
            <button type="button" class="btn-soft" onclick="document.getElementById('${rowId}').remove(); updateAllMovementOrderDateOptions();" style="padding: 0.5rem; color: var(--danger); border-color: var(--danger) !important; min-width: 35px; height: 38px;">✖</button>
        `;
        container.appendChild(div);
        
        const input = div.querySelector('input');
        input.onchange = updateAllMovementOrderDateOptions;
        input.oninput = updateAllMovementOrderDateOptions;
        
        updateAllMovementOrderDateOptions();
    }

    function addCsOtherCrewRow(role = '', name = '', surname = '', phone = '') {
        const tbody = document.getElementById('csCrewTableBody');
        if (!tbody) return;
        const rowId = 'cs_crew_row_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        const tr = document.createElement('tr');
        tr.id = rowId;
        tr.innerHTML = `
            <td><input type="text" name="cs_crew_role[]" value="${role}" placeholder="Role (e.g. Sound)" class="table-input"></td>
            <td><input type="text" name="cs_crew_name[]" value="${name}" placeholder="Name" class="table-input"></td>
            <td><input type="text" name="cs_crew_surname[]" value="${surname}" placeholder="Surname" class="table-input"></td>
            <td><input type="text" name="cs_crew_phone[]" value="${phone}" placeholder="+27 ..." class="table-input" oninput="this.value = formatSA(this.value)"></td>
            <td>
                <button type="button" class="btn-soft" onclick="document.getElementById('${rowId}').remove()" style="padding: 0.25rem 0.5rem; color: var(--danger); border-color: var(--danger) !important; min-width: 35px; height: 38px;">✖</button>
            </td>
        `;
        tbody.appendChild(tr);
    }

    function toggleEqAsPerDop(checked) {
        const detailedBlock = document.getElementById('eq_detailed_block');
        const dopBlock = document.getElementById('eq_as_per_dop_block');
        if (detailedBlock && dopBlock) {
            if (checked) {
                detailedBlock.classList.add('hidden');
                dopBlock.classList.remove('hidden');
            } else {
                detailedBlock.classList.remove('hidden');
                dopBlock.classList.add('hidden');
            }
        }
    }

    function addEqCamera(type = '', desc = '') {
        const tbody = document.getElementById('cs_cameras_table_body');
        if (!tbody) return;
        const rowId = 'eq_cam_row_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        const tr = document.createElement('tr');
        tr.id = rowId;
        tr.innerHTML = `
            <td>
                <select class="table-input eq-camera-type" name="eq_camera_type[]">
                    <option value="">-- Select Camera Device --</option>
                    <option value="Cam A">Cam A</option>
                    <option value="Cam B">Cam B</option>
                    <option value="Cam C">Cam C</option>
                    <option value="Cam D">Cam D</option>
                    <option value="Cam E">Cam E</option>
                    <option value="Cam F">Cam F</option>
                </select>
            </td>
            <td><input type="text" class="table-input eq-camera-desc" name="eq_camera_desc[]" value="${desc}" placeholder="Describe camera equipment..."></td>
            <td style="text-align: center;"><button type="button" class="btn-soft" onclick="document.getElementById('${rowId}').remove()" style="padding: 0.25rem 0.5rem; color: var(--danger); border-color: var(--danger) !important; min-width: 35px; height: 38px;">✖</button></td>
        `;
        tbody.appendChild(tr);
        if (type) tr.querySelector('select').value = type;
    }

    function addEqAudio(type = '', desc = '') {
        const tbody = document.getElementById('cs_audios_table_body');
        if (!tbody) return;
        const rowId = 'eq_aud_row_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        const tr = document.createElement('tr');
        tr.id = rowId;
        tr.innerHTML = `
            <td>
                <select class="table-input eq-audio-type" name="eq_audio_type[]">
                    <option value="">-- Select Audio Device --</option>
                    <option value="Mic 1">Mic 1</option>
                    <option value="Mic 2">Mic 2</option>
                    <option value="Mic 3">Mic 3</option>
                    <option value="Mic 4">Mic 4</option>
                    <option value="Mic 5">Mic 5</option>
                    <option value="Mic 6">Mic 6</option>
                </select>
            </td>
            <td><input type="text" class="table-input eq-audio-desc" name="eq_audio_desc[]" value="${desc}" placeholder="Describe audio equipment..."></td>
            <td style="text-align: center;"><button type="button" class="btn-soft" onclick="document.getElementById('${rowId}').remove()" style="padding: 0.25rem 0.5rem; color: var(--danger); border-color: var(--danger) !important; min-width: 35px; height: 38px;">✖</button></td>
        `;
        tbody.appendChild(tr);
        if (type) tr.querySelector('select').value = type;
    }

    function addCsMovementOrderSection(data = {}) {
        const container = document.getElementById('movement_orders_container');
        if (!container) return;
        const sectionId = 'mo_sec_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        const div = document.createElement('div');
        div.id = sectionId;
        div.className = 'movement-order-section-block';
        div.style.cssText = 'border: 1px solid var(--border); padding: 1.5rem; margin-bottom: 1.5rem; border-radius: var(--radius-sm); position: relative;';
        div.innerHTML = `
            <button type="button" class="btn-soft" onclick="document.getElementById('${sectionId}').remove()" style="position: absolute; top: 0.5rem; right: 0.5rem; padding: 0.25rem 0.5rem; color: var(--danger); border-color: var(--danger) !important;">Remove Section</button>
            <div class="form-grid">
                <div class="form-group">
                    <label>Shoot Day</label>
                    <select class="cs-mo-shoot-day" name="cs_mo_shoot_day[]">
                        <option value="">-- Choose Shoot Day --</option>
                        <option value="0.5">0.5</option>
                        <option value="1">1</option>
                        <option value="1.5">1.5</option>
                        <option value="2">2</option>
                        <option value="2.5">2.5</option>
                        <option value="3">3</option>
                        <option value="3.5">3.5</option>
                        <option value="4">4</option>
                        <option value="4.5">4.5</option>
                        <option value="5">5</option>
                    </select>
                </div>
                <div class="form-group">
                    <label>Shoot Date</label>
                    <select class="cs-mo-shoot-date" name="cs_mo_shoot_date[]">
                        <option value="">-- Select Date --</option>
                    </select>
                </div>
            </div>
            <div class="table-container" style="margin-top: 1rem;">
                <table class="data-table">
                    <thead>
                        <tr>
                            <th style="width: 150px;">Time [24H Format]</th>
                            <th>What's Happening?</th>
                            <th>Location</th>
                            <th>Address</th>
                            <th style="width: 50px;"></th>
                        </tr>
                    </thead>
                    <tbody class="mo-items-tbody">
                        <!-- Rows go here -->
                    </tbody>
                </table>
            </div>
            <button type="button" class="add-mo-row-btn add-btn" style="margin-top: 0.5rem;">+ Add Row</button>
        `;
        container.appendChild(div);

        const selectDay = div.querySelector('.cs-mo-shoot-day');
        if (data.shootDay) selectDay.value = data.shootDay;

        const selectDate = div.querySelector('.cs-mo-shoot-date');
        const dateInputs = document.querySelectorAll('#cs_shoot_dates_container input[name="cs_shoot_dates[]"]');
        const dates = Array.from(dateInputs).map(inp => inp.value).filter(val => val !== '');
        dates.forEach(d => {
            const opt = document.createElement('option');
            opt.value = d;
            opt.textContent = d;
            selectDate.appendChild(opt);
        });
        if (data.shootDate) selectDate.value = data.shootDate;

        const tbody = div.querySelector('.mo-items-tbody');
        const addRowBtn = div.querySelector('.add-mo-row-btn');
        addRowBtn.onclick = () => addCsMovementOrderRow(tbody);

        if (data.items && data.items.length > 0) {
            data.items.forEach(item => addCsMovementOrderRow(tbody, item));
        } else {
            addCsMovementOrderRow(tbody);
            addCsMovementOrderRow(tbody);
        }
    }

    function addCsMovementOrderRow(tbody, data = {}) {
        const rowId = 'mo_row_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        const tr = document.createElement('tr');
        tr.id = rowId;
        tr.innerHTML = `
            <td>
                <select class="mo-time-input table-input">
                    ${getTimeOptionsHtml(data.time)}
                </select>
            </td>
            <td><input type="text" class="mo-what-input table-input" value="${data.what || ''}" placeholder="What's happening?"></td>
            <td><input type="text" class="mo-location-input table-input" value="${data.location || ''}" placeholder="Location"></td>
            <td>
                <div style="display: flex; gap: 0.25rem; align-items: center; width: 100%;">
                    <input type="text" class="mo-address-input table-input" value="${data.address || ''}" placeholder="Address" style="flex: 1; min-width: 0;">
                    <button type="button" class="btn-soft map-select-btn" title="Select Address on Google Maps" style="padding: 0.5rem; min-width: 35px; height: 38px; display: flex; align-items: center; justify-content: center;">📍</button>
                </div>
            </td>
            <td>
                <button type="button" class="btn-soft" onclick="document.getElementById('${rowId}').remove()" style="padding: 0.25rem 0.5rem; color: var(--danger); border-color: var(--danger) !important;">✖</button>
            </td>
        `;
        tbody.appendChild(tr);

        const mapBtn = tr.querySelector('.map-select-btn');
        const addrInput = tr.querySelector('.mo-address-input');
        if (mapBtn && addrInput) {
            mapBtn.onclick = () => {
                if (window.openMapModal) {
                    window.openMapModal(addrInput);
                } else {
                    console.error("Map modal function not ready");
                }
            };
        }
    }

    function addTravelFlightRow(data = {}) {
        const container = document.getElementById('travel_flights_container');
        if (!container) return;
        const rowId = 'flight_row_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        const div = document.createElement('div');
        div.id = rowId;
        div.className = 'flight-row-block';
        div.style.cssText = 'margin-top: 1rem; border-top: 1px dotted var(--border); padding-top: 1rem;';
        div.innerHTML = `
            <div class="form-grid-3-col">
                <div class="form-group">
                    <label>Name</label>
                    <input type="text" class="flight-name-input" value="${data.name || ''}" placeholder="Name">
                </div>
                <div class="form-group">
                    <label>Surname</label>
                    <input type="text" class="flight-surname-input" value="${data.surname || ''}" placeholder="Surname">
                </div>
                <div class="form-group">
                    <label>Flight Number</label>
                    <input type="text" class="flight-number-input" value="${data.flight_number || ''}" placeholder="Flight No">
                </div>
            </div>
            <div class="form-grid-3-col" style="margin-top: 0.75rem;">
                <div class="form-group">
                    <label>Airline</label>
                    <input type="text" class="flight-airline-input" value="${data.airline || ''}" placeholder="Airline">
                </div>
                <div class="form-group">
                    <label>Departure Date</label>
                    <input type="date" class="flight-dep-date-input table-input" value="${data.dep_date || ''}">
                </div>
                <div class="form-group">
                    <label>Departure Time</label>
                    <select class="flight-dep-time-input table-input">
                        ${getTimeOptionsHtml(data.dep_time)}
                    </select>
                </div>
            </div>
            <div class="form-grid-3-col" style="margin-top: 0.75rem;">
                <div class="form-group">
                    <!-- spacing/empty -->
                </div>
                <div class="form-group">
                    <label>Arrival Date</label>
                    <input type="date" class="flight-arr-date-input table-input" value="${data.arr_date || ''}">
                </div>
                <div class="form-group">
                    <label>Arrival Time</label>
                    <div style="display: flex; gap: 0.5rem; align-items: center;">
                        <select class="flight-arr-time-input table-input" style="flex: 1;">
                            ${getTimeOptionsHtml(data.arr_time)}
                        </select>
                        <button type="button" class="btn-soft" onclick="document.getElementById('${rowId}').remove()" style="padding: 0.5rem; color: var(--danger); border-color: var(--danger) !important; min-width: 35px; height: 38px;">✖</button>
                    </div>
                </div>
            </div>
        `;
        container.appendChild(div);
    }

    function addTravelAccomRow(data = {}) {
        const container = document.getElementById('travel_accoms_container');
        if (!container) return;
        const rowId = 'accom_row_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        const div = document.createElement('div');
        div.id = rowId;
        div.className = 'accom-row-block';
        div.style.cssText = 'margin-top: 1rem; border-top: 1px dotted var(--border); padding-top: 1rem;';
        div.innerHTML = `
            <div class="form-grid-3-col">
                <div class="form-group">
                    <label>Name</label>
                    <input type="text" class="accom-name-input" value="${data.name || ''}" placeholder="Name">
                </div>
                <div class="form-group">
                    <label>Surname</label>
                    <input type="text" class="accom-surname-input" value="${data.surname || ''}" placeholder="Surname">
                </div>
                <div class="form-group">
                    <label>Hotel/B&B Name</label>
                    <input type="text" class="accom-hotel-input" value="${data.hotel_name || ''}" placeholder="Hotel/B&B Name">
                </div>
            </div>
            <div class="form-grid-3-col" style="margin-top: 0.75rem;">
                <div class="form-group">
                    <label>Address</label>
                    <div style="display: flex; gap: 0.25rem; align-items: center; width: 100%;">
                        <input type="text" class="accom-address-input table-input" value="${data.address || ''}" placeholder="Address" style="flex: 1; min-width: 0;">
                        <button type="button" class="btn-soft map-select-btn" title="Select Address on Map" style="padding: 0.5rem; min-width: 35px; height: 38px; display: flex; align-items: center; justify-content: center;">📍</button>
                    </div>
                </div>
                <div class="form-group">
                    <label>From Date</label>
                    <input type="date" class="accom-from-date-input" value="${data.from_date || ''}">
                </div>
                <div class="form-group">
                    <label>To Date</label>
                    <div style="display: flex; gap: 0.5rem; align-items: center;">
                        <input type="date" class="accom-to-date-input" value="${data.to_date || ''}" style="flex: 1;">
                        <button type="button" class="btn-soft" onclick="document.getElementById('${rowId}').remove()" style="padding: 0.5rem; color: var(--danger); border-color: var(--danger) !important; min-width: 35px;">✖</button>
                    </div>
                </div>
            </div>
        `;
        container.appendChild(div);

        const mapBtn = div.querySelector('.map-select-btn');
        const addrInput = div.querySelector('.accom-address-input');
        if (mapBtn && addrInput) {
            mapBtn.onclick = () => {
                if (window.openMapModal) {
                    window.openMapModal(addrInput);
                } else {
                    console.error("Map modal function not ready");
                }
            };
        }
    }

    function addTravelTransportBlock(data = {}) {
        const container = document.getElementById('travel_transports_container');
        if (!container) return;
        const rowId = 'trans_row_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);
        const div = document.createElement('div');
        div.id = rowId;
        div.className = 'transport-row-block';
        div.style.cssText = 'margin-top: 1.5rem; border-top: 1px dashed var(--border); padding-top: 1.5rem;';
        div.innerHTML = `
            <div class="form-grid-3-col">
                <div class="form-group">
                    <label>Name</label>
                    <input type="text" class="trans-name-input" value="${data.name || ''}" placeholder="Name">
                </div>
                <div class="form-group">
                    <label>Surname</label>
                    <input type="text" class="trans-surname-input" value="${data.surname || ''}" placeholder="Surname">
                </div>
                <div class="form-group">
                    <label>Responsible Driver</label>
                    <input type="text" class="trans-driver-input" value="${data.driver || ''}" placeholder="Driver Name">
                </div>
            </div>
            <div class="form-grid-4-col" style="margin-top: 0.75rem;">
                <div class="form-group">
                    <label>From Date</label>
                    <input type="date" class="trans-from-date-input" value="${data.from_date || ''}">
                </div>
                <div class="form-group">
                    <label>From Time</label>
                    <select class="trans-from-time-input table-input">
                        ${getTimeOptionsHtml(data.from_time)}
                    </select>
                </div>
                <div class="form-group">
                    <label>From Location</label>
                    <input type="text" class="trans-from-loc-input" value="${data.from_loc || ''}" placeholder="Departure">
                </div>
                <div class="form-group">
                    <label>To Location</label>
                    <input type="text" class="trans-to-loc-input" value="${data.to_loc || ''}" placeholder="Destination">
                </div>
            </div>
            <div class="form-grid-4-col" style="margin-top: 0.75rem;">
                <div class="form-group">
                    <label>To Date</label>
                    <input type="date" class="trans-to-date-input" value="${data.to_date || ''}">
                </div>
                <div class="form-group">
                    <label>To Time</label>
                    <select class="trans-to-time-input table-input">
                        ${getTimeOptionsHtml(data.to_time)}
                    </select>
                </div>
                <div class="form-group">
                    <label>From Location</label>
                    <input type="text" class="trans-return-from-loc-input" value="${data.return_from_loc || ''}" placeholder="Departure">
                </div>
                <div class="form-group">
                    <label>To Location</label>
                    <div style="display: flex; gap: 0.5rem; align-items: center;">
                        <input type="text" class="trans-return-to-loc-input" value="${data.return_to_loc || ''}" placeholder="Destination" style="flex: 1;">
                        <button type="button" class="btn-soft" onclick="document.getElementById('${rowId}').remove()" style="padding: 0.5rem; color: var(--danger); border-color: var(--danger) !important; min-width: 35px; height: 38px;">✖</button>
                    </div>
                </div>
            </div>
        `;
        container.appendChild(div);
    }

    window.formatSA = function(val) {
        if (val.startsWith('0')) return '+27' + val.substring(1);
        return val;
    };

    const REGIONS = {
        "South Africa": ["Eastern Cape", "Free State", "Gauteng", "KwaZulu-Natal", "Limpopo", "Mpumalanga", "Northern Cape", "North West", "Western Cape"],
        "Botswana": ["Central", "Chobe", "Ghanzi", "Kgalagadi", "Kgatleng", "Kweneng", "North-East", "North-West", "South-East", "Southern"],
        "Eswatini": ["Hhohho", "Lubombo", "Manzini", "Shiselweni"],
        "Lesotho": ["Berea", "Butha-Buthe", "Leribe", "Mafeteng", "Maseru", "Mohale's Hoek", "Mokhotlong", "Qacha's Nek", "Quthing", "Thaba-Tseka"],
        "Mozambique": ["Cabo Delgado", "Gaza", "Inhambane", "Manica", "Maputo City", "Maputo Province", "Nampula", "Niassa", "Sofala", "Tete", "Zambezia"],
        "Namibia": ["Erongo", "Hardap", "//Karas", "Kavango East", "Kavango West", "Khomas", "Kunene", "Ohangwena", "Omaheke", "Omusati", "Oshana", "Oshikoto", "Otjozondjupa", "Zambezi"],
        "Zimbabwe": ["Bulawayo", "Harare", "Manicaland", "Mashonaland Central", "Mashonaland East", "Mashonaland West", "Masvingo", "Matabeleland North", "Matabeleland South", "Midlands"],
        "Angola": ["Bengo", "Benguela", "BiÃ©", "Cabinda", "Cuando Cubango", "Cuanza Norte", "Cuanza Sul", "Cunene", "Huambo", "HuÃ­la", "Luanda", "Lunda Norte", "Lunda Sul", "Malanje", "Moxico", "Namibe", "UÃ­ge", "Zaire"],
        "Zambia": ["Central", "Copperbelt", "Eastern", "Luapula", "Lusaka", "Muchinga", "Northern", "North-Western", "Southern", "Western"],
        "Malawi": ["Northern Region", "Central Region", "Southern Region"],
        "Kenya": ["Central", "Coast", "Eastern", "Nairobi", "North Eastern", "Nyanza", "Rift Valley", "Western"],
        "Nigeria": ["Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu", "FCT - Abuja", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara"],
        "United Kingdom": ["England", "Scotland", "Wales", "Northern Ireland"],
        "United States": ["Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming"],
        "Australia": ["New South Wales", "Victoria", "Queensland", "Western Australia", "South Australia", "Tasmania", "Australian Capital Territory", "Northern Territory"]
    };

    const COMMON_COUNTRIES = Object.keys(REGIONS).concat(["Other"]);

    function addLocationRow(country = 'South Africa', province = '') {
        const container = document.getElementById('locationList');
        const div = document.createElement('div');
        div.style.cssText = 'display: flex; gap: 0.5rem; width: 100%; align-items: center;';
        
        const countryContainer = document.createElement('div');
        countryContainer.style.flex = '1';
        countryContainer.style.display = 'flex';
        countryContainer.style.gap = '0.5rem';

        const countrySelect = document.createElement('select');
        countrySelect.style.flex = '1';
        countrySelect.style.padding = '0.75rem';
        countrySelect.style.border = '1px solid var(--border)';
        countrySelect.style.borderRadius = 'var(--radius-sm)';
        countrySelect.style.background = 'var(--bg-input)';
        countrySelect.style.color = 'var(--text)';
        
        const customCountryInput = document.createElement('input');
        customCountryInput.type = 'text';
        customCountryInput.placeholder = 'Specify Country';
        customCountryInput.style.flex = '1';
        customCountryInput.style.display = 'none';
        
        // Ensure name attributes are correct so form submission works
        function setCountryNames() {
            if (countrySelect.value === 'Other') {
                countrySelect.removeAttribute('name');
                customCountryInput.name = 'loc_country[]';
            } else {
                countrySelect.name = 'loc_country[]';
                customCountryInput.removeAttribute('name');
            }
        }

        let initialCountryIsCustom = country && !COMMON_COUNTRIES.includes(country);

        COMMON_COUNTRIES.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c;
            opt.textContent = c;
            if (country === c || (initialCountryIsCustom && c === 'Other')) {
                opt.selected = true;
            }
            countrySelect.appendChild(opt);
        });

        if (initialCountryIsCustom) {
            customCountryInput.value = country;
            customCountryInput.style.display = 'block';
        }

        countryContainer.appendChild(countrySelect);
        countryContainer.appendChild(customCountryInput);
        setCountryNames();

        const provinceContainer = document.createElement('div');
        provinceContainer.style.flex = '1';
        provinceContainer.style.display = 'flex';

        function updateProvinceInput(currentProv) {
            provinceContainer.innerHTML = '';
            
            let currentCountry = countrySelect.value;
            if (currentCountry === 'Other') {
                currentCountry = customCountryInput.value;
            }
            
            // Check if we have predefined regions for the exact selected/typed country
            const matchKey = Object.keys(REGIONS).find(k => k.toLowerCase() === currentCountry.trim().toLowerCase());
            
            if (matchKey) {
                const select = document.createElement('select');
                select.name = 'loc_province[]';
                select.style.flex = '1';
                select.style.padding = '0.75rem';
                select.style.border = '1px solid var(--border)';
                select.style.borderRadius = 'var(--radius-sm)';
                select.style.background = 'var(--bg-input)';
                select.style.color = 'var(--text)';
                
                const defaultOption = document.createElement('option');
                defaultOption.value = '';
                defaultOption.textContent = 'Select Province / State';
                defaultOption.disabled = true;
                defaultOption.selected = !currentProv;
                select.appendChild(defaultOption);

                const regionList = REGIONS[matchKey];
                regionList.forEach(p => {
                    const opt = document.createElement('option');
                    opt.value = p;
                    opt.textContent = p;
                    if (currentProv === p) opt.selected = true;
                    select.appendChild(opt);
                });
                
                if (currentProv && !regionList.includes(currentProv)) {
                    const opt = document.createElement('option');
                    opt.value = currentProv;
                    opt.textContent = currentProv;
                    opt.selected = true;
                    select.appendChild(opt);
                }

                provinceContainer.appendChild(select);
            } else {
                const input = document.createElement('input');
                input.type = 'text';
                input.name = 'loc_province[]';
                input.value = currentProv;
                input.placeholder = 'Province / State (e.g. Gauteng)';
                input.style.flex = '1';
                input.style.width = '100%';
                provinceContainer.appendChild(input);
            }
        }

        countrySelect.addEventListener('change', () => {
            if (countrySelect.value === 'Other') {
                customCountryInput.style.display = 'block';
            } else {
                customCountryInput.style.display = 'none';
            }
            setCountryNames();
            updateProvinceInput('');
        });
        
        customCountryInput.addEventListener('input', () => {
            updateProvinceInput('');
        });

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'remove-btn';
        removeBtn.style.cssText = 'margin-top: 0; padding: 0.2rem 0.5rem; min-width: 30px;';
        removeBtn.innerHTML = '&times;';
        removeBtn.onclick = () => div.remove();

        div.appendChild(countryContainer);
        div.appendChild(provinceContainer);
        div.appendChild(removeBtn);

        updateProvinceInput(province);
        container.appendChild(div);
    }

    function addResearcherRow(name = '', surname = '') {
        const container = document.getElementById('researcherList');
        const div = document.createElement('div');
        div.style.cssText = 'display: flex; gap: 0.5rem; width: 100%;';
        div.innerHTML = `
            <input type="text" name="res_name[]" value="${name}" placeholder="Name" style="flex: 1;">
            <input type="text" name="res_surname[]" value="${surname}" placeholder="Surname" style="flex: 1;">
            <button type="button" class="remove-btn" style="margin-top: 0; padding: 0.2rem 0.5rem; min-width: 30px;">&times;</button>
        `;
        div.querySelector('.remove-btn').onclick = () => div.remove();
        container.appendChild(div);
    }

    function addCameraRow(name = '', surname = '') {
        const container = document.getElementById('cameraList');
        const div = document.createElement('div');
        div.style.cssText = 'display: flex; gap: 0.5rem; width: 100%;';
        div.innerHTML = `
            <input type="text" name="cam_name[]" value="${name}" placeholder="Name" style="flex: 1;">
            <input type="text" name="cam_surname[]" value="${surname}" placeholder="Surname" style="flex: 1;">
            <button type="button" class="remove-btn" style="margin-top: 0; padding: 0.2rem 0.5rem; min-width: 30px;">&times;</button>
        `;
        div.querySelector('.remove-btn').onclick = () => div.remove();
        container.appendChild(div);
    }

    function addCameraAssistantRow(name = '', surname = '') {
        const container = document.getElementById('cameraAssistantList');
        if (!container) return;
        const div = document.createElement('div');
        div.style.cssText = 'display: flex; gap: 0.5rem; width: 100%;';
        div.innerHTML = `
            <input type="text" name="cam_ass_name[]" value="${name}" placeholder="Name" style="flex: 1;">
            <input type="text" name="cam_ass_surname[]" value="${surname}" placeholder="Surname" style="flex: 1;">
            <button type="button" class="remove-btn" style="margin-top: 0; padding: 0.2rem 0.5rem; min-width: 30px;">&times;</button>
        `;
        div.querySelector('.remove-btn').onclick = () => div.remove();
        container.appendChild(div);
    }

    function addPresenterRow(name = '') {
        const container = document.getElementById('presenterList');
        if (!container) return;
        const div = document.createElement('div');
        div.style.cssText = 'display: flex; flex-direction: column; gap: 0.5rem; width: 100%; border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 0.5rem;';
        
        const standardPresenters = ['Catherine Rice', 'Claire Mawisa', 'Erin Bates', 'Govan Whittles', 'Lourensa Eckard', 'Macfarlane Moleli', 'Masa Kekana', 'Nickolaus Bauer'];
        const isStandard = standardPresenters.includes(name);
        const isOther = name && !isStandard;
        
        div.innerHTML = `
            <div style="display: flex; gap: 0.5rem; align-items: center; width: 100%;">
                <select class="presenter-select" style="flex: 1;">
                    <option value="">-- Select --</option>
                    ${standardPresenters.map(p => `<option value="${p}" ${name === p ? 'selected' : ''}>${p}</option>`).join('')}
                    <option value="Other" ${isOther ? 'selected' : ''}>Other</option>
                </select>
                <button type="button" class="remove-btn" style="margin-top: 0; padding: 0.2rem 0.5rem; min-width: 30px;">&times;</button>
            </div>
            <div class="other-presenter-wrapper ${isOther ? '' : 'hidden'}" style="margin-top: 0.25rem;">
                <input type="text" class="presenter-other-input" value="${isOther ? name : ''}" placeholder="Specify presenter name..." style="width: 100%;">
            </div>
        `;
        
        const select = div.querySelector('.presenter-select');
        const otherWrapper = div.querySelector('.other-presenter-wrapper');
        select.onchange = () => {
            if (select.value === 'Other') {
                otherWrapper.classList.remove('hidden');
            } else {
                otherWrapper.classList.add('hidden');
            }
        };
        
        div.querySelector('.remove-btn').onclick = () => div.remove();
        container.appendChild(div);
    }

    function addDopRow(name = '', surname = '') {
        const container = document.getElementById('dopList');
        if (!container) return;
        const div = document.createElement('div');
        div.style.cssText = 'display: flex; gap: 0.5rem; width: 100%;';
        div.innerHTML = `
            <input type="text" name="dop_name[]" value="${name}" placeholder="Name" style="flex: 1;">
            <input type="text" name="dop_surname[]" value="${surname}" placeholder="Surname" style="flex: 1;">
            <button type="button" class="remove-btn" style="margin-top: 0; padding: 0.2rem 0.5rem; min-width: 30px;">&times;</button>
        `;
        div.querySelector('.remove-btn').onclick = () => div.remove();
        container.appendChild(div);
    }

    function addSoundRow(name = '', surname = '') {
        const container = document.getElementById('soundList');
        if (!container) return;
        const div = document.createElement('div');
        div.style.cssText = 'display: flex; gap: 0.5rem; width: 100%;';
        div.innerHTML = `
            <input type="text" name="sound_name[]" value="${name}" placeholder="Name" style="flex: 1;">
            <input type="text" name="sound_surname[]" value="${surname}" placeholder="Surname" style="flex: 1;">
            <button type="button" class="remove-btn" style="margin-top: 0; padding: 0.2rem 0.5rem; min-width: 30px;">&times;</button>
        `;
        div.querySelector('.remove-btn').onclick = () => div.remove();
        container.appendChild(div);
    }

    function addCrewRow(name = '', surname = '', role = '') {
        const container = document.getElementById('crewList');
        const div = document.createElement('div');
        div.style.cssText = 'display: flex; gap: 0.5rem; width: 100%;';
        div.innerHTML = `
            <input type="text" name="crew_name[]" value="${name}" placeholder="Name" style="flex: 1;">
            <input type="text" name="crew_surname[]" value="${surname}" placeholder="Surname" style="flex: 1;">
            <input type="text" name="crew_role[]" value="${role}" placeholder="Role" style="flex: 1;">
            <button type="button" class="remove-btn" style="margin-top: 0; padding: 0.2rem 0.5rem; min-width: 30px;">&times;</button>
        `;
        div.querySelector('.remove-btn').onclick = () => div.remove();
        container.appendChild(div);
    }

    document.getElementById('addBudgetBtn').onclick = addBudgetRow;
    document.getElementById('addCaseStudyBtn').onclick = addCaseStudyRow;
    document.getElementById('addExpertBtn').onclick = addExpertRow;
    document.getElementById('addLocationBtn').onclick = () => addLocationRow();
    document.getElementById('addResearcherBtn').onclick = () => addResearcherRow();
    document.getElementById('addCameraBtn').onclick = () => addCameraRow();
    const addCameraAssistantBtn = document.getElementById('addCameraAssistantBtn');
    if (addCameraAssistantBtn) addCameraAssistantBtn.onclick = () => addCameraAssistantRow();
    const addPresenterBtn = document.getElementById('addPresenterBtn');
    if (addPresenterBtn) addPresenterBtn.onclick = () => addPresenterRow();
    const addDopBtn = document.getElementById('addDopBtn');
    if (addDopBtn) addDopBtn.onclick = () => addDopRow();
    const addSoundBtn = document.getElementById('addSoundBtn');
    if (addSoundBtn) addSoundBtn.onclick = () => addSoundRow();
    document.getElementById('addCrewBtn').onclick = () => addCrewRow();
    
    const addCsDateBtn = document.getElementById('addCsDateBtn');
    if (addCsDateBtn) addCsDateBtn.onclick = () => addCsShootDate();

    const addCsOtherCrewBtn = document.getElementById('addCsOtherCrewBtn');
    if (addCsOtherCrewBtn) addCsOtherCrewBtn.onclick = () => addCsOtherCrewRow();

    const addEqCameraBtn = document.getElementById('addEqCameraBtn');
    if (addEqCameraBtn) addEqCameraBtn.onclick = () => addEqCamera();

    const addEqAudioBtn = document.getElementById('addEqAudioBtn');
    if (addEqAudioBtn) addEqAudioBtn.onclick = () => addEqAudio();

    const asPerDopCheckbox = document.getElementById('eq_as_per_dop');
    if (asPerDopCheckbox) {
        asPerDopCheckbox.addEventListener('change', (e) => {
            toggleEqAsPerDop(e.target.checked);
        });
    }

    const addMovementOrderSectionBtn = document.getElementById('addMovementOrderSectionBtn');
    if (addMovementOrderSectionBtn) addMovementOrderSectionBtn.onclick = () => addCsMovementOrderSection();

    const addTravelFlightBtn = document.getElementById('addTravelFlightBtn');
    if (addTravelFlightBtn) addTravelFlightBtn.onclick = () => addTravelFlightRow();

    const addTravelAccomBtn = document.getElementById('addTravelAccomBtn');
    if (addTravelAccomBtn) addTravelAccomBtn.onclick = () => addTravelAccomRow();

    const addTravelTransportBtn = document.getElementById('addTravelTransportBtn');
    if (addTravelTransportBtn) addTravelTransportBtn.onclick = () => addTravelTransportBlock();

    // Phone Formatting Listeners
    ['cs_security_phone'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.oninput = (e) => { e.target.value = formatSA(e.target.value); };
    });


    function populateCallSheetData(sub = null) {
        const cs = (sub && sub.details && sub.details.callSheet) || {};
        const setVal = (id, val) => { if(document.getElementById(id)) document.getElementById(id).value = val || ''; };

        // Pop Shoot Dates
        const datesContainer = document.getElementById('cs_shoot_dates_container');
        if (datesContainer) {
            datesContainer.innerHTML = '';
            const shootDates = cs.shoot_dates || [];
            if (shootDates.length > 0) {
                shootDates.forEach(d => addCsShootDate(d));
            } else {
                addCsShootDate();
                addCsShootDate();
                addCsShootDate();
            }
        }

        // Reset and Pop Crew List (presenter, producer, dop, camera assistant, others)
        const crewList = cs.crew || [];
        const consumedIndices = new Set();
        const staticRows = document.querySelectorAll('#csCrewTableBody tr');
        staticRows.forEach(row => {
            const roleVal = (row.querySelector('input[name="cs_crew_role[]"]')?.value || '').toLowerCase();
            const nameInp = row.querySelector('input[name="cs_crew_name[]"]');
            const surnameInp = row.querySelector('input[name="cs_crew_surname[]"]');
            const phoneInp = row.querySelector('input[name="cs_crew_phone[]"]');
            if (nameInp) nameInp.value = '';
            if (surnameInp) surnameInp.value = '';
            if (phoneInp) phoneInp.value = '';

            const matchIdx = crewList.findIndex((m, idx) => !consumedIndices.has(idx) && (m.role || '').toLowerCase() === roleVal);
            if (matchIdx !== -1) {
                consumedIndices.add(matchIdx);
                const match = crewList[matchIdx];
                if (nameInp) nameInp.value = match.name || '';
                if (surnameInp) surnameInp.value = match.surname || '';
                if (phoneInp) phoneInp.value = match.phone || '';
            }
        });

        // Remove dynamic rows before adding new ones
        const oldCrewRows = Array.from(document.querySelectorAll('#csCrewTableBody tr')).slice(4);
        oldCrewRows.forEach(row => row.remove());

        crewList.forEach((m, idx) => {
            if (!consumedIndices.has(idx)) {
                addCsOtherCrewRow(m.role, m.name, m.surname || '', m.phone);
            }
        });

        // Security
        const sec = cs.security || {};
        setVal('cs_security_name', sec.name);
        setVal('cs_security_surname', sec.surname);
        setVal('cs_security_company', sec.company);
        setVal('cs_security_phone', sec.phone);

        // Risk Assessment
        setVal('cs_risk_assessment', cs.risk_assessment);

        // Movement Orders
        const moContainer = document.getElementById('movement_orders_container');
        if (moContainer) {
            moContainer.innerHTML = '';
            const sections = cs.movement_orders || [];
            if (sections.length > 0) {
                sections.forEach(s => addCsMovementOrderSection(s));
            } else {
                addCsMovementOrderSection();
                addCsMovementOrderSection();
                addCsMovementOrderSection();
            }
        }

        // Equipment
        const eq = cs.equipment || {};
        const asPerDop = eq.as_per_dop || false;
        const asPerDopCheckbox = document.getElementById('eq_as_per_dop');
        if (asPerDopCheckbox) {
            asPerDopCheckbox.checked = asPerDop;
            toggleEqAsPerDop(asPerDop);
        }
        const camerasContainer = document.getElementById('cs_cameras_table_body');
        if (camerasContainer) {
            camerasContainer.innerHTML = '';
            const cameras = eq.cameras || [];
            if (cameras.length > 0) {
                cameras.forEach(c => addEqCamera(c.type, c.desc));
            } else {
                if (eq.camera_type || eq.camera_desc) {
                    addEqCamera(eq.camera_type, eq.camera_desc);
                    addEqCamera();
                } else {
                    addEqCamera();
                    addEqCamera();
                }
            }
        }

        const audiosContainer = document.getElementById('cs_audios_table_body');
        if (audiosContainer) {
            audiosContainer.innerHTML = '';
            const audios = eq.audios || [];
            if (audios.length > 0) {
                audios.forEach(a => addEqAudio(a.type, a.desc));
            } else {
                if (eq.audio_type || eq.audio_desc) {
                    addEqAudio(eq.audio_type, eq.audio_desc);
                    addEqAudio();
                } else {
                    addEqAudio();
                    addEqAudio();
                }
            }
        }
        setVal('eq_lenses_desc', eq.lenses_desc);
        setVal('eq_lighting_desc', eq.lighting_desc);
        setVal('eq_rigs_desc', eq.rigs_desc);
        setVal('eq_other_desc', eq.other_desc);

        // Travel
        const travel = cs.travel || {};

        // Flights
        const flightsContainer = document.getElementById('travel_flights_container');
        if (flightsContainer) {
            flightsContainer.innerHTML = '';
            const flights = travel.flights || [];
            if (flights.length > 0) {
                flights.forEach(f => addTravelFlightRow(f));
            } else {
                addTravelFlightRow();
            }
        }
        setVal('travel_flight_file_path', travel.flight_file_path);
        setVal('travel_flight_filename', travel.flight_filename);
        if (document.getElementById('travel_flight_file_name_display')) {
            document.getElementById('travel_flight_file_name_display').textContent = travel.flight_filename ? `✓ ${travel.flight_filename}` : '';
        }

        // Accommodation
        const accomsContainer = document.getElementById('travel_accoms_container');
        if (accomsContainer) {
            accomsContainer.innerHTML = '';
            const accoms = travel.accoms || [];
            if (accoms.length > 0) {
                accoms.forEach(a => addTravelAccomRow(a));
            } else {
                addTravelAccomRow();
            }
        }
        setVal('travel_accom_file_path', travel.accom_file_path);
        setVal('travel_accom_filename', travel.accom_filename);
        if (document.getElementById('travel_accom_file_name_display')) {
            document.getElementById('travel_accom_file_name_display').textContent = travel.accom_filename ? `✓ ${travel.accom_filename}` : '';
        }

        // Transports
        const transportsContainer = document.getElementById('travel_transports_container');
        if (transportsContainer) {
            transportsContainer.innerHTML = '';
            const transports = travel.transports || [];
            if (transports.length > 0) {
                transports.forEach(t => addTravelTransportBlock(t));
            } else {
                addTravelTransportBlock();
            }
        }
        setVal('travel_trans_file_path', travel.trans_file_path);
        setVal('travel_trans_filename', travel.trans_filename);
        if (document.getElementById('travel_trans_file_name_display')) {
            document.getElementById('travel_trans_file_name_display').textContent = travel.trans_filename ? `✓ ${travel.trans_filename}` : '';
        }
    }


    // Initial rows
    if (!isEditMode) {
        addCaseStudyRow();
        addExpertRow();
        addLocationRow(); // Default one location
        addResearcherRow();
        addCameraRow();
        
        // Default Call Sheet fields
        addCsShootDate();
        addCsShootDate();
        addCsShootDate();
        addCsMovementOrderSection();
        addCsMovementOrderSection();
        addCsMovementOrderSection();
        
        addEqCamera();
        addEqCamera();
        addEqAudio();
        addEqAudio();
        
        addTravelFlightRow();
        addTravelAccomRow();
        addTravelTransportBlock();
        
        form.classList.remove('hidden');
    }

    // --- ROLE BASED UI & AUTH ---
    checkAuth(false).then(user => {
        loggedInUser = user;
        if (user) {
            const canSeeFS = isSuperAdmin(user) || isAdmin(user) || isEditorialProduction(user);
            const fsToggle = document.getElementById('foreignSpecialToggleWrapper');
            if (canSeeFS && fsToggle) fsToggle.classList.remove('hidden');
            
            const toggleHtmlBtn = document.getElementById('toggleHtmlBtn');
            if ((isAdmin(user) || isSuperAdmin(user)) && toggleHtmlBtn) {
                toggleHtmlBtn.classList.remove('hidden');
            }
        }
        if (isEditMode) loadProposalData();
    });

    // --- DATA LOADING (EDIT MODE) ---
    async function loadProposalData() {
        if (!isEditMode) return;
        try {
            const heading = (isPreviewView || isAdminView) ? "Loading Proposal..." : "Loading Draft...";
            document.getElementById('loadingHeading').textContent = heading;
            document.getElementById('loadingSubtext').textContent = "Retrieving your saved data...";
            loadingOverlay.classList.add('active');

            // Safety timeout: remove overlay after 10s no matter what
            setTimeout(() => {
                if (loadingOverlay.classList.contains('active')) {
                    console.warn("[DEBUG] Loading safety timeout triggered.");
                    loadingOverlay.classList.remove('active');
                }
            }, 10000);

            const response = await fetchWithAuth(`/api/get-submission/${proposalId}?_cb=${Date.now()}`);
            const result = await response.json();
            console.log("[DEBUG] loadProposalData result:", result);
            if (result.success) {
                const sub = result.submission;
                window.currentProposal = sub;
                const linkedAssets = result.linkedAssets || [];
                console.log("[DEBUG] Submission loaded:", sub);
                console.log("[DEBUG] Linked assets:", linkedAssets);

                // Render Assets
                renderProjectAssets(linkedAssets, sub);
                
                const isCallSheetMode = window.location.hash === '#CallSheet';
                const isCallSheetEditMode = window.location.hash === '#CallSheetEdit';
                const csData = sub.details && sub.details.callSheet;
                const hasCallSheetData = checkHasCallSheetData(csData);

                if (isCallSheetMode || isCallSheetEditMode) {
                    if (!isCallSheetEditMode && hasCallSheetData) {
                        console.log("[DEBUG] Entering Read-Only Call Sheet mode");
                        showCallSheetPreview(sub, linkedAssets);
                        return;
                    }
                } else if (isReadOnly) {
                    console.log("[DEBUG] Entering Read-Only (Preview) mode");
                    showProposalPreview(sub, linkedAssets);
                    return;
                }
                // Show form for editing
                form.classList.remove('hidden');

                // Hide Save Draft button if already submitted (status is not draft)
                const saveDraftBtn = document.getElementById('saveDraftBtn');
                if (saveDraftBtn) {
                    if (sub.status && sub.status !== 'draft') {
                        saveDraftBtn.classList.add('hidden');
                        saveDraftBtn.style.display = 'none';
                    } else {
                        saveDraftBtn.classList.remove('hidden');
                        saveDraftBtn.style.display = '';
                    }
                }

                // Setup Story Deliverables Bar
                const isCommissioned = (sub.status || '').toLowerCase() === 'accepted' || (sub.status || '').toLowerCase() === 'paid';
                setupDeliverablesBar(sub, linkedAssets, isReadOnly);

                // Update Header to Story Title (with Commission # if available)
                if (sub.story_title) {
                    const headerH1 = document.querySelector('.form-header h1');
                    if (headerH1) {
                        const commNumText = sub.commissionNumber ? ` - #${sub.commissionNumber}` : '';
                        headerH1.textContent = sub.story_title + commNumText;
                    }
                }
                
                // Form Fields
                form.story_title.value = sub.story_title;
                form.one_liner.value = sub.one_liner;
                if (summaryEditor) {
                    summaryEditor.innerHTML = sub.summary || '';
                    summaryTextarea.value = sub.summary || '';
                    if (summaryHtmlEditor) summaryHtmlEditor.value = sub.summary || '';
                } else {
                    form.summary.value = sub.summary;
                }

                // Locations
                const locContainer = document.getElementById('locationList');
                if (locContainer) {
                    locContainer.innerHTML = '';
                    const locs = sub.locations || (sub.country ? [{ country: sub.country, province: sub.province }] : []);
                    if (locs.length > 0) {
                        locs.forEach(l => addLocationRow(l.country || '', l.province || ''));
                    } else {
                        addLocationRow();
                    }
                }
                
                // Radios
                const setToggle = (id, val) => {
                    const el = document.getElementById(id);
                    if (el) el.checked = (val === 'yes');
                };
                setToggle('extra_budget_toggle', sub.extra_budget);
                if (sub.extra_budget === 'yes') budgetContainer.classList.remove('hidden');
                setToggle('third_party', sub.third_party);
                setToggle('hidden_camera', sub.hidden_camera);
                setToggle('legal_req', sub.legal_req);
                
                const fsToggle = document.getElementById('isForeignSpecial');
                if (fsToggle && sub.isForeignSpecial) {
                    fsToggle.checked = true;
                    fsToggle.dispatchEvent(new Event('change'));
                }

                // Counters
                oneLiner.dispatchEvent(new Event('input'));
                if (summaryTextarea) summaryTextarea.dispatchEvent(new Event('input'));

                // Tables
                const populateTable = (tableId, data, addFn, mapFn) => {
                    const tbody = document.getElementById(tableId);
                    if (!tbody) return;
                    tbody.innerHTML = '';
                    if (!data) return;
                    if (Array.isArray(data)) {
                        data.forEach(item => {
                            if (item) {
                                const row = addFn();
                                if (typeof item === 'string') {
                                    mapFn(row, { name: item, item: item, surname: '', role: '', reason: '' });
                                } else {
                                    mapFn(row, item);
                                }
                            }
                        });
                    } else if (typeof data === 'string' && data.trim()) {
                        const lines = data.split('\n').map(s => s.trim()).filter(Boolean);
                        const items = lines.length > 0 ? lines : [data.trim()];
                        items.forEach(text => {
                            const row = addFn();
                            mapFn(row, { name: text, item: text, surname: '', role: '', reason: '' });
                        });
                    }
                };

                populateTable('budgetTableBody', sub.budgetItems, addBudgetRow, (row, item) => {
                    const iEl = row.querySelector('[name="b_item[]"]');
                    const rEl = row.querySelector('[name="b_reason[]"]');
                    if (iEl) iEl.value = item.item || '';
                    if (rEl) rEl.value = item.reason || '';
                });

                populateTable('caseStudiesTableBody', sub.caseStudies, addCaseStudyRow, (row, item) => {
                    const nEl = row.querySelector('[name="cs_name[]"]');
                    const sEl = row.querySelector('[name="cs_surname[]"]');
                    const rEl = row.querySelector('[name="cs_role[]"]');
                    const pEl = row.querySelector('[name="cs_phone[]"]');
                    const eEl = row.querySelector('[name="cs_email[]"]');
                    const cEl = row.querySelector('[name="cs_confidential[]"]');
                    if (nEl) nEl.value = item.name || '';
                    if (sEl) sEl.value = item.surname || '';
                    if (rEl) rEl.value = item.role || '';
                    if (pEl) pEl.value = item.phone || '';
                    if (eEl) eEl.value = item.email || '';
                    if (cEl) cEl.checked = !!item.confidential;
                });

                populateTable('expertsTableBody', sub.experts, addExpertRow, (row, item) => {
                    const nEl = row.querySelector('[name="ex_name[]"]');
                    const sEl = row.querySelector('[name="ex_surname[]"]');
                    const rEl = row.querySelector('[name="ex_role[]"]');
                    const pEl = row.querySelector('[name="ex_phone[]"]');
                    const eEl = row.querySelector('[name="ex_email[]"]');
                    if (nEl) nEl.value = item.name || '';
                    if (sEl) sEl.value = item.surname || '';
                    if (rEl) rEl.value = item.role || '';
                    if (pEl) pEl.value = item.phone || '';
                    if (eEl) eEl.value = item.email || '';
                });

                // Phase 2 visibility
                if (isCommissioned) {
                    document.getElementById('phase2Container').classList.remove('hidden');
                    // Commission number is now part of the title - hide the separate badge
                    if (commNumBadgeTop) commNumBadgeTop.classList.add('hidden');
                    document.getElementById('displayCommNum').textContent = sub.commissionNumber;
                    form.submitBtn.textContent = 'Update Details';
                }

                // Sensitivity Section
                const sensSection = document.getElementById('sensitivitySection');
                const isUserAdminOrEditorial = loggedInUser && (isAdmin(loggedInUser) || isSuperAdmin(loggedInUser) || isEditorialProduction(loggedInUser));
                
                if (isCommissioned && !isUserAdminOrEditorial) {
                    if (sensSection) sensSection.classList.add('hidden');
                } else {
                    if (sensSection) sensSection.classList.remove('hidden');
                    const sensToggle = document.getElementById('isSensitive');
                    if (sensToggle) {
                        sensToggle.checked = sub.isSensitive === true;
                        const reviewerWrapper = document.getElementById('reviewerSelectionWrapper');
                        if (sub.isSensitive) {
                            if (reviewerWrapper) reviewerWrapper.classList.remove('hidden');
                            loadReviewers().then(() => {
                                if (sub.permittedUids && Array.isArray(sub.permittedUids)) {
                                    document.querySelectorAll('input[name="permittedReviewers"]').forEach(cb => {
                                        cb.checked = sub.permittedUids.includes(cb.value);
                                    });
                                }
                            });
                        } else {
                            if (reviewerWrapper) reviewerWrapper.classList.add('hidden');
                        }
                    }
                }
                    
                    if (sub.details) {
                        // Populate Presenter(s)
                        const presenterList = document.getElementById('presenterList');
                        if (presenterList) {
                            presenterList.innerHTML = '';
                            const pVal = sub.details.presenter;
                            let pArr = [];
                            if (Array.isArray(pVal)) {
                                pArr = pVal;
                            } else if (typeof pVal === 'string' && pVal.trim() !== '') {
                                pArr = [pVal];
                            } else if (pVal && pVal.name) {
                                pArr = [`${pVal.name} ${pVal.surname || ''}`.trim()];
                            }
                            
                            if (pArr.length === 0) {
                                addPresenterRow();
                            } else {
                                pArr.forEach(p => addPresenterRow(p));
                            }
                        }
                        
                        // Populate Researchers
                        const resList = document.getElementById('researcherList');
                        resList.innerHTML = '';
                        const researchers = Array.isArray(sub.details.researcher) ? sub.details.researcher : [sub.details.researcher || ''];
                        if (researchers.length === 0 || (researchers.length === 1 && !researchers[0])) {
                             addResearcherRow();
                        } else {
                             researchers.forEach(r => {
                                 if (typeof r === 'object' && r !== null) {
                                     addResearcherRow(r.name || '', r.surname || '');
                                 } else {
                                     addResearcherRow(r, ''); // Backward compatibility
                                 }
                             });
                        }

                        // Populate Cameras
                        const camList = document.getElementById('cameraList');
                        camList.innerHTML = '';
                        const cameras = Array.isArray(sub.details.camera) ? sub.details.camera : [sub.details.camera || ''];
                        if (cameras.length === 0 || (cameras.length === 1 && !cameras[0])) {
                            addCameraRow();
                        } else {
                            cameras.forEach(c => {
                                if (typeof c === 'object' && c !== null) {
                                    addCameraRow(c.name || '', c.surname || '');
                                } else {
                                    addCameraRow(c, ''); // Backward compatibility
                                }
                            });
                        }

                        // Single Person Fields (DOP, Sound, etc.)
                        const setSplitField = (fieldId, value) => {
                            const nameInput = document.getElementById(`${fieldId}_name`);
                            const surnameInput = document.getElementById(`${fieldId}_surname`);
                            if (!nameInput || !surnameInput) return;
                            
                            if (typeof value === 'object' && value !== null) {
                                nameInput.value = value.name || '';
                                surnameInput.value = value.surname || '';
                            } else {
                                nameInput.value = value || '';
                                surnameInput.value = ''; // Backward compatibility
                            }
                        };

                        // Populate Camera Assistant(s)
                        const camAssList = document.getElementById('cameraAssistantList');
                        if (camAssList) {
                            camAssList.innerHTML = '';
                            const camAssVal = sub.details.camera_assistant;
                            let camAssArr = [];
                            if (Array.isArray(camAssVal)) {
                                camAssArr = camAssVal;
                            } else if (camAssVal && (camAssVal.name || camAssVal.surname)) {
                                camAssArr = [camAssVal];
                            } else if (typeof camAssVal === 'string' && camAssVal.trim() !== '') {
                                camAssArr = [{ name: camAssVal.trim(), surname: '' }];
                            }
                            
                            if (camAssArr.length === 0) {
                                addCameraAssistantRow();
                            } else {
                                camAssArr.forEach(ca => addCameraAssistantRow(ca.name || '', ca.surname || ''));
                            }
                        }
                        // Populate DOP(s)
                        const dopList = document.getElementById('dopList');
                        if (dopList) {
                            dopList.innerHTML = '';
                            const dopVal = sub.details.dop;
                            let dopArr = [];
                            if (Array.isArray(dopVal)) {
                                dopArr = dopVal;
                            } else if (dopVal && (dopVal.name || dopVal.surname)) {
                                dopArr = [dopVal];
                            } else if (typeof dopVal === 'string' && dopVal.trim() !== '') {
                                dopArr = [{ name: dopVal.trim(), surname: '' }];
                            }
                            
                            if (dopArr.length === 0) {
                                addDopRow();
                            } else {
                                dopArr.forEach(d => addDopRow(d.name || '', d.surname || ''));
                            }
                        }

                        // Populate Sound
                        const soundList = document.getElementById('soundList');
                        if (soundList) {
                            soundList.innerHTML = '';
                            const soundVal = sub.details.sound;
                            let soundArr = [];
                            if (Array.isArray(soundVal)) {
                                soundArr = soundVal;
                            } else if (soundVal && (soundVal.name || soundVal.surname)) {
                                soundArr = [soundVal];
                            } else if (typeof soundVal === 'string' && soundVal.trim() !== '') {
                                soundArr = [{ name: soundVal.trim(), surname: '' }];
                            }
                            
                            if (soundArr.length === 0) {
                                addSoundRow();
                            } else {
                                soundArr.forEach(s => addSoundRow(s.name || '', s.surname || ''));
                            }
                        }
                        setSplitField('offline_editor', sub.details.offline_editor);
                        setSplitField('online_editor', sub.details.online_editor);
                        setSplitField('audio_final_mix', sub.details.audio_final_mix);

                        // Populate Additional Crew
                        const crewList = document.getElementById('crewList');
                        if (crewList) {
                            crewList.innerHTML = '';
                            const crew = Array.isArray(sub.details.additionalCrew) ? sub.details.additionalCrew : [];
                            if (crew.length === 0) {
                                addCrewRow();
                            } else {
                                crew.forEach(c => addCrewRow(c.name || '', c.surname || '', c.role || ''));
                            }
                        }
                    }

                    // --- CALL SHEET POPULATION ---
                    populateCallSheetData(sub);

                    // Always ensure at least one row exists if empty after loading
                    if (document.getElementById('presenterList') && document.getElementById('presenterList').children.length === 0) addPresenterRow();
                    if (document.getElementById('researcherList').children.length === 0) addResearcherRow();
                    if (document.getElementById('cameraList').children.length === 0) addCameraRow();
                    if (document.getElementById('cameraAssistantList') && document.getElementById('cameraAssistantList').children.length === 0) addCameraAssistantRow();
                    if (document.getElementById('dopList') && document.getElementById('dopList').children.length === 0) addDopRow();
                    if (document.getElementById('soundList') && document.getElementById('soundList').children.length === 0) addSoundRow();
                    if (document.getElementById('crewList').children.length === 0) addCrewRow();
            } else {
                // If the API call itself was not successful
                throw new Error(result.error || "Failed to load proposal data.");
            }
        } catch (err) {
            console.error("Load failed:", err);
            const content = document.getElementById('proposalSummary');
            if (content) {
                content.innerHTML = `<div style="padding: 3rem; text-align: center; color: var(--danger); background: rgba(220, 53, 69, 0.05); border: 1px solid var(--danger); border-radius: 8px; margin: 2rem 0;">
                    <h3 style="margin-bottom: 1rem;">âš ï¸ Failed to load proposal</h3>
                    <p>${err.message || 'An unexpected error occurred.'}</p>
                    <div style="margin-top: 1.5rem;">
                        <a href="index.html" class="btn-soft" style="text-decoration: none;">Return to Dashboard</a>
                    </div>
                </div>`;
                content.classList.remove('hidden');
            }
            document.getElementById('proposalForm').classList.add('hidden');
        } finally {
            loadingOverlay.classList.remove('active');
        }
    }

    // if (isEditMode) loadProposalData(); // Moved to checkAuth.then

    function gatherCallSheetData() {
        return {
            shoot_dates: Array.from(document.querySelectorAll('#cs_shoot_dates_container input[name="cs_shoot_dates[]"]')).map(inp => inp.value).filter(val => val !== ''),
            crew: Array.from(document.querySelectorAll('#csCrewTableBody tr')).map(row => {
                const roleInp = row.querySelector('input[name="cs_crew_role[]"]');
                const nameInp = row.querySelector('input[name="cs_crew_name[]"]');
                const surnameInp = row.querySelector('input[name="cs_crew_surname[]"]');
                const phoneInp = row.querySelector('input[name="cs_crew_phone[]"]');
                return {
                    role: roleInp ? roleInp.value.trim() : '',
                    name: nameInp ? nameInp.value.trim() : '',
                    surname: surnameInp ? surnameInp.value.trim() : '',
                    phone: phoneInp ? phoneInp.value.trim() : ''
                };
            }).filter(c => c.role || c.name || c.surname || c.phone),
            security: {
                name: document.getElementById('cs_security_name')?.value || '',
                surname: document.getElementById('cs_security_surname')?.value || '',
                company: document.getElementById('cs_security_company')?.value || '',
                phone: document.getElementById('cs_security_phone')?.value || ''
            },
            risk_assessment: document.getElementById('cs_risk_assessment')?.value || '',
            movement_orders: Array.from(document.querySelectorAll('.movement-order-section-block')).map(block => {
                const shootDay = block.querySelector('.cs-mo-shoot-day')?.value || '';
                const shootDate = block.querySelector('.cs-mo-shoot-date')?.value || '';
                const items = Array.from(block.querySelectorAll('.mo-items-tbody tr')).map(row => {
                    return {
                        time: row.querySelector('.mo-time-input')?.value || '',
                        what: row.querySelector('.mo-what-input')?.value || '',
                        location: row.querySelector('.mo-location-input')?.value || '',
                        address: row.querySelector('.mo-address-input')?.value || ''
                    };
                }).filter(item => item.time || item.what || item.location || item.address);
                return { shootDay, shootDate, items };
            }),
            equipment: {
                as_per_dop: document.getElementById('eq_as_per_dop')?.checked || false,
                cameras: Array.from(document.querySelectorAll('#cs_cameras_table_body tr')).map(row => ({
                    type: row.querySelector('.eq-camera-type')?.value || '',
                    desc: row.querySelector('.eq-camera-desc')?.value || ''
                })).filter(c => c.type || c.desc),
                audios: Array.from(document.querySelectorAll('#cs_audios_table_body tr')).map(row => ({
                    type: row.querySelector('.eq-audio-type')?.value || '',
                    desc: row.querySelector('.eq-audio-desc')?.value || ''
                })).filter(a => a.type || a.desc),
                camera_type: document.querySelector('#cs_cameras_table_body tr select')?.value || '',
                camera_desc: document.querySelector('#cs_cameras_table_body tr input')?.value || '',
                audio_type: document.querySelector('#cs_audios_table_body tr select')?.value || '',
                audio_desc: document.querySelector('#cs_audios_table_body tr input')?.value || '',
                lenses_desc: document.getElementById('eq_lenses_desc')?.value || '',
                lighting_desc: document.getElementById('eq_lighting_desc')?.value || '',
                rigs_desc: document.getElementById('eq_rigs_desc')?.value || '',
                other_desc: document.getElementById('eq_other_desc')?.value || ''
            },
            travel: {
                flights: Array.from(document.querySelectorAll('.flight-row-block')).map(row => ({
                    name: row.querySelector('.flight-name-input')?.value || '',
                    surname: row.querySelector('.flight-surname-input')?.value || '',
                    flight_number: row.querySelector('.flight-number-input')?.value || '',
                    airline: row.querySelector('.flight-airline-input')?.value || '',
                    dep_date: row.querySelector('.flight-dep-date-input')?.value || '',
                    dep_time: row.querySelector('.flight-dep-time-input')?.value || '',
                    arr_date: row.querySelector('.flight-arr-date-input')?.value || '',
                    arr_time: row.querySelector('.flight-arr-time-input')?.value || ''
                })).filter(f => f.name || f.surname || f.flight_number || f.airline || f.dep_date || f.arr_date),
                flight_file_path: document.getElementById('travel_flight_file_path')?.value || '',
                flight_filename: document.getElementById('travel_flight_filename')?.value || '',

                accoms: Array.from(document.querySelectorAll('.accom-row-block')).map(row => ({
                    name: row.querySelector('.accom-name-input')?.value || '',
                    surname: row.querySelector('.accom-surname-input')?.value || '',
                    hotel_name: row.querySelector('.accom-hotel-input')?.value || '',
                    address: row.querySelector('.accom-address-input')?.value || '',
                    from_date: row.querySelector('.accom-from-date-input')?.value || '',
                    to_date: row.querySelector('.accom-to-date-input')?.value || ''
                })).filter(a => a.name || a.surname || a.hotel_name || a.address),
                accom_file_path: document.getElementById('travel_accom_file_path')?.value || '',
                accom_filename: document.getElementById('travel_accom_filename')?.value || '',

                transports: Array.from(document.querySelectorAll('.transport-row-block')).map(block => ({
                    name: block.querySelector('.trans-name-input')?.value || '',
                    surname: block.querySelector('.trans-surname-input')?.value || '',
                    driver: block.querySelector('.trans-driver-input')?.value || '',
                    from_date: block.querySelector('.trans-from-date-input')?.value || '',
                    to_date: block.querySelector('.trans-to-date-input')?.value || '',
                    from_time: block.querySelector('.trans-from-time-input')?.value || '',
                    to_time: block.querySelector('.trans-to-time-input')?.value || '',
                    from_loc: block.querySelector('.trans-from-loc-input')?.value || '',
                    to_loc: block.querySelector('.trans-to-loc-input')?.value || '',
                    return_from_loc: block.querySelector('.trans-return-from-loc-input')?.value || '',
                    return_to_loc: block.querySelector('.trans-return-to-loc-input')?.value || ''
                })).filter(t => t.name || t.surname || t.driver || t.from_loc || t.to_loc || t.return_from_loc || t.return_to_loc),
                trans_file_path: document.getElementById('travel_trans_file_path')?.value || '',
                trans_filename: document.getElementById('travel_trans_filename')?.value || ''
            }
        };
    }

    // --- GATHER DATA ---
    function getProposalData() {
        // Force sync rich editor to textarea before gathering data
        if (summaryEditor && summaryTextarea) {
            summaryTextarea.value = summaryEditor.innerHTML;
        }
        const formData = new FormData(form);

        const getFallback = (key, domValue) => {
            if (domValue === null || domValue === undefined || String(domValue).trim() === '') {
                return window.currentProposal?.[key] || '';
            }
            return domValue;
        };

        const getSummaryFallback = (domValue) => {
            const trimmed = (domValue || '').replace(/<[^>]*>/g, '').trim();
            if (trimmed === '') {
                return window.currentProposal?.summary || '';
            }
            return domValue;
        };

        const data = {
            story_title: getFallback('story_title', formData.get('story_title')),
            show: getFallback('show', formData.get('show')),
            one_liner: getFallback('one_liner', formData.get('one_liner')),
            summary: getSummaryFallback(summaryEditor ? summaryEditor.innerHTML : (formData.get('summary') || '')),
            extra_budget: (document.getElementById('extra_budget_toggle')?.checked) ? 'yes' : 'no',
            locations: (() => {
                const countries = Array.from(document.querySelectorAll('[name="loc_country[]"]')).map(i => i.value);
                const provinces = Array.from(document.querySelectorAll('[name="loc_province[]"]')).map(i => i.value);
                return countries.map((c, i) => ({ country: c, province: provinces[i] })).filter(l => l.country || l.province);
            })(),
            third_party: (document.getElementById('third_party')?.checked) ? 'yes' : 'no',
            hidden_camera: (document.getElementById('hidden_camera')?.checked) ? 'yes' : 'no',
            legal_req: (document.getElementById('legal_req')?.checked) ? 'yes' : 'no',
            isSensitive: document.getElementById('isSensitive')?.checked || false,
            isForeignSpecial: document.getElementById('isForeignSpecial')?.checked || false,
            permittedUids: Array.from(document.querySelectorAll('input[name="permittedReviewers"]:checked')).map(cb => cb.value),
            budgetItems: [],
            caseStudies: [],
            experts: []
        };

        // Grab budget items
        if (data.extra_budget === 'yes') {
            const items = formData.getAll('b_item[]');
            const reasons = formData.getAll('b_reason[]');
            const costs = formData.getAll('b_cost[]');
            items.forEach((item, i) => {
                if (item) data.budgetItems.push({ item, reason: reasons[i], cost: costs[i] });
            });
        }

        // Grab case studies (with POPIA contact details & confidentiality)
        const csRows = document.querySelectorAll('#caseStudiesTableBody tr');
        csRows.forEach(row => {
            const name = (row.querySelector('[name="cs_name[]"]')?.value || '').trim();
            const surname = (row.querySelector('[name="cs_surname[]"]')?.value || '').trim();
            const role = (row.querySelector('[name="cs_role[]"]')?.value || '').trim();
            const phone = (row.querySelector('[name="cs_phone[]"]')?.value || '').trim();
            const email = (row.querySelector('[name="cs_email[]"]')?.value || '').trim();
            const confidential = !!row.querySelector('[name="cs_confidential[]"]')?.checked;
            if (name || surname || role || phone || email) {
                data.caseStudies.push({ name, surname, role, phone, email, confidential });
            }
        });

        // Grab experts (with POPIA contact details)
        const exRows = document.querySelectorAll('#expertsTableBody tr');
        exRows.forEach(row => {
            const name = (row.querySelector('[name="ex_name[]"]')?.value || '').trim();
            const surname = (row.querySelector('[name="ex_surname[]"]')?.value || '').trim();
            const role = (row.querySelector('[name="ex_role[]"]')?.value || '').trim();
            const phone = (row.querySelector('[name="ex_phone[]"]')?.value || '').trim();
            const email = (row.querySelector('[name="ex_email[]"]')?.value || '').trim();
            if (name || surname || role || phone || email) {
                data.experts.push({ name, surname, role, phone, email });
            }
        });

        const existingDetails = window.currentProposal?.details || {};
        const isCsActive = window.location.hash === '#CallSheet' || window.location.hash === '#CallSheetEdit';

        data.details = {
            ...existingDetails
        };

        if (isCsActive) {
            data.details.callSheet = gatherCallSheetData();
        } else if (existingDetails.callSheet && checkHasCallSheetData(existingDetails.callSheet)) {
            data.details.callSheet = existingDetails.callSheet;
        } else {
            delete data.details.callSheet;
        }
        return data;
    }

    function gatherShootSchedule() {
        const dates = Array.from(document.querySelectorAll('input[name="ss_date[]"]')).map(i => i.value);
        const times = Array.from(document.querySelectorAll('input[name="ss_time[]"]')).map(i => i.value);
        const froms = Array.from(document.querySelectorAll('input[name="ss_from[]"]')).map(i => i.value);
        const tos = Array.from(document.querySelectorAll('input[name="ss_to[]"]')).map(i => i.value);
        const transports = Array.from(document.querySelectorAll('input[name="ss_transport[]"]')).map(i => i.value);
        const owners = Array.from(document.querySelectorAll('input[name="ss_owner[]"]')).map(i => i.value);
        const drivers = Array.from(document.querySelectorAll('input[name="ss_driver[]"]')).map(i => i.value);
        const whats = Array.from(document.querySelectorAll('input[name="ss_what[]"]')).map(i => i.value);

        return dates.map((date, i) => ({
            date,
            time: times[i],
            from: froms[i],
            to: tos[i],
            transport: transports[i],
            owner: owners[i],
            driver: drivers[i],
            what: whats[i]
        })).filter(row => row.date || row.what || row.from || row.to);
    }

    async function handleSubmissionSync(status) {
        const heading = document.getElementById('loadingHeading');
        const subtext = document.getElementById('loadingSubtext');
        
        if (heading) heading.textContent = status === 'draft' ? "Saving Draft..." : "Submitting Proposal...";
        if (subtext) subtext.textContent = status === 'draft' ? "Please wait while your draft is securely saved." : "Please wait, this might take a moment.";
        
        loadingOverlay.classList.add('active');
        const submitBtn = document.getElementById('submitBtn');
        const saveBtn = document.getElementById('saveDraftBtn');
        if (submitBtn) submitBtn.disabled = true;
        if (saveBtn) saveBtn.disabled = true;

        try {
            const data = getProposalData();
            data.status = status;
            if (proposalId) data.id = proposalId;

            const response = await fetchWithAuth('/api/submit-proposal', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });

            const result = await response.json();
            if (result.success) {
                // Update URL and state if this is the first save for a draft
                if (result.id && !proposalId) {
                    proposalId = result.id;
                    isEditMode = true;
                    window.history.replaceState({}, '', `proposal.html?id=${proposalId}`);
                }

                const dialog = document.getElementById('successDialog');
                const dTitle = dialog.querySelector('.dialog-title');
                const dMsg = dialog.querySelector('.dialog-message');
                const dialogActions = document.getElementById('dialogActions');

                // Optimistically update the dashboard cache
                try {
                    const cacheKey = `proposals_cache_${loggedInUser.uid}`;
                    const cachedData = localStorage.getItem(cacheKey);
                    if (cachedData) {
                        let proposals = JSON.parse(cachedData);
                        const idx = proposals.findIndex(p => p.id === proposalId);
                        const existingSubmittedAt = idx !== -1 ? proposals[idx].submittedAt : null;
                        const newProp = {
                            id: proposalId,
                            story_title: data.story_title || 'Untitled Story',
                            status: status,
                            submittedAt: existingSubmittedAt || new Date().toISOString(),
                            lastUpdatedAt: new Date().toISOString()
                        };
                        
                        if (idx !== -1) {
                            proposals[idx] = { ...proposals[idx], ...newProp };
                        } else {
                            proposals.unshift(newProp);
                        }
                        localStorage.setItem(cacheKey, JSON.stringify(proposals));
                    }
                } catch (e) {
                    console.error("Cache update error:", e);
                }

                if (status === 'draft') {
                    dTitle.textContent = "Draft Saved";
                    dMsg.textContent = "Your progress has been saved successfully.";
                    dialogActions.innerHTML = `
                        <button class="btn-soft" id="draftContinueBtn" style="padding: 0.75rem 1.5rem;">Continue Editing</button>
                        <button class="submit-btn" id="draftDashboardBtn">Return to Dashboard</button>
                    `;
                    document.getElementById('draftContinueBtn').onclick = () => dialog.classList.add('hidden');
                    document.getElementById('draftDashboardBtn').onclick = () => window.location.href = 'index.html';
                } else {
                    dTitle.textContent = "Submitted";
                    dMsg.textContent = "Your proposal has been successfully submitted.";
                    dialogActions.innerHTML = `<button class="submit-btn" id="dialogCloseBtn">OK</button>`;
                    document.getElementById('dialogCloseBtn').onclick = () => window.location.href = `proposal.html?id=${proposalId}&view=preview`;
                }
                dialog.classList.remove('hidden');
            } else {
                throw new Error(result.error || 'Submission failed');
            }
        } catch (error) {
            console.error("Submission error:", error);
            alert("Error: " + error.message);
        } finally {
            loadingOverlay.classList.remove('active');
            if (submitBtn) submitBtn.disabled = false;
            if (saveBtn) saveBtn.disabled = false;
        }
    }


    async function updateProposalDetails(isSaveDraft = false) {
        const isCsActive = window.location.hash === '#CallSheet' || window.location.hash === '#CallSheetEdit';
        if (!isSaveDraft && isCsActive) {
            // 1. Shoot Dates
            const dateInputs = Array.from(document.querySelectorAll('#cs_shoot_dates_container input[name="cs_shoot_dates[]"]'));
            if (dateInputs.length === 0 || dateInputs.some(inp => !inp.value)) {
                alert("Please fill in all Shoot Dates.");
                return;
            }

            // 2. Presenter, Producer, DOP
            const crewRows = Array.from(document.querySelectorAll('#csCrewTableBody tr'));
            let crewValid = true;
            let missingRole = '';
            for (const row of crewRows) {
                const roleVal = (row.querySelector('input[name="cs_crew_role[]"]')?.value || '').toLowerCase();
                if (['presenter', 'producer', 'dop'].includes(roleVal)) {
                    const name = row.querySelector('input[name="cs_crew_name[]"]')?.value.trim() || '';
                    const surname = row.querySelector('input[name="cs_crew_surname[]"]')?.value.trim() || '';
                    const phone = row.querySelector('input[name="cs_crew_phone[]"]')?.value.trim() || '';
                    if (!name || !surname || !phone) {
                        crewValid = false;
                        missingRole = row.querySelector('input[name="cs_crew_role[]"]')?.value || roleVal;
                        break;
                    }
                }
            }
            if (!crewValid) {
                alert(`Please complete the Name, Surname, and Phone details for the ${missingRole}.`);
                return;
            }

            // 3. Risk Assessment
            const riskAssessment = document.getElementById('cs_risk_assessment')?.value.trim() || '';
            if (!riskAssessment) {
                alert("Risk Assessment is a required field.");
                return;
            }
        }

        const submitBtn = document.getElementById('submitDetailsBtn') || form.querySelector('button[type="submit"]');
        const saveDraftBtn = document.getElementById('saveDraftBtn');
        if (submitBtn) submitBtn.disabled = true;
        if (saveDraftBtn) saveDraftBtn.disabled = true;

        loadingOverlay.classList.add('active');
        const heading = document.getElementById('loadingHeading');
        const subtext = document.getElementById('loadingSubtext');
        if (heading) heading.textContent = isSaveDraft ? "Saving Draft..." : "Submitting Details...";
        if (subtext) subtext.textContent = isSaveDraft ? "Please wait while your progress is saved." : "Please wait, this might take a moment.";

        try {
            const formData = new FormData(form);
            // Presenter forms retrieved dynamically

            const data = getProposalData();
            
            const payload = {
                ...data,
                id: proposalId,
                details: {
                presenter: Array.from(document.querySelectorAll('#presenterList > div')).map(div => {
                        const select = div.querySelector('.presenter-select');
                        if (select) {
                            if (select.value === 'Other') {
                                const input = div.querySelector('.presenter-other-input');
                                return input ? input.value.trim() : '';
                            }
                            return select.value.trim();
                        }
                        return '';
                    }).filter(p => p !== ''),
                    researcher: formData.getAll('res_name[]').map((name, i) => ({
                        name: name.trim(),
                        surname: formData.getAll('res_surname[]')[i]?.trim() || ''
                    })).filter(r => r.name !== '' || r.surname !== ''),
                    camera: formData.getAll('cam_name[]').map((name, i) => ({
                        name: name.trim(),
                        surname: formData.getAll('cam_surname[]')[i]?.trim() || ''
                    })).filter(c => c.name !== '' || c.surname !== ''),
                    camera_assistant: formData.getAll('cam_ass_name[]').map((name, i) => ({
                        name: name.trim(),
                        surname: formData.getAll('cam_ass_surname[]')[i]?.trim() || ''
                    })).filter(ca => ca.name !== '' || ca.surname !== ''),
                    dop: formData.getAll('dop_name[]').map((name, i) => ({
                        name: name.trim(),
                        surname: formData.getAll('dop_surname[]')[i]?.trim() || ''
                    })).filter(d => d.name !== '' || d.surname !== ''),
                    sound: formData.getAll('sound_name[]').map((name, i) => ({
                        name: name.trim(),
                        surname: formData.getAll('sound_surname[]')[i]?.trim() || ''
                    })).filter(s => s.name !== '' || s.surname !== ''),
                    offline_editor: { name: formData.get('offline_editor_name'), surname: formData.get('offline_editor_surname') },
                    online_editor: { name: formData.get('online_editor_name'), surname: formData.get('online_editor_surname') },
                    audio_final_mix: { name: formData.get('audio_final_mix_name'), surname: formData.get('audio_final_mix_surname') },
                    additionalCrew: formData.getAll('crew_name[]').map((name, i) => ({
                        name: name.trim(),
                        surname: formData.getAll('crew_surname[]')[i]?.trim() || '',
                        role: formData.getAll('crew_role[]')[i]?.trim() || ''
                    })).filter(c => c.name !== '' || c.surname !== ''),
                    ...(isCsActive
                        ? { callSheet: gatherCallSheetData() }
                        : ((window.currentProposal?.details?.callSheet && checkHasCallSheetData(window.currentProposal.details.callSheet))
                            ? { callSheet: window.currentProposal.details.callSheet }
                            : {}))
                }
            };

            if (!isSaveDraft && isCsActive) {
                const tempProposal = {
                    ...window.currentProposal,
                    story_title: payload.story_title,
                    details: {
                        ...(window.currentProposal?.details || {}),
                        ...payload.details
                    }
                };
                try {
                    const doc = await window.buildCallSheetPDFDocument(tempProposal);
                    const pdfDataUri = doc.output('datauristring');
                    payload.callSheetPdfB64 = pdfDataUri.split(',')[1];
                    payload.isSubmitCallSheet = true;
                } catch (pdfErr) {
                    console.error("Error generating Call Sheet PDF:", pdfErr);
                }
            }

            const response = await fetchWithAuth('/api/update-proposal-details', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const result = await response.json();
            if (result.success) {
                if (window.currentProposal) {
                    window.currentProposal.details = {
                        ...(window.currentProposal.details || {}),
                        ...payload.details
                    };
                }
                const dialog = document.getElementById('successDialog');
                const dTitle = dialog.querySelector('.dialog-title');
                const dMsg = dialog.querySelector('.dialog-message');
                const dialogActions = document.getElementById('dialogActions');
                const dialogIcon = document.getElementById('dialogIcon');

                if (isSaveDraft) {
                    if (dialogIcon) {
                        dialogIcon.textContent = '💾';
                        dialogIcon.style.color = 'var(--primary)';
                    }
                    dTitle.textContent = "Draft Saved";
                    dMsg.textContent = "Your progress has been saved successfully.";
                    dialogActions.innerHTML = `
                        <button type="button" class="btn-soft" id="draftContinueBtn" style="flex: 1; height: 42px !important; border-radius: 8px !important; font-size: 0.8rem !important; font-weight: 700 !important; letter-spacing: 0.05em !important; justify-content: center;">Continue Editing</button>
                        <button type="button" class="submit-btn" id="draftDashboardBtn" style="flex: 1; height: 42px !important; border-radius: 8px !important; font-size: 0.8rem !important; font-weight: 700 !important; letter-spacing: 0.05em !important; justify-content: center; margin: 0; text-transform: uppercase;">Return to Dashboard</button>
                    `;
                    document.getElementById('draftContinueBtn').onclick = () => dialog.classList.add('hidden');
                    document.getElementById('draftDashboardBtn').onclick = () => window.location.href = 'index.html';
                } else {
                    if (dialogIcon) {
                        dialogIcon.textContent = '🎉';
                        dialogIcon.style.color = 'var(--success)';
                    }
                    dTitle.textContent = "Submitted";
                    dMsg.textContent = "Your proposal has been updated.";
                    dialogActions.innerHTML = `<button type="button" class="submit-btn" id="dialogCloseBtn" style="height: 42px !important; border-radius: 8px !important; font-size: 0.8rem !important; font-weight: 700 !important; letter-spacing: 0.05em !important; justify-content: center;">OK</button>`;
                    document.getElementById('dialogCloseBtn').onclick = () => window.location.href = `proposal.html?id=${proposalId}&view=preview`;
                }
                dialog.classList.remove('hidden');
            } else {
                throw new Error(result.error || 'Failed to update details.');
            }
        } catch (err) {
            alert("Update failed: " + err.message);
        } finally {
            if (submitBtn) submitBtn.disabled = false;
            if (saveDraftBtn) saveDraftBtn.disabled = false;
            loadingOverlay.classList.remove('active');
        }
    }

    // --- SAVE DRAFT HANDLER ---
    const saveDraftBtn = document.getElementById('saveDraftBtn');
    if (saveDraftBtn) {
        saveDraftBtn.onclick = async () => {
            if (!form.story_title.value.trim() || !form.one_liner.value.trim()) {
                alert("Please provide at least a Story Title and One-liner to save a draft.");
                return;
            }
            if (form.story_title.value.trim().length > 30) {
                alert("Story title cannot exceed 30 characters.");
                return;
            }
            const container2 = document.getElementById('phase2Container');
            if (isEditMode && !container2.classList.contains('hidden')) {
                await updateProposalDetails(true);
            } else {
                await handleSubmissionSync('draft');
            }
        };
    }

    const submitBtn = document.getElementById('submitBtn');
    if (submitBtn) {
        submitBtn.addEventListener('click', () => {
            form.classList.add('show-invalid');
        });
    }

    // --- SUBMISSION ---
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        // Force sync rich editor to textarea before validation
        if (summaryEditor && summaryTextarea) summaryTextarea.value = summaryEditor.innerHTML;

        if (form.story_title.value.trim().length > 30) {
            alert("Story title cannot exceed 30 characters.");
            return;
        }

        // Word count check
        const words = summaryTextarea.value.trim().split(/\s+/).filter(w => w.length > 0);
        if (words.length > 5000) {
            alert("Story summary exceeds 5000 words.");
            return;
        }

        // Phase 2 check (Details update for accepted proposals)
        const container2 = document.getElementById('phase2Container');
        if (isEditMode && !container2.classList.contains('hidden')) {
            await updateProposalDetails(false);
            return;
        }

        // Standard Submission (Pending)
        await handleSubmissionSync('pending');
    });

    // --- EPISODE MODAL (FCC & Stories) ---
    window.openEpisodeModal = async (txDate) => {
        if (!txDate || txDate === '—') return;

        if (!document.getElementById('episodeModal')) {
            const modalHTML = `
            <div id="episodeModal" class="modal-backdrop">
                <div class="modal-card" style="max-width: 900px;">
                    <div class="modal-header">
                        <h3 id="episodeModalTitle">Episode: </h3>
                        <button class="close-modal" id="closeEpisodeModalBtn">&times;</button>
                    </div>
                    <div class="modal-body">
                        <ul id="episodeModalList" class="episode-modal-list">
                        </ul>
                    </div>
                </div>
            </div>`;
            document.body.insertAdjacentHTML('beforeend', modalHTML);

            const closeBtn = document.getElementById('closeEpisodeModalBtn');
            const modal = document.getElementById('episodeModal');
            const closeModal = () => {
                modal.classList.remove('active');
                document.body.style.overflow = '';
            };
            if (closeBtn) closeBtn.onclick = closeModal;
            modal.onclick = (e) => {
                if (e.target === modal) closeModal();
            };
        }

        const modal = document.getElementById('episodeModal');
        const modalList = document.getElementById('episodeModalList');
        const modalTitle = document.getElementById('episodeModalTitle');

        if (modalTitle) {
            modalTitle.textContent = `Episode: ${txDate}`;
        }

        if (modalList) {
            modalList.innerHTML = '<div style="padding: 2rem; text-align: center; color: var(--text-muted);">Fetching document... <span class="spinner" style="display:inline-block; margin-left: 10px;">⏳</span></div>';
        }

        modal.classList.add('active');
        document.body.style.overflow = 'hidden';

        try {
            const response = await fetchWithAuth(`/api/episode-data?txDate=${encodeURIComponent(txDate)}`);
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
                    storiesHtml += `<li style="padding: 0.6rem 0.8rem; background: rgba(255, 255, 255, 0.03); border: 1px solid var(--border); border-radius: var(--radius-sm); display: flex; align-items: center; gap: 0.8rem; transition: border-color 0.2s;"><span class="comm-num" style="font-size: 0.85rem; color: var(--text-muted); font-weight: 600; min-width: 45px;">#${story.commissionNumber || '—'}</span> <a href="proposal.html?id=${story.id}&view=${isAdminView ? 'admin' : 'preview'}" target="_blank" class="story-title" style="color: var(--primary); text-decoration: none; font-weight: 500; cursor: pointer; transition: color 0.2s;" onmouseover="this.style.color='var(--primary-hover)'; this.style.textDecoration='underline'" onmouseout="this.style.color='var(--primary)'; this.style.textDecoration='none'">${story.story_title || 'Untitled'}</a>${repeatBadge}</li>`;
                });
                storiesHtml += '</ul></div>';
            }

            if (fcc) {
                if (modalTitle) {
                    modalTitle.innerHTML = `
                        Episode: ${data.txDate || txDate}
                        <div style="font-size: 0.95rem; color: var(--text-muted); font-weight: 500; margin-top: 0.4rem; letter-spacing: 0.5px;">
                            UID: ${fcc.uid || '—'} &nbsp;&bull;&nbsp; Season: ${fcc.season || '—'} &nbsp;&bull;&nbsp; Episode: ${fcc.episode || '—'}
                        </div>
                    `;
                }

                if (modalList) {
                    const token = await getIdToken();
                    modalList.innerHTML = storiesHtml + `<iframe src="/api/admin/get-file?path=${encodeURIComponent(fcc.storagePath)}&inline=true&token=${token}" class="fcc-iframe"></iframe>`;
                }
            } else {
                if (modalList) {
                    modalList.innerHTML = storiesHtml + '<div style="padding: 2.5rem; text-align: center; color: var(--text-muted); background: rgba(255, 255, 255, 0.02); border-radius: var(--radius-md); border: 1px dashed var(--border); margin-bottom: 1rem;">No FCC Document has been uploaded for this broadcast yet.</div>';
                }
            }
        } catch (err) {
            console.error("Episode modal load error:", err);
            if (modalList) {
                modalList.innerHTML = `<div style="padding: 2rem; text-align: center; color: #cc0000;">Error: ${err.message}</div>`;
            }
        }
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

    window.openManageTxDatesModal = (sub) => {
        if (!sub || !sub.id) return;

        if (!document.getElementById('proposalTxDatesModal')) {
            const modalHTML = `
            <div id="proposalTxDatesModal" class="modal-backdrop">
                <div class="modal-card" style="max-width: 540px;">
                    <div class="modal-header">
                        <h3>Manage TX Dates</h3>
                        <button class="close-modal" id="proposalTxDatesCloseBtn">&times;</button>
                    </div>
                    <div class="modal-body">
                        <p class="modal-subtitle" id="proposalTxDatesStoryLabel"></p>
                        <form id="proposalTxDatesForm">
                            <input type="hidden" id="proposalTxDatesId">
                            <div class="form-group">
                                <label for="proposalTxPrimaryDate">Original TX Date</label>
                                <input type="date" id="proposalTxPrimaryDate">
                            </div>
                            <div class="form-group" style="margin-top: 1.5rem;">
                                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.6rem;">
                                    <label style="margin: 0;">Repeat Episode TX Dates</label>
                                    <button type="button" id="proposalAddRepeatTxDateBtn" class="btn-soft" style="padding: 0.35rem 0.75rem; font-size: 0.8rem; font-weight: 600;">+ Add Repeat Date</button>
                                </div>
                                <div id="proposalTxRepeatDatesList" style="display: flex; flex-direction: column; gap: 0.65rem;"></div>
                                <p style="font-size: 0.8rem; color: var(--text-muted); margin-top: 0.65rem;">
                                    Repeat dates link this story to additional episodes without replacing its original broadcast date.
                                </p>
                            </div>
                            <div class="modal-actions" style="margin-top: 2rem; display: flex; gap: 1rem; justify-content: flex-end;">
                                <button type="button" class="btn-soft" id="proposalTxDatesCancelBtn">Cancel</button>
                                <button type="submit" class="submit-btn" style="padding: 0.75rem 1.5rem;">Save TX Dates</button>
                            </div>
                        </form>
                    </div>
                </div>
            </div>`;
            document.body.insertAdjacentHTML('beforeend', modalHTML);

            const modal = document.getElementById('proposalTxDatesModal');
            const close = () => {
                modal.classList.remove('active');
                document.body.style.overflow = '';
            };
            document.getElementById('proposalTxDatesCloseBtn')?.addEventListener('click', close);
            document.getElementById('proposalTxDatesCancelBtn')?.addEventListener('click', close);
            modal.addEventListener('click', (e) => { if (e.target === modal) close(); });

            const listEl = document.getElementById('proposalTxRepeatDatesList');
            const renderEmpty = () => {
                if (listEl.querySelectorAll('.tx-repeat-row').length === 0) {
                    listEl.innerHTML = '<div class="tx-repeat-empty" style="font-size: 0.85rem; color: var(--text-muted); padding: 0.65rem 0.8rem; border: 1px dashed var(--border); border-radius: var(--radius-sm); text-align: center;">No repeat broadcast dates added yet.</div>';
                }
            };
            modal._addRepeatRow = (val = '', focus = false) => {
                listEl.querySelector('.tx-repeat-empty')?.remove();
                const row = document.createElement('div');
                row.className = 'tx-repeat-row';
                row.style.cssText = 'display: flex; align-items: center; gap: 0.6rem;';

                const input = document.createElement('input');
                input.type = 'date';
                input.className = 'tx-repeat-date-input';
                input.value = toIsoDateValue(val);
                input.style.cssText = 'flex: 1;';

                const removeBtn = document.createElement('button');
                removeBtn.type = 'button';
                removeBtn.className = 'btn-soft';
                removeBtn.textContent = 'Remove';
                removeBtn.style.cssText = 'padding: 0.55rem 0.75rem; font-size: 0.8rem; color: var(--danger); border-color: rgba(239, 68, 68, 0.35);';
                removeBtn.onclick = () => {
                    row.remove();
                    renderEmpty();
                };

                row.appendChild(input);
                row.appendChild(removeBtn);
                listEl.appendChild(row);
                if (focus) input.focus();
            };
            modal._renderEmpty = renderEmpty;

            document.getElementById('proposalAddRepeatTxDateBtn')?.addEventListener('click', () => modal._addRepeatRow('', true));

            document.getElementById('proposalTxDatesForm')?.addEventListener('submit', async (e) => {
                e.preventDefault();
                const id = document.getElementById('proposalTxDatesId').value;
                const primaryDate = document.getElementById('proposalTxPrimaryDate').value.trim();
                const repeatInputs = Array.from(document.querySelectorAll('#proposalTxRepeatDatesList .tx-repeat-date-input'));
                const repeatDates = repeatInputs.map(inp => inp.value.trim()).filter(Boolean);
                const finalPrimary = primaryDate || repeatDates[0] || '';
                const uniqueRepeats = Array.from(new Set(repeatDates.filter(d => d !== finalPrimary))).sort();
                const txDates = finalPrimary ? [finalPrimary, ...uniqueRepeats] : [];

                try {
                    const response = await fetchWithAuth('/api/admin/handle-proposal', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            id,
                            action: 'update-date',
                            txDate: finalPrimary || null,
                            txDates
                        })
                    });
                    const res = await response.json();
                    if (!res.success) throw new Error(res.error || 'Failed to update TX dates.');
                    close();
                    alert('TX Dates updated successfully!');
                    window.location.reload();
                } catch (err) {
                    alert('Error updating TX dates: ' + err.message);
                }
            });
        }

        const modal = document.getElementById('proposalTxDatesModal');
        document.getElementById('proposalTxDatesId').value = sub.id;
        const commPrefix = sub.commissionNumber ? `#${sub.commissionNumber} — ` : '';
        document.getElementById('proposalTxDatesStoryLabel').textContent = `${commPrefix}${sub.story_title || 'Untitled Story'}`;

        const primaryIso = toIsoDateValue(sub.txDate || (Array.isArray(sub.txDates) ? sub.txDates[0] : ''));
        document.getElementById('proposalTxPrimaryDate').value = primaryIso;

        const listEl = document.getElementById('proposalTxRepeatDatesList');
        listEl.innerHTML = '';
        const allIsoDates = Array.isArray(sub.txDates) ? sub.txDates.map(toIsoDateValue).filter(Boolean) : [];
        const repeatDates = Array.from(new Set(allIsoDates.filter(d => d !== primaryIso)));
        if (repeatDates.length > 0) {
            repeatDates.forEach(d => modal._addRepeatRow(d, false));
        } else {
            modal._renderEmpty();
        }

        modal.classList.add('active');
        document.body.style.overflow = 'hidden';
    };

    // --- PROPOSAL PREVIEW LOGIC (Read-only) ---
    function showProposalPreview(sub, linkedAssets = []) {
        console.log("[DEBUG] showProposalPreview - ID:", sub.id, "Status:", sub.status, "isAdminView:", isAdminView);

        const topEditCallSheetBtn = document.getElementById('topEditCallSheetBtn');
        if (topEditCallSheetBtn) {
            topEditCallSheetBtn.classList.add('hidden');
            topEditCallSheetBtn.style.display = 'none';
        }
        const csPdfBtn = document.getElementById('topDownloadCallSheetBtn');
        if (csPdfBtn) {
            csPdfBtn.classList.add('hidden');
            csPdfBtn.style.display = 'none';
        }
        const proposalPdfBtn = document.getElementById('topDownloadProposalBtn');
        if (proposalPdfBtn) {
            if (sub._isRestrictedView) {
                proposalPdfBtn.classList.add('hidden');
                proposalPdfBtn.style.display = 'none';
            } else {
                proposalPdfBtn.classList.remove('hidden');
                proposalPdfBtn.style.display = 'inline-block';
            }
        }
        const topEditProposalBtn = document.getElementById('topEditProposalBtn');
        if (topEditProposalBtn) {
            if (sub._isRestrictedView) {
                topEditProposalBtn.classList.add('hidden');
                topEditProposalBtn.style.display = 'none';
            } else {
                topEditProposalBtn.href = `proposal.html?id=${sub.id}`;
                topEditProposalBtn.classList.remove('hidden');
                topEditProposalBtn.style.display = 'inline-flex';
            }
        }

        const topSensitivityBtn = document.getElementById('topSensitivityBtn');
        const canManageSensitivity = (isAdminView || (loggedInUser && (isAdmin(loggedInUser) || isSuperAdmin(loggedInUser) || isEditorialProduction(loggedInUser)))) && !sub._isRestrictedView;
        if (topSensitivityBtn) {
            if (canManageSensitivity) {
                topSensitivityBtn.classList.remove('hidden');
                topSensitivityBtn.style.display = 'inline-flex';
                topSensitivityBtn.innerHTML = sub.isSensitive ? '🔒 Sensitive' : '🔓 Standard';
                topSensitivityBtn.style.background = sub.isSensitive ? 'rgba(239, 68, 68, 0.15)' : 'rgba(0, 0, 0, 0.05)';
                topSensitivityBtn.style.color = sub.isSensitive ? 'var(--danger)' : 'var(--text-main)';
                topSensitivityBtn.style.borderColor = sub.isSensitive ? 'var(--danger)' : 'var(--border)';
                topSensitivityBtn.onclick = () => window.openAdminSensitivityModal(sub);
            } else {
                topSensitivityBtn.classList.add('hidden');
                topSensitivityBtn.style.display = 'none';
            }
        }

        // Setup Story Deliverables Bar (Visible in Preview too)
        setupDeliverablesBar(sub, linkedAssets, isReadOnly);
        
        // Setup Floating Admin Bar (Admin Only) - Only for PENDING proposals
        const isActuallyPending = sub.status && sub.status.toLowerCase() === 'pending';
        const floatingBar = document.getElementById('floatingAdminBar');
        
        if ((isAdminView || (isPreviewView && window.auth.isAdmin(loggedInUser))) && isActuallyPending) {
            if (floatingBar) {
                console.log("[DEBUG] Activating floatingAdminBar (Direct Display)");
                floatingBar.style.display = 'block';
                
                const approveBtn = document.getElementById('adminApproveBtn');
                const rejectBtn = document.getElementById('adminRejectBtn');
                const manualCommFloating = document.getElementById('manualCommSectionFloating');
                const statusStr = (sub.status || '').toLowerCase();
                const isCommissioned = statusStr === 'accepted' || statusStr === 'paid';

                if (approveBtn) {
                    approveBtn.onclick = () => openPModal(sub.id, sub.acceptanceDetails);
                }

                if (rejectBtn) {
                    rejectBtn.onclick = () => handleAdminAction(sub.id, 'reject');
                }

                if (manualCommFloating) {
                    manualCommFloating.style.display = isCommissioned ? 'none' : 'block';
                }
            }
        } else if (floatingBar) {
            floatingBar.style.display = 'none';
        }

        // Update Page Title to Story Title
        document.title = `${sub.story_title || 'Proposal'} - Carte Blanche`;

        // Update Header and Breadcrumb
        const breadcrumb = document.getElementById('formContentToPDF')?.querySelector('.breadcrumb');
        if (breadcrumb) {
            const backUrl = isAdminView ? 'admin_dashboard.html' : 'index.html';
            let backText = isAdminView ? 'Back to Admin Dashboard' : 'Back to Dashboard';
            if (sub._isRestrictedView) backText = 'Back to Home Page';
            breadcrumb.innerHTML = `<a href="${backUrl}">${backText}</a> / ${sub.story_title}`;
        }
        
        const h1 = document.querySelector('.form-header h1');
        if (h1) {
            h1.textContent = sub.story_title;
        }

        document.getElementById('proposalForm').classList.add('hidden');
        const banner = document.getElementById('viewModeBanner');
        
        // Hide banner for all read-only views as requested (redundant with breadcrumbs/comm card)
        if (banner) banner.classList.add('hidden');
        
        // Update Banner Text and Back Button
        const bannerLabel = banner.querySelector('span');
        const backBtn = document.getElementById('backToAdminBtn');
        
        if (isAdminView) {
            if (bannerLabel) bannerLabel.innerHTML = `<span style="letter-spacing: 0.05em;">ADMIN VIEW MODE</span> <small>(READ-ONLY)</small> <span class="status-badge-modern ${sub.status}" style="margin-left: 1rem; transform: scale(0.9);">${sub.status.toUpperCase()}</span>`;
            if (backBtn) {
                backBtn.textContent = 'Back to Admin Dashboard';
                backBtn.onclick = () => window.location.href = 'admin_dashboard.html';
            }
        } else if (sub._isRestrictedView) {
            if (bannerLabel) bannerLabel.innerHTML = `<span style="letter-spacing: 0.05em;">RESTRICTED PRODUCER VIEW</span> <small>(READ-ONLY)</small>`;
            if (backBtn) {
                backBtn.textContent = 'Back to Home Page';
                backBtn.onclick = () => window.location.href = 'index.html';
            }
            const topPdfBtn = document.getElementById('topDownloadProposalBtn');
            if (topPdfBtn) topPdfBtn.style.display = 'none';
            const topEditBtn = document.getElementById('topEditProposalBtn');
            if (topEditBtn) topEditBtn.style.display = 'none';
        } else {
            if (bannerLabel) bannerLabel.innerHTML = `<span style="letter-spacing: 0.05em;">PROPOSAL PREVIEW</span> <small>(READ-ONLY)</small> <span class="status-badge-modern ${sub.status}" style="margin-left: 1rem; transform: scale(0.9);">${sub.status.toUpperCase()}</span>`;
            if (backBtn) {
                backBtn.textContent = 'Back to Home Page';
                backBtn.onclick = () => window.location.href = 'index.html';
            }
        }
        
        if (!document.getElementById('printReportBtn') && !sub._isRestrictedView) {
            const printBtn = document.createElement('button');
            printBtn.id = 'printReportBtn';
            printBtn.className = 'btn-soft btn-soft-primary';
            printBtn.style.cssText = 'padding: 0.4rem 1rem; font-size: 0.75rem; margin-right: 0.75rem; cursor: pointer; display: inline-flex; align-items: center; gap: 0.5rem;';
            printBtn.innerHTML = 'Download PDF';
            printBtn.onclick = () => window.print();
            if (banner) banner.insertBefore(printBtn, backBtn);
        }

        const summaryDiv = document.getElementById('proposalSummary');
        if (summaryDiv) {
            summaryDiv.classList.remove('hidden');
            summaryDiv.style.display = 'block';
            try {
                renderProposalReport(sub);
                const loadingOverlay = document.getElementById('loadingOverlay');
                if (loadingOverlay) loadingOverlay.classList.remove('active');
            } catch (renderErr) {
                console.error("[CRITICAL] renderProposalReport failed:", renderErr);
                summaryDiv.innerHTML = `<div style="padding: 2rem; color: var(--danger); background: rgba(220, 53, 69, 0.1); border: 1px solid var(--danger); border-radius: 8px;">
                    <h3>Error Rendering Report</h3>
                    <p>${renderErr.message}</p>
                    <pre style="font-size: 0.7rem; margin-top: 1rem; white-space: pre-wrap;">${renderErr.stack}</pre>
                </div>`;
                const loadingOverlay = document.getElementById('loadingOverlay');
                if (loadingOverlay) loadingOverlay.classList.remove('active');
            }
        }

        if (isAdminView) {
            const statusStr = (sub.status || '').toLowerCase();
            const isCommissioned = statusStr === 'accepted' || statusStr === 'paid';
            
            if (isCommissioned) {
                // Show Commission Number Badge if already commissioned
                const commBadge = document.getElementById('commNumBadgeTop');
                const displayCommNum = document.getElementById('displayCommNum');
                const editBtn = document.getElementById('adminEditCommBtn');
                const commSensBtn = document.getElementById('adminCommSensitivityBtn');

                if (commBadge && displayCommNum) {
                    commBadge.classList.remove('hidden');
                    displayCommNum.textContent = sub.commissionNumber || '—';

                    const isDelivered = statusStr === 'paid' || statusStr === 'delivered';
                    const rawTxList = [];
                    if (sub.txDate) rawTxList.push(sub.txDate);
                    if (Array.isArray(sub.txDates)) {
                        sub.txDates.forEach(d => {
                            if (d && !rawTxList.includes(d)) rawTxList.push(d);
                        });
                    }
                    const seenFormattedTop = new Set();
                    const formattedTxList = rawTxList
                        .map(d => formatStoryDate(d))
                        .filter(f => {
                            if (!f || f === '—' || seenFormattedTop.has(f)) return false;
                            seenFormattedTop.add(f);
                            return true;
                        });

                    let txBadgesWrap = document.getElementById('deliveredTxBadgesWrap');
                    const oldSingleBadge = document.getElementById('deliveredTxBadgeTop');
                    if (oldSingleBadge) oldSingleBadge.remove();

                    if (isDelivered && (formattedTxList.length > 0 || window.auth.isAdmin(loggedInUser) || isAdminView)) {
                        if (!txBadgesWrap) {
                            txBadgesWrap = document.createElement('span');
                            txBadgesWrap.id = 'deliveredTxBadgesWrap';
                            txBadgesWrap.style.cssText = 'display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.45rem;';
                            commBadge.appendChild(txBadgesWrap);
                        }
                        txBadgesWrap.innerHTML = '';

                        formattedTxList.forEach((fDate, idx) => {
                            const badge = document.createElement('a');
                            badge.href = '#';
                            badge.className = 'status-badge';
                            badge.style.cssText = idx === 0
                                ? 'cursor: pointer; display: inline-flex; align-items: center; gap: 0.4rem; background: rgba(249, 115, 22, 0.12); border: 1px solid #f97316; color: #f97316; font-weight: 700; font-size: 0.85rem; padding: 0.35rem 0.75rem; border-radius: 6px; text-decoration: none;'
                                : 'cursor: pointer; display: inline-flex; align-items: center; gap: 0.4rem; background: rgba(249, 115, 22, 0.06); border: 1px dashed #f97316; color: #f97316; font-weight: 600; font-size: 0.82rem; padding: 0.35rem 0.7rem; border-radius: 6px; text-decoration: none;';
                            badge.title = idx === 0 ? 'Click to view Episode FCC & stories' : 'Click to view Repeat Episode FCC & stories';
                            badge.innerHTML = idx === 0
                                ? `📺 TX Date: <span style="text-decoration: underline;">${fDate}</span>`
                                : `🔁 Repeat: <span style="text-decoration: underline;">${fDate}</span>`;
                            badge.onclick = (e) => {
                                e.preventDefault();
                                window.openEpisodeModal(fDate);
                            };
                            txBadgesWrap.appendChild(badge);
                        });

                        if (window.auth.isAdmin(loggedInUser) || isAdminView) {
                            const manageTxBtn = document.createElement('button');
                            manageTxBtn.type = 'button';
                            manageTxBtn.className = 'btn-soft';
                            manageTxBtn.style.cssText = 'padding: 0.32rem 0.65rem; font-size: 0.78rem; font-weight: 600; cursor: pointer;';
                            manageTxBtn.title = 'Add or edit original and repeat TX dates';
                            manageTxBtn.textContent = formattedTxList.length > 0 ? '✎ TX Dates' : '+ Add TX Date';
                            manageTxBtn.onclick = () => window.openManageTxDatesModal(sub);
                            txBadgesWrap.appendChild(manageTxBtn);
                        }
                        txBadgesWrap.style.display = 'inline-flex';
                    } else if (txBadgesWrap) {
                        txBadgesWrap.style.display = 'none';
                    }
                    
                    if (window.auth.isAdmin(loggedInUser) || isAdminView) {
                        editBtn.style.display = 'inline-block';
                        editBtn.onclick = () => {
                            const current = sub.commissionNumber || '';
                            const newVal = prompt("Enter new Commission Number:", current);
                            if (newVal !== null && newVal !== current) {
                                updateCommissionNumber(sub.id, newVal);
                            }
                        };
                    }

                    if (commSensBtn && canManageSensitivity) {
                        commSensBtn.style.display = 'inline-block';
                        commSensBtn.innerHTML = sub.isSensitive ? '🔒 Sensitive' : '🔓 Sensitivity';
                        commSensBtn.style.background = sub.isSensitive ? 'rgba(239, 68, 68, 0.15)' : 'rgba(0, 0, 0, 0.05)';
                        commSensBtn.style.color = sub.isSensitive ? 'var(--danger)' : 'var(--text-main)';
                        commSensBtn.style.borderColor = sub.isSensitive ? 'var(--danger)' : 'var(--border)';
                        commSensBtn.onclick = () => window.openAdminSensitivityModal(sub);
                    }
                }
            }
        }
    }

    function renderPlainTextView(sub) {
        const summaryDiv = document.getElementById('proposalSummary');
        const date = sub.submittedAt ? (sub.submittedAt._seconds ? new Date(sub.submittedAt._seconds * 1000) : new Date(sub.submittedAt)) : new Date();
        const submitterDisplay = (sub.submittedByName && sub.submittedBySurname) ? `${sub.submittedByName} ${sub.submittedBySurname}` : (sub.historicalSubmitterName || sub.submittedByEmail);
        
        const status = sub.status || 'pending';
        let statusLabel = 'Pending';
        let statusClass = 'pending';
        const statusStr = (sub.status || '').toLowerCase();
        const isDelivered = statusStr === 'paid' || statusStr === 'delivered';
        if (isDelivered) {
            statusLabel = 'Delivered';
            statusClass = 'accepted';
        } else if (statusStr === 'accepted') {
            statusLabel = 'Commissioned';
            statusClass = 'accepted';
        } else if (status === 'rejected') {
            statusLabel = 'Rejected';
            statusClass = 'rejected';
        }

        const rawTxList = [];
        if (sub.txDate) rawTxList.push(sub.txDate);
        if (Array.isArray(sub.txDates)) {
            sub.txDates.forEach(d => {
                if (d && !rawTxList.includes(d)) rawTxList.push(d);
            });
        }
        const seenFormattedPlain = new Set();
        const formattedTxList = rawTxList
            .map(d => formatStoryDate(d))
            .filter(f => {
                if (!f || f === '—' || seenFormattedPlain.has(f)) return false;
                seenFormattedPlain.add(f);
                return true;
            });

        const acc = sub.acceptanceDetails || {};
        const deliveryDate = acc.deliveryDate ? formatStoryDate(acc.deliveryDate) : '';
        const rate = acc.rate ? (isNaN(acc.rate) ? acc.rate : `R ${parseFloat(acc.rate).toLocaleString()}`) : '';

        let locationDisplay = '—';
        const rawLocations = sub.locations || sub.location || sub.story_location || sub.location_details || (sub.data && (sub.data.locations || sub.data.location));
        const rawCountry = sub.country || (sub.data && sub.data.country);
        const rawProvince = sub.province || (sub.data && sub.data.province);

        if (Array.isArray(rawLocations) && rawLocations.length > 0) {
            locationDisplay = rawLocations.map(l => {
                if (!l) return null;
                if (typeof l === 'string') return l.trim();
                const parts = [];
                const c = l.country || l.country_name || l.c;
                const p = l.province || l.state || l.p;
                if (c) parts.push(c.toString().trim());
                if (p) parts.push(p.toString().trim());
                return parts.join(' / ');
            }).filter(s => s && s !== '—' && s !== '/').join(', ');
        } else if (rawCountry || rawProvince) {
            const parts = [];
            if (rawCountry && rawCountry !== '—') parts.push(rawCountry.toString().trim());
            if (rawProvince && rawProvince !== '—') parts.push(rawProvince.toString().trim());
            locationDisplay = parts.join(' / ');
        } else if (typeof rawLocations === 'string' && rawLocations !== '—' && rawLocations.trim() !== '') {
            locationDisplay = rawLocations.trim();
        }

        if (!locationDisplay || locationDisplay.trim() === '—' || locationDisplay.trim() === '/' || locationDisplay.trim() === '') {
            locationDisplay = '—';
        }

        // REDACTION FOR RESTRICTED VIEW
        if (sub._isRestrictedView) {
            locationDisplay = '—';
            if (sub.isSensitive) {
                sub.summary = '[REDACTED]';
            }
            sub.details = null;
            sub.extra_budget = 'no';
            sub.caseStudies = [];
        }

        // Process summary links to open in new tab
        if (sub.summary && typeof sub.summary === 'string') {
            sub.summary = sub.summary.replace(/<a /g, '<a target="_blank" rel="noopener noreferrer" ');
        }

        let detailsHtml = '';
        if (sub.details && typeof sub.details === 'object') {
            const d = sub.details;
            const getName = (obj) => {
                if (!obj) return null;
                if (typeof obj === 'string') return obj !== '—' ? obj : null;
                const full = `${obj.name || ''} ${obj.surname || ''}`.trim();
                return full || null;
            };

            const formatArray = (arr) => {
                if (!arr) return null;
                const a = Array.isArray(arr) ? arr : [arr];
                const res = a.filter(item => item).map(item => getName(item)).filter(name => name).join(', ');
                return res || null;
            };

            const fields = [
                { label: 'Presenter(s)', value: formatArray(d.presenter) },
                { label: 'Researcher(s)', value: formatArray(d.researcher) },
                { label: 'Camera(s)', value: formatArray(d.camera) },
                { label: 'Camera Assistant(s)', value: formatArray(d.camera_assistant) },
                { label: 'DOP(s)', value: formatArray(d.dop) },
                { label: 'Sound(s)', value: formatArray(d.sound) },
                { label: 'Offline Editor', value: getName(d.offline_editor) },
                { label: 'Online Editor', value: getName(d.online_editor) },
                { label: 'Audio Final Mix', value: getName(d.audio_final_mix) }
            ];

            const populated = fields.filter(f => f.value && f.value !== '—');
            const additionalCrewList = Array.isArray(d.additionalCrew) ? d.additionalCrew.filter(c => c) : [];
            
            if (populated.length > 0 || additionalCrewList.length > 0) {
                detailsHtml = `
                <div style="margin-bottom: 3rem;">
                    <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.8rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1.5rem; font-weight: 700;">Production Details</h3>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1.5rem; font-size: 0.95rem;">
                        ${populated.map(f => `
                            <div>
                                <span style="color: var(--text-muted); font-size: 0.75rem; display: block; text-transform: uppercase; margin-bottom: 0.2rem;">${f.label}</span>
                                <span style="font-weight: 600;">${f.value}</span>
                            </div>
                        `).join('')}
                        ${additionalCrewList.map(c => `
                            <div>
                                <span style="color: var(--text-muted); font-size: 0.75rem; display: block; text-transform: uppercase; margin-bottom: 0.2rem;">${c.role || 'Crew'}</span>
                                <span style="font-weight: 600;">${c.name || ''} ${c.surname || ''}</span>
                            </div>
                        `).join('')}
                    </div>
                </div>`;
            }
        }

        let budgetHtml = '';
        if (sub.extra_budget === 'yes' && Array.isArray(sub.budgetItems) && sub.budgetItems.length > 0) {
            const validBudgets = sub.budgetItems.filter(b => b);
            if (validBudgets.length > 0) {
                budgetHtml = `
                    <div style="margin-bottom: 3rem;">
                        <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.8rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1rem; font-weight: 700;">Extra Budget Items</h3>
                        <table style="width: 100%; border-collapse: collapse; margin-top: 1rem; font-size: 0.9rem;">
                            <thead>
                                <tr style="border-bottom: 1px solid var(--border);"><th style="text-align: left; padding: 0.75rem 0.5rem;">Item</th><th style="text-align: left; padding: 0.75rem 0.5rem;">Reason</th></tr>
                            </thead>
                            <tbody>
                                ${validBudgets.map(b => `<tr><td style="padding: 0.75rem 0.5rem;">${escapeHtml(b.item || '')}</td><td style="padding: 0.75rem 0.5rem;">${escapeHtml(b.reason || '')}</td></tr>`).join('')}
                            </tbody>
                        </table>
                    </div>
                `;
            }
        }

        let caseStudiesHtml = '';
        if (sub.caseStudies) {
            if (Array.isArray(sub.caseStudies) && sub.caseStudies.length > 0) {
                const validCaseStudies = sub.caseStudies.filter(cs => cs);
                if (validCaseStudies.length > 0) {
                    caseStudiesHtml = `
                        <div style="margin-bottom: 3rem;">
                            <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1rem;">
                                <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.8rem; color: var(--primary); margin: 0; font-weight: 700;">Case Studies</h3>
                                <span style="font-size: 0.7rem; color: #0284c7; background: rgba(2, 132, 199, 0.08); padding: 0.15rem 0.45rem; border-radius: 4px; border: 1px solid rgba(2, 132, 199, 0.2);">🛡️ POPIA Protected</span>
                            </div>
                            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 1rem;">
                                ${validCaseStudies.map(cs => {
                                    const name = typeof cs === 'string' ? cs : `${cs.name || ''} ${cs.surname || ''}`.trim();
                                    const role = (typeof cs === 'object' && cs.role) || 'Case Study';
                                    const isConfidential = typeof cs === 'object' && !!cs.confidential;
                                    const rawPhone = typeof cs === 'object' && cs.phone ? cs.phone.trim() : '';
                                    const rawEmail = typeof cs === 'object' && cs.email ? cs.email.trim() : '';
                                    const maskedP = maskPhone(rawPhone);
                                    const maskedE = maskEmail(rawEmail);
                                    const hasContact = rawPhone || rawEmail;

                                    return `
                                    <div style="padding: 1rem; border: 1px solid var(--border); border-radius: 8px; background: rgba(0,0,0,0.02); display: flex; flex-direction: column; justify-content: space-between;">
                                        <div>
                                            ${isConfidential ? `<div style="display: inline-block; font-size: 0.68rem; font-weight: 800; color: #b91c1c; background: rgba(239, 68, 68, 0.12); padding: 0.15rem 0.45rem; border-radius: 4px; border: 1px solid rgba(239, 68, 68, 0.25); margin-bottom: 0.35rem;">🔒 CONFIDENTIAL SOURCE</div>` : ''}
                                            <div style="font-weight: 700; font-size: 1rem;">${escapeHtml(name)}</div>
                                            <div style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 0.25rem;">${escapeHtml(role)}</div>
                                        </div>
                                        ${hasContact ? `
                                        <div class="contact-card-info" style="margin-top: 0.6rem; padding-top: 0.5rem; border-top: 1px dashed var(--border); font-size: 0.78rem; line-height: 1.45;">
                                            ${rawPhone ? `<div><span style="color: var(--text-muted);">📞 Tel:</span> <span class="contact-val" data-raw="${escapeHtml(rawPhone)}" data-masked="${escapeHtml(maskedP)}">${escapeHtml(maskedP)}</span></div>` : ''}
                                            ${rawEmail ? `<div><span style="color: var(--text-muted);">✉️ Email:</span> <span class="contact-val" data-raw="${escapeHtml(rawEmail)}" data-masked="${escapeHtml(maskedE)}">${escapeHtml(maskedE)}</span></div>` : ''}
                                            <button type="button" class="btn-toggle-contact-reveal" onclick="window.toggleContactReveal(this)" style="background: none; border: none; color: #0284c7; font-size: 0.72rem; cursor: pointer; padding: 2px 0; margin-top: 4px; text-decoration: underline; font-weight: 600;">
                                                👁️ Reveal Details (POPIA)
                                            </button>
                                        </div>` : ''}
                                    </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    `;
                }
            } else if (typeof sub.caseStudies === 'string' && sub.caseStudies.trim().length > 0) {
                caseStudiesHtml = `
                    <div style="margin-bottom: 3rem;">
                        <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.8rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1rem; font-weight: 700;">Case Studies</h3>
                        <div style="padding: 1rem; border: 1px solid var(--border); border-radius: 8px; background: rgba(0,0,0,0.02); font-size: 0.95rem; line-height: 1.5; white-space: pre-wrap;">
                            ${escapeHtml(sub.caseStudies)}
                        </div>
                    </div>
                `;
            }
        }

        let expertsHtml = '';
        if (sub.experts) {
            if (Array.isArray(sub.experts) && sub.experts.length > 0) {
                const validExperts = sub.experts.filter(ex => ex);
                if (validExperts.length > 0) {
                    expertsHtml = `
                        <div style="margin-bottom: 3rem;">
                            <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1rem;">
                                <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.8rem; color: var(--primary); margin: 0; font-weight: 700;">Experts</h3>
                                <span style="font-size: 0.7rem; color: #0284c7; background: rgba(2, 132, 199, 0.08); padding: 0.15rem 0.45rem; border-radius: 4px; border: 1px solid rgba(2, 132, 199, 0.2);">🛡️ POPIA Protected</span>
                            </div>
                            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 1rem;">
                                ${validExperts.map(ex => {
                                    const name = typeof ex === 'string' ? ex : `${ex.name || ''} ${ex.surname || ''}`.trim();
                                    const role = (typeof ex === 'object' && ex.role) || 'Expert';
                                    const rawPhone = typeof ex === 'object' && ex.phone ? ex.phone.trim() : '';
                                    const rawEmail = typeof ex === 'object' && ex.email ? ex.email.trim() : '';
                                    const maskedP = maskPhone(rawPhone);
                                    const maskedE = maskEmail(rawEmail);
                                    const hasContact = rawPhone || rawEmail;

                                    return `
                                    <div style="padding: 1rem; border: 1px solid var(--border); border-radius: 8px; background: rgba(0,0,0,0.02); display: flex; flex-direction: column; justify-content: space-between;">
                                        <div>
                                            <div style="font-weight: 700; font-size: 1rem;">${escapeHtml(name)}</div>
                                            <div style="font-size: 0.8rem; color: var(--text-muted); margin-bottom: 0.25rem;">${escapeHtml(role)}</div>
                                        </div>
                                        ${hasContact ? `
                                        <div class="contact-card-info" style="margin-top: 0.6rem; padding-top: 0.5rem; border-top: 1px dashed var(--border); font-size: 0.78rem; line-height: 1.45;">
                                            ${rawPhone ? `<div><span style="color: var(--text-muted);">📞 Tel:</span> <span class="contact-val" data-raw="${escapeHtml(rawPhone)}" data-masked="${escapeHtml(maskedP)}">${escapeHtml(maskedP)}</span></div>` : ''}
                                            ${rawEmail ? `<div><span style="color: var(--text-muted);">✉️ Email:</span> <span class="contact-val" data-raw="${escapeHtml(rawEmail)}" data-masked="${escapeHtml(maskedE)}">${escapeHtml(maskedE)}</span></div>` : ''}
                                            <button type="button" class="btn-toggle-contact-reveal" onclick="window.toggleContactReveal(this)" style="background: none; border: none; color: #0284c7; font-size: 0.72rem; cursor: pointer; padding: 2px 0; margin-top: 4px; text-decoration: underline; font-weight: 600;">
                                                👁️ Reveal Details (POPIA)
                                            </button>
                                        </div>` : ''}
                                    </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    `;
                }
            } else if (typeof sub.experts === 'string' && sub.experts.trim().length > 0) {
                expertsHtml = `
                    <div style="margin-bottom: 3rem;">
                        <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.8rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1rem; font-weight: 700;">Experts</h3>
                        <div style="padding: 1rem; border: 1px solid var(--border); border-radius: 8px; background: rgba(0,0,0,0.02); font-size: 0.95rem; line-height: 1.5; white-space: pre-wrap;">
                            ${escapeHtml(sub.experts)}
                        </div>
                    </div>
                `;
            }
        }

        let additionalInfoHtml = '';
        if (!sub._isRestrictedView) {
            additionalInfoHtml = `
            <div style="margin-bottom: 3rem;">
                <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.8rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1rem; font-weight: 700;">Additional Info</h3>
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1.5rem;">
                    <div>
                        <span style="color: var(--text-muted); font-size: 0.75rem; display: block; text-transform: uppercase; margin-bottom: 0.2rem;">Third Party Footage</span>
                        <span style="font-weight: 600;">${String(sub.third_party || '').toLowerCase() === 'yes' ? '✅ Yes' : '❌ No'}</span>
                    </div>
                    <div>
                        <span style="color: var(--text-muted); font-size: 0.75rem; display: block; text-transform: uppercase; margin-bottom: 0.2rem;">Hidden Camera</span>
                        <span style="font-weight: 600;">${String(sub.hidden_camera || '').toLowerCase() === 'yes' ? '✅ Yes' : '❌ No'}</span>
                    </div>
                    <div>
                        <span style="color: var(--text-muted); font-size: 0.75rem; display: block; text-transform: uppercase; margin-bottom: 0.2rem;">Legal Required</span>
                        <span style="font-weight: 600;">${String(sub.legal_req || '').toLowerCase() === 'yes' ? '✅ Yes' : '❌ No'}</span>
                    </div>
                </div>
            </div>
        `;
        }
        
        if (sub._isRestrictedView) {
            detailsHtml = '';
            budgetHtml = '';
            caseStudiesHtml = '';
            additionalInfoHtml = ''; 
        }

        summaryDiv.innerHTML = `
            <div style="max-width: 900px; margin: 0 auto; padding: 3rem; background: var(--bg-card); border: 1px solid var(--border); border-radius: 12px; box-shadow: var(--shadow-lg); color: var(--text-main); font-family: 'Inter', sans-serif;">
                <div style="border-bottom: 2px solid var(--primary); padding-bottom: 1.5rem; margin-bottom: 2.5rem; display: flex; justify-content: space-between; align-items: flex-start;">
                    <div>
                        <h1 style="font-size: 2.25rem; margin: 0; color: var(--text-main); line-height: 1.2;">${sub.story_title}</h1>
                        <p style="margin: 0.75rem 0 0 0; color: var(--text-muted); font-size: 0.9rem;">
                            Submitted by <b style="color: var(--primary);">${submitterDisplay}</b> on ${date.toLocaleDateString()}
                        </p>
                    </div>
                    <div style="text-align: right; display: flex; flex-direction: column; align-items: flex-end; gap: 0.75rem;">
                        <span class="status-badge-modern ${statusClass}" style="padding: 0.5rem 1rem; font-size: 0.8rem; font-weight: 700;">${statusLabel.toUpperCase()}</span>
                        ${(sub.commissionNumber && !sub._isRestrictedView) ? `
                    <div style="text-align: right;">
                        <div style="font-size: 0.7rem; font-weight: 800; color: ${sub.commissionNumber.toString().startsWith('CB') ? '#f59e0b' : 'var(--primary)'}; letter-spacing: 0.1em; text-transform: uppercase; margin-bottom: 0.25rem;">Commission Number</div>
                        <div style="background: ${sub.commissionNumber.toString().startsWith('CB') ? 'rgba(245, 158, 11, 0.1)' : 'rgba(0, 143, 190, 0.1)'}; border: 2px solid ${sub.commissionNumber.toString().startsWith('CB') ? '#f59e0b' : 'var(--primary)'}; color: ${sub.commissionNumber.toString().startsWith('CB') ? '#f59e0b' : 'var(--primary)'}; padding: 0.75rem 1.5rem; border-radius: 12px; font-weight: 900; font-size: 1.75rem; display: inline-block;">
                            #${sub.commissionNumber}
                        </div>
                    </div>
                ` : ''}

                    </div>
                </div>

                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1.5rem; margin-bottom: 3rem; background: rgba(0,0,0,0.02); padding: 1.5rem; border-radius: 8px; border: 1px solid var(--border);">
                    <div><span style="color: var(--text-muted); font-size: 0.7rem; display: block; text-transform: uppercase; letter-spacing: 0.05em;">Location</span><span style="font-weight: 700;">${locationDisplay}</span></div>
                    ${acc.duration ? `<div><span style="color: var(--text-muted); font-size: 0.7rem; display: block; text-transform: uppercase; letter-spacing: 0.05em;">Duration</span><span style="font-weight: 700;">${acc.duration}</span></div>` : ''}
                    ${(deliveryDate && !sub._isRestrictedView) ? `<div><span style="color: var(--text-muted); font-size: 0.7rem; display: block; text-transform: uppercase; letter-spacing: 0.05em;">Delivery Date</span><span style="font-weight: 700;">${deliveryDate}</span></div>` : ''}

                    ${((isAdminView || (loggedInUser && (isAdmin(loggedInUser) || isSuperAdmin(loggedInUser) || isEditorialProduction(loggedInUser)))) && !sub._isRestrictedView) ? `
                    <div>
                        <span style="color: var(--text-muted); font-size: 0.7rem; display: block; text-transform: uppercase; letter-spacing: 0.05em;">Sensitivity</span>
                        <span style="font-weight: 700; display: inline-flex; align-items: center; gap: 0.35rem;">
                            ${sub.isSensitive ? '<span style="color: var(--danger);">🔒 Sensitive</span>' : '<span style="color: #10b981;">🔓 Standard</span>'}
                            <a href="#" onclick="event.preventDefault(); window.openAdminSensitivityModal();" style="font-size: 0.75rem; color: var(--primary); text-decoration: underline; margin-left: 0.25rem;">(Change)</a>
                        </span>
                    </div>` : ''}
                </div>
                
                <!-- Edit Proposal button moved to top header -->

                ${sub.one_liner ? `
                <div style="margin-bottom: 3rem;">
                    <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.8rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1rem; font-weight: 700;">One Liner</h3>
                    <p style="font-size: 1.4rem; font-style: italic; color: var(--text-main); font-weight: 400; line-height: 1.4;">"${sub.one_liner}"</p>
                </div>` : ''}

                ${sub.summary ? `
                <div style="margin-bottom: 3rem;">
                    <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.8rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1rem; font-weight: 700;">Story Summary</h3>
                    <div class="story-summary-content" style="color: var(--text-main); line-height: 1.6; font-size: 1.05rem; text-align: left; font-family: inherit;">${sub.summary}</div>
                </div>` : ''}

                ${detailsHtml}
                ${budgetHtml}
                ${caseStudiesHtml}
                ${expertsHtml}
                ${additionalInfoHtml}
                <div style="margin-top: 5rem; padding-top: 2.5rem; border-top: 1px solid var(--border); text-align: center;" class="no-print">
                    <p style="margin-top: 0;"><a href="index.html" style="color: var(--text-muted); font-size: 0.9rem; text-decoration: none; display: inline-flex; align-items: center; gap: 0.5rem;">← ${sub._isRestrictedView ? 'Back to Home Page' : 'Back to Dashboard'}</a></p>
                </div>
            </div>
        `;
    }

    function renderProposalReport(sub) {
        // Use the beautiful themed summary for both Text View and Admin Review
        if (urlParams.get('view') === 'text' || urlParams.get('view') === 'admin' || urlParams.get('view') === 'preview') {
            return renderPlainTextView(sub);
        }
        const summaryDiv = document.getElementById('proposalSummary');
        
        // --- COMMISSION DETAILS CARD ---
        let commissionDetailsHtml = '';
        if (sub.status === 'accepted' || sub.status === 'paid') {
            const acc = sub.acceptanceDetails || {};
            const formattedDate = formatStoryDate(acc.deliveryDate);
            
            let formattedRate = '—';
            if (acc.rate) {
                const numRate = parseFloat(acc.rate);
                formattedRate = isNaN(numRate) ? acc.rate : `R ${numRate.toLocaleString(undefined, { minimumFractionDigits: 2 })}`;
            }

            // Safer date formatting for Accepted At
            let acceptedAtHtml = '';
            if (sub.acceptedAt) {
                const dateStr = formatStoryDate(sub.acceptedAt);
                if (dateStr !== '—') {
                    acceptedAtHtml = `<span>Date: <b>${dateStr}</b></span>`;
                }
            }
            
            commissionDetailsHtml = `
                <div class="commission-summary-square" style="background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-md); overflow: hidden; box-shadow: var(--shadow-sm); margin-bottom: 2.5rem;">
                    <div style="background: rgba(0, 143, 190, 0.05); border-bottom: 1px solid var(--border); padding: 1rem 1.5rem; display: flex; justify-content: space-between; align-items: center;">
                        <span style="font-weight: 700; color: var(--primary); font-size: 0.9rem; text-transform: uppercase; letter-spacing: 0.05em;">Commission Details</span>
                        <span class="status-badge success" style="font-size: 0.7rem;">COMMISSIONED</span>
                    </div>
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 1rem; padding: 1.5rem;">
                        <div class="comm-data-item">
                            <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem;">Duration</div>
                            <div style="font-size: 1.1rem; font-weight: 700; color: var(--text-main);">${acc.duration || 'â€”'}</div>
                        </div>
                        <div class="comm-data-item">
                            <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem;">Delivery Date</div>
                            <div style="font-size: 1.1rem; font-weight: 700; color: var(--text-main);">${formattedDate}</div>
                        </div>
                        <div class="comm-data-item">
                            <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem;">Agreed Rate</div>
                            <div style="font-size: 1.1rem; font-weight: 700; color: var(--text-main);">${formattedRate}</div>
                        </div>
                        <div class="comm-data-item">
                            <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem;">Contract Agreement</div>
                            <div style="font-size: 1.1rem; font-weight: 700; color: ${acc.contractAccepted ? 'var(--success)' : 'var(--danger)'};">
                                ${acc.contractAccepted ? 'âœ… Accepted' : 'âŒ Pending'}
                            </div>
                        </div>
                        ${(isDelivered && formattedTxList.length > 0) ? `
                        <div class="comm-data-item">
                            <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem;">${formattedTxList.length > 1 ? 'TX Dates' : 'TX Date'}</div>
                            <div style="display: flex; flex-direction: column; gap: 0.3rem;">
                                ${formattedTxList.map((fDate, idx) => `
                                    <div style="font-size: ${idx === 0 ? '1.05rem' : '0.92rem'}; font-weight: ${idx === 0 ? '700' : '600'};">
                                        <a href="#" onclick="event.preventDefault(); window.openEpisodeModal('${fDate}')" style="color: #f97316; text-decoration: underline; cursor: pointer;">
                                            ${idx === 0 ? '📺' : '🔁'} ${fDate}${idx > 0 ? ' <span style="font-size: 0.75rem; color: var(--text-muted); text-decoration: none;">(Repeat)</span>' : ''}
                                        </a>
                                    </div>
                                `).join('')}
                            </div>
                        </div>
                        ` : ''}
                        
                    </div>
                    ${(acc.acceptedBy || isAdminView) ? `
                        <div style="padding: 0.75rem 1.5rem; background: var(--bg-light); border-top: 1px solid var(--border); font-size: 0.7rem; color: var(--text-muted); display: flex; justify-content: space-between; align-items: center;">
                            <div>
                                ${acc.acceptedBy ? `<span>Accepted By: <b>${acc.acceptedBy}</b></span>` : ''}
                                ${acceptedAtHtml ? `<span style="margin-left: 1rem;">${acceptedAtHtml}</span>` : ''}
                            </div>
                            ${isAdminView ? `
                                <button onclick="window.openPModal('${sub.id}', ${JSON.stringify(sub.acceptanceDetails).replace(/"/g, '&quot;')})" class="btn-soft btn-soft-primary" style="padding: 0.4rem 0.8rem; font-size: 0.7rem; cursor: pointer; border-radius: 4px; border: 1px solid var(--primary); font-weight: 600;">
                                    âš™ï¸ Update Production Details
                                </button>
                            ` : ''}
                        </div>
                    ` : ''}
                </div>
            `;
        }

        let budgetHtml = '';
        if (sub.extra_budget === 'yes' && Array.isArray(sub.budgetItems) && sub.budgetItems.length > 0) {
            const validBudgets = sub.budgetItems.filter(b => b);
            if (validBudgets.length > 0) {
                budgetHtml = `
                    <div class="report-section">
                        <div class="report-section-title"><span>💰</span> Extra Budget Items</div>
                        <table class="report-table">
                            <thead>
                                <tr><th>Item</th><th>Reason</th></tr>
                            </thead>
                            <tbody>
                                ${validBudgets.map(b => `<tr><td>${escapeHtml(b.item || '')}</td><td>${escapeHtml(b.reason || '')}</td></tr>`).join('')}
                            </tbody>
                        </table>
                    </div>
                `;
            }
        }

        let caseStudiesHtml = '';
        if (sub.caseStudies) {
            if (Array.isArray(sub.caseStudies) && sub.caseStudies.length > 0) {
                const validCaseStudies = sub.caseStudies.filter(cs => cs);
                if (validCaseStudies.length > 0) {
                    caseStudiesHtml = `
                        <div class="report-section">
                            <div class="report-section-title" style="display: flex; align-items: center; justify-content: space-between;">
                                <span>👥 Case Studies</span>
                                <span style="font-size: 0.7rem; font-weight: 600; color: #0284c7; background: rgba(2, 132, 199, 0.08); padding: 0.15rem 0.45rem; border-radius: 4px; border: 1px solid rgba(2, 132, 199, 0.2);">🛡️ POPIA Protected</span>
                            </div>
                            <div class="report-grid">
                                ${validCaseStudies.map(cs => {
                                    const name = typeof cs === 'string' ? cs : `${cs.name || ''} ${cs.surname || ''}`.trim();
                                    const role = (typeof cs === 'object' && cs.role) || 'Case Study';
                                    const isConfidential = typeof cs === 'object' && !!cs.confidential;
                                    const rawPhone = typeof cs === 'object' && cs.phone ? cs.phone.trim() : '';
                                    const rawEmail = typeof cs === 'object' && cs.email ? cs.email.trim() : '';
                                    const maskedP = maskPhone(rawPhone);
                                    const maskedE = maskEmail(rawEmail);
                                    const hasContact = rawPhone || rawEmail;

                                    return `
                                    <div class="profile-card" style="display: flex; flex-direction: column; justify-content: space-between;">
                                        <div>
                                            ${isConfidential ? `<div style="font-size: 0.65rem; font-weight: 800; color: #b91c1c; background: rgba(239, 68, 68, 0.12); padding: 0.1rem 0.4rem; border-radius: 4px; width: fit-content; margin-bottom: 0.25rem;">🔒 CONFIDENTIAL</div>` : ''}
                                            <span class="profile-name">${escapeHtml(name)}</span>
                                            <span class="profile-role">${escapeHtml(role)}</span>
                                        </div>
                                        ${hasContact ? `
                                        <div class="contact-card-info" style="margin-top: 0.5rem; padding-top: 0.4rem; border-top: 1px dashed var(--border); font-size: 0.75rem; line-height: 1.4;">
                                            ${rawPhone ? `<div>📞 <span class="contact-val" data-raw="${escapeHtml(rawPhone)}" data-masked="${escapeHtml(maskedP)}">${escapeHtml(maskedP)}</span></div>` : ''}
                                            ${rawEmail ? `<div>✉️ <span class="contact-val" data-raw="${escapeHtml(rawEmail)}" data-masked="${escapeHtml(maskedE)}">${escapeHtml(maskedE)}</span></div>` : ''}
                                            <button type="button" class="btn-toggle-contact-reveal" onclick="window.toggleContactReveal(this)" style="background: none; border: none; color: #0284c7; font-size: 0.68rem; cursor: pointer; padding: 2px 0; margin-top: 3px; text-decoration: underline; font-weight: 600;">
                                                👁️ Reveal (POPIA)
                                            </button>
                                        </div>` : ''}
                                    </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    `;
                }
            } else if (typeof sub.caseStudies === 'string' && sub.caseStudies.trim().length > 0) {
                caseStudiesHtml = `
                    <div class="report-section">
                        <div class="report-section-title"><span>👥</span> Case Studies</div>
                        <div style="padding: 1rem; background: var(--bg-hover, rgba(0,0,0,0.02)); border: 1px solid var(--border); border-radius: 8px; font-size: 0.95rem; line-height: 1.5; white-space: pre-wrap;">
                            ${escapeHtml(sub.caseStudies)}
                        </div>
                    </div>
                `;
            }
        }

        let expertsHtml = '';
        if (sub.experts) {
            if (Array.isArray(sub.experts) && sub.experts.length > 0) {
                const validExperts = sub.experts.filter(ex => ex);
                if (validExperts.length > 0) {
                    expertsHtml = `
                        <div class="report-section">
                            <div class="report-section-title" style="display: flex; align-items: center; justify-content: space-between;">
                                <span>🎓 Experts</span>
                                <span style="font-size: 0.7rem; font-weight: 600; color: #0284c7; background: rgba(2, 132, 199, 0.08); padding: 0.15rem 0.45rem; border-radius: 4px; border: 1px solid rgba(2, 132, 199, 0.2);">🛡️ POPIA Protected</span>
                            </div>
                            <div class="report-grid">
                                ${validExperts.map(ex => {
                                    const name = typeof ex === 'string' ? ex : `${ex.name || ''} ${ex.surname || ''}`.trim();
                                    const role = (typeof ex === 'object' && ex.role) || 'Expert';
                                    const rawPhone = typeof ex === 'object' && ex.phone ? ex.phone.trim() : '';
                                    const rawEmail = typeof ex === 'object' && ex.email ? ex.email.trim() : '';
                                    const maskedP = maskPhone(rawPhone);
                                    const maskedE = maskEmail(rawEmail);
                                    const hasContact = rawPhone || rawEmail;

                                    return `
                                    <div class="profile-card" style="display: flex; flex-direction: column; justify-content: space-between;">
                                        <div>
                                            <span class="profile-name">${escapeHtml(name)}</span>
                                            <span class="profile-role">${escapeHtml(role)}</span>
                                        </div>
                                        ${hasContact ? `
                                        <div class="contact-card-info" style="margin-top: 0.5rem; padding-top: 0.4rem; border-top: 1px dashed var(--border); font-size: 0.75rem; line-height: 1.4;">
                                            ${rawPhone ? `<div>📞 <span class="contact-val" data-raw="${escapeHtml(rawPhone)}" data-masked="${escapeHtml(maskedP)}">${escapeHtml(maskedP)}</span></div>` : ''}
                                            ${rawEmail ? `<div>✉️ <span class="contact-val" data-raw="${escapeHtml(rawEmail)}" data-masked="${escapeHtml(maskedE)}">${escapeHtml(maskedE)}</span></div>` : ''}
                                            <button type="button" class="btn-toggle-contact-reveal" onclick="window.toggleContactReveal(this)" style="background: none; border: none; color: #0284c7; font-size: 0.68rem; cursor: pointer; padding: 2px 0; margin-top: 3px; text-decoration: underline; font-weight: 600;">
                                                👁️ Reveal (POPIA)
                                            </button>
                                        </div>` : ''}
                                    </div>
                                    `;
                                }).join('')}
                            </div>
                        </div>
                    `;
                }
            } else if (typeof sub.experts === 'string' && sub.experts.trim().length > 0) {
                expertsHtml = `
                    <div class="report-section">
                        <div class="report-section-title"><span>🎓</span> Experts</div>
                        <div style="padding: 1rem; background: var(--bg-hover, rgba(0,0,0,0.02)); border: 1px solid var(--border); border-radius: 8px; font-size: 0.95rem; line-height: 1.5; white-space: pre-wrap;">
                            ${escapeHtml(sub.experts)}
                        </div>
                    </div>
                `;
            }
        }

        let insertDetailsHtml = '';
        if (sub.details) {
            const getFullName = (obj) => {
                if (typeof obj === 'object' && obj !== null) {
                    const str = `${obj.name || ''} ${obj.surname || ''}`.trim();
                    return str || '';
                }
                return (obj || '').toString().trim();
            };
            const formatArray = (arr) => {
                if (!arr) return '';
                const a = Array.isArray(arr) ? arr : [arr];
                const res = a.map(item => getFullName(item)).filter(name => name && name !== '—').join(', ');
                return res || '';
            };

            const hasData = sub.details.presenter || 
                            formatArray(sub.details.researcher) || 
                            formatArray(sub.details.camera) || 
                            getFullName(sub.details.dop) ||
                            getFullName(sub.details.sound) ||
                            getFullName(sub.details.offline_editor);

            if (hasData) {
                insertDetailsHtml = `
                    <div class="report-section" style="margin-top: 2rem;">
                        <div class="report-section-title"><span>🎬</span> Insert Details</div>
                        <div class="report-meta" style="grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));">
                            <div class="meta-item"><span class="meta-label">Presenter</span><span class="meta-value">${sub.details.presenter || '—'}</span></div>
                            <div class="meta-item"><span class="meta-label">Researcher(s)</span><span class="meta-value">${formatArray(sub.details.researcher) || '—'}</span></div>
                            <div class="meta-item"><span class="meta-label">Camera(s)</span><span class="meta-value">${formatArray(sub.details.camera) || '—'}</span></div>
                            <div class="meta-item"><span class="meta-label">DOP</span><span class="meta-value">${getFullName(sub.details.dop) || '—'}</span></div>
                            <div class="meta-item"><span class="meta-label">Sound</span><span class="meta-value">${getFullName(sub.details.sound) || '—'}</span></div>
                            <div class="meta-item"><span class="meta-label">Offline Editor</span><span class="meta-value">${getFullName(sub.details.offline_editor) || '—'}</span></div>
                            <div class="meta-item"><span class="meta-label">Online Editor</span><span class="meta-value">${getFullName(sub.details.online_editor) || '—'}</span></div>
                            <div class="meta-item"><span class="meta-label">Audio Final Mix</span><span class="meta-value">${getFullName(sub.details.audio_final_mix) || '—'}</span></div>
                            <div class="meta-item"><span class="meta-label">Additional Crew</span><span class="meta-value">${(Array.isArray(sub.details.additionalCrew) && sub.details.additionalCrew.length > 0) ? sub.details.additionalCrew.map(c => `${c.name || ''} ${c.surname || ''} (${c.role || ''})`.trim()).join(', ') : '—'}</span></div>
                        </div>
                    </div>
                `;
            }
        }


        const date = sub.submittedAt ? (sub.submittedAt._seconds ? new Date(sub.submittedAt._seconds * 1000) : new Date(sub.submittedAt)) : new Date();
        const submitterDisplay = (sub.submittedByName && sub.submittedBySurname) ? `${sub.submittedByName} ${sub.submittedBySurname}` : (sub.historicalSubmitterName || sub.submittedByEmail);

        summaryDiv.innerHTML = `
            <div class="report-header" style="text-align: left; display: flex; justify-content: space-between; align-items: flex-start; gap: 2rem; margin-bottom: 2rem;">
                <div style="flex: 1;">
                    <h2 style="font-size: 2.25rem; margin-bottom: 0.5rem; color: var(--text-main); text-align: left; line-height: 1.1;">${sub.story_title}</h2>
                    <div class="breadcrumb" style="margin-top: 0; color: var(--text-muted); font-size: 0.85rem; text-align: left;">
                        Submitted by <strong style="color: var(--primary);">${submitterDisplay}</strong> on ${date.toLocaleDateString()} at ${date.toLocaleTimeString()}
                    </div>
                </div>
                ${sub.commissionNumber ? `
                    <div style="text-align: right;">
                        <div style="font-size: 0.7rem; font-weight: 800; color: var(--primary); letter-spacing: 0.1em; text-transform: uppercase; margin-bottom: 0.25rem;">Commission Number</div>
                        <div style="background: rgba(0, 143, 190, 0.1); border: 2px solid var(--primary); color: var(--primary); padding: 0.75rem 1.5rem; border-radius: 12px; font-weight: 900; font-size: 1.75rem; display: inline-block;">
                            #${sub.commissionNumber}
                        </div>
                    </div>
                ` : ''}
            </div>

            ${commissionDetailsHtml}

            <div class="report-meta">
                <div class="meta-item">
                    <span class="meta-label">Location</span>
                    <span class="meta-value">${(Array.isArray(sub.locations) && sub.locations.length > 0) ? sub.locations.map(l => `${l.country || ''}${l.province ? ` / ${l.province}` : ''}`).join(', ') : `${sub.country || '—'} / ${sub.province || '—'}`}</span>
                </div>
                <div class="meta-item">
                    <span class="meta-label">Third Party Footage</span>
                    <span class="meta-value">${String(sub.third_party || '').toLowerCase() === 'yes' ? '✅ Yes' : '❌ No'}</span>
                </div>
                <div class="meta-item">
                    <span class="meta-label">Hidden Camera</span>
                    <span class="meta-value">${String(sub.hidden_camera || '').toLowerCase() === 'yes' ? '✅ Yes' : '❌ No'}</span>
                </div>
                <div class="meta-item">
                    <span class="meta-label">Legal Required</span>
                    <span class="meta-value">${String(sub.legal_req || '').toLowerCase() === 'yes' ? '✅ Yes' : '❌ No'}</span>
                </div>
            </div>

            <div style="margin-bottom: 3.5rem; text-align: center;" class="no-print">
                ${sub._isRestrictedView ? '' : `<a href="proposal.html?id=${sub.id}" class="submit-btn" style="text-decoration: none; display: inline-flex; align-items: center; justify-content: center; padding: 0.9rem 3rem; font-weight: 700; border-radius: 50px; font-size: 1rem; box-shadow: var(--shadow-md);">Edit Proposal</a>`}
            </div>

            <div class="report-section">
                <div class="report-section-title"><span>ðŸ“ </span> One Liner</div>
                <div class="one-liner-callout">
                    "${sub.one_liner}"
                </div>
            </div>

            <div class="report-section">
                <div class="report-section-title"><span>ðŸ“–</span> Story Summary</div>
                <div class="report-text-block" style="line-height: 1.8; white-space: pre-wrap;">${sub.summary}</div>
            </div>

            ${budgetHtml}
            ${caseStudiesHtml}
            ${expertsHtml}
            ${insertDetailsHtml}
            <div id="footageDeclarationPlaceholder"></div>

            ${(isPreviewView && !isAdminView) ? `
                <div class="report-section no-print" style="margin-top: 4rem; padding-top: 2rem; border-top: 1px solid var(--border); display: flex; gap: 1.5rem; justify-content: center;">
                    ${sub.status !== 'accepted' ? `<button type="button" class="btn-soft btn-soft-danger" style="padding: 0.75rem 2rem; font-size: 1rem; min-width: 180px;" onclick="window.handleDelete('${sub.id}', '${(sub.story_title || 'Untitled').replace(/'/g, "\\'")}')">Delete Draft</button>` : ''}
                </div>
            ` : ''}

            ${((isAdminView || (isPreviewView && window.auth.isAdmin(loggedInUser))) && sub.status !== 'accepted' && sub.status !== 'paid') ? `
                <div class="report-section no-print" style="margin-top: 6rem; padding: 3rem; background: var(--bg-card); border-radius: var(--radius-lg); border: 2px solid var(--primary); box-shadow: var(--shadow-lg); text-align: center;">
                    <h3 style="margin-bottom: 2rem; color: var(--primary); letter-spacing: 0.1rem; font-weight: 800; font-size: 1rem; text-transform: uppercase;">ADMIN REVIEW ACTION REQUIRED</h3>
                    <div style="display: flex; gap: 1.5rem; justify-content: center; width: 100%; max-width: 900px; margin: 0 auto;">
                        <button type="button" class="submit-btn" style="flex: 1; padding: 1.5rem; font-size: 1.25rem; font-weight: 800; cursor: pointer; background: var(--success); border: none; text-transform: uppercase; letter-spacing: 0.05em;" onclick="window.openPModal('${sub.id}', ${JSON.stringify(sub.acceptanceDetails || {}).replace(/"/g, '&quot;')})">ACCEPT PROPOSAL</button>
                        <button type="button" class="btn-soft btn-soft-danger" style="flex: 1; padding: 1.5rem; font-size: 1.25rem; font-weight: 800; cursor: pointer; border: 2px solid var(--danger); text-transform: uppercase; letter-spacing: 0.05em; color: var(--danger) !important;" onclick="window.handleAdminAction('${sub.id}', 'reject')">REJECT PROPOSAL</button>
                    </div>
                </div>
            ` : ''}
        `;
    }

    window.handleDelete = async (id, title) => {
        if (!confirm(`Are you sure you want to permanently delete "${title}"?`)) return;
        loadingOverlay.classList.add('active');
        try {
            const token = await window.auth.getIdToken();
            const response = await fetch('/api/delete-proposal', {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ id })
            });
            const result = await response.json();
            if (result.success) {
                alert(`"${title}" deleted successfully.`);
                window.location.href = 'index.html';
            } else {
                throw new Error(result.error);
            }
        } catch (err) {
            alert("Delete failed: " + err.message);
        } finally {
            loadingOverlay.classList.remove('active');
        }
    };

    window.handleAdminAction = handleAdminAction;
    async function handleAdminAction(id, action, metadata = null) {
        if (!metadata && !confirm(`Are you sure you want to ${action} this proposal?`)) return;
        
        const manualCommEl = document.getElementById('manualCommissionNumber');
        const manualComm = manualCommEl ? manualCommEl.value.trim() : '';

        loadingOverlay.classList.add('active');
        try {
            const token = await window.auth.getIdToken();
            const response = await fetch('/api/admin/handle-proposal', {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}` 
                },
                body: JSON.stringify({ 
                    id, 
                    action,
                    manualCommissionNumber: manualComm || null,
                    ...metadata
                })
            });
            const result = await response.json();
            if (result.success) {
                alert(`Proposal ${action}ed successfully!${result.commissionNumber ? ` (Comm #${result.commissionNumber})` : ''}`);
                window.location.href = 'admin_dashboard.html';
            } else {
                throw new Error(result.error);
            }
        } catch (err) {
            alert("Action failed: " + err.message);
        } finally {
            loadingOverlay.classList.remove('active');
        }
    }

    // --- STORY SENSITIVITY MODAL (ADMIN / EDITORIAL) ---
    window.openAdminSensitivityModal = openAdminSensitivityModal;
    function openAdminSensitivityModal(subData) {
        const sub = subData || window.currentProposal;
        if (!sub) return;

        const modal = document.getElementById('adminSensitivityModal');
        const isSensCheckbox = document.getElementById('adminSensIsSensitive');
        const reviewerWrapper = document.getElementById('adminSensReviewerWrapper');
        const reviewerList = document.getElementById('adminSensReviewerList');
        const idInput = document.getElementById('adminSensProposalId');

        if (!modal) return;

        idInput.value = sub.id;
        isSensCheckbox.checked = sub.isSensitive === true;
        if (isSensCheckbox.checked) {
            reviewerWrapper.classList.remove('hidden');
        } else {
            reviewerWrapper.classList.add('hidden');
        }

        // Load reviewers
        reviewerList.innerHTML = '<p style="font-size: 0.8rem; color: var(--text-muted);">Loading reviewers...</p>';
        fetchWithAuth('/api/list-reviewers')
            .then(res => res.json())
            .then(data => {
                if (data.success && data.reviewers) {
                    const currentUids = sub.permittedUids || [];
                    reviewerList.innerHTML = data.reviewers.map(r => `
                        <label style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem; padding: 0.4rem 0.6rem; background: var(--bg-card); border: 1px solid var(--border); border-radius: 4px; cursor: pointer;">
                            <input type="checkbox" name="adminSensPermittedReviewers" value="${r.uid}" ${currentUids.includes(r.uid) ? 'checked' : ''}>
                            <span>${r.name} ${r.surname}</span>
                        </label>
                    `).join('');
                } else {
                    reviewerList.innerHTML = '<p style="color: var(--danger); font-size: 0.8rem;">Failed to load reviewers.</p>';
                }
            })
            .catch(err => {
                reviewerList.innerHTML = `<p style="color: var(--danger); font-size: 0.8rem;">Error: ${err.message}</p>`;
            });

        isSensCheckbox.onchange = () => {
            if (isSensCheckbox.checked) {
                reviewerWrapper.classList.remove('hidden');
            } else {
                reviewerWrapper.classList.add('hidden');
            }
        };

        modal.classList.add('active');
    }

    const adminSensForm = document.getElementById('adminSensitivityForm');
    if (adminSensForm) {
        adminSensForm.onsubmit = async (e) => {
            e.preventDefault();
            const id = document.getElementById('adminSensProposalId').value;
            const isSensitive = document.getElementById('adminSensIsSensitive').checked;
            const permittedUids = Array.from(document.querySelectorAll('input[name="adminSensPermittedReviewers"]:checked')).map(cb => cb.value);

            const modal = document.getElementById('adminSensitivityModal');
            try {
                const response = await fetchWithAuth('/api/admin/handle-proposal', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        id,
                        action: 'update-sensitivity',
                        isSensitive,
                        permittedUids
                    })
                });
                const res = await response.json();
                if (res.success) {
                    modal.classList.remove('active');
                    if (window.currentProposal) {
                        window.currentProposal.isSensitive = res.isSensitive;
                        window.currentProposal.permittedUids = res.permittedUids;
                    }
                    alert(`Proposal sensitivity updated to: ${res.isSensitive ? 'Sensitive (Restricted)' : 'Standard (Not Sensitive)'}`);
                    window.location.reload();
                } else {
                    throw new Error(res.error || 'Failed to update sensitivity.');
                }
            } catch (err) {
                alert("Error: " + err.message);
            }
        };
    }

    const sensClose = document.getElementById('adminSensModalCloseBtn');
    const sensCancel = document.getElementById('adminSensModalCancelBtn');
    if (sensClose) sensClose.onclick = () => document.getElementById('adminSensitivityModal')?.classList.remove('active');
    if (sensCancel) sensCancel.onclick = () => document.getElementById('adminSensitivityModal')?.classList.remove('active');

    // --- COMMISSION MODAL (pModal) ---
    window.openPModal = openPModal;
    function openPModal(id, existingData) {
        document.getElementById('pModalProposalId').value = id;
        // Default delivery date = today + 14 days
        const future = new Date();
        future.setDate(future.getDate() + 14);
        const futureStr = future.toISOString().split('T')[0];
        document.getElementById('pModalDeliveryDate').value = (existingData && existingData.deliveryDate) ? existingData.deliveryDate : futureStr;
        document.getElementById('pModalDuration').value = (existingData && existingData.duration) ? existingData.duration : '05:00';
        document.getElementById('pModalRate').value = (existingData && existingData.rate) ? existingData.rate : '';
        document.getElementById('pModalCommNum').value = '';
        document.getElementById('pModalContract').checked = !!(existingData && existingData.contractAccepted);
        
        // Reset Live Studio Interview details
        const seasonInput = document.getElementById('pModalSeasonNum');
        if (seasonInput) seasonInput.value = '';
        const episodeInput = document.getElementById('pModalEpisodeNum');
        if (episodeInput) episodeInput.value = '';

        // Default Story Type
        const storyTypeEl = document.getElementById('pModalStoryType');
        if (storyTypeEl) {
            storyTypeEl.value = 'Standard';
            if (typeof storyTypeEl.dispatchEvent === 'function') {
                storyTypeEl.dispatchEvent(new Event('change'));
            }
        }

        // Pre-populate Presenter and Legal Req
        const presenterEl = document.getElementById('pModalPresenter');
        if (presenterEl) {
            const prop = window.currentProposal || {};
            const savedPresenter = (prop.details && prop.details.presenter) || '';
            const standardPresenters = ['Catherine Rice', 'Claire Mawisa', 'Erin Bates', 'Govan Whittles', 'Lourensa Eckard', 'Macfarlane Moleli', 'Masa Kekana', 'Nickolaus Bauer', 'No Presenter'];
            if (savedPresenter && standardPresenters.includes(savedPresenter)) {
                presenterEl.value = savedPresenter;
            } else if (savedPresenter) {
                presenterEl.value = 'Other';
            } else {
                presenterEl.value = '';
            }
        }

        const legalYes = document.querySelector('input[name="pModalLegalReq"][value="yes"]');
        const legalNo = document.querySelector('input[name="pModalLegalReq"][value="no"]');
        const prop = window.currentProposal || {};
        if (prop.legal_req === 'yes' || (prop.details && prop.details.legal_req === 'yes')) {
            if (legalYes) legalYes.checked = true;
        } else {
            if (legalNo) legalNo.checked = true;
        }

        // Sensitivity in Commission Modal
        const isSensCheckbox = document.getElementById('pModalIsSensitive');
        const reviewerWrapper = document.getElementById('pModalReviewerWrapper');
        const reviewerList = document.getElementById('pModalReviewerList');
        if (isSensCheckbox) {
            isSensCheckbox.checked = (existingData && existingData.isSensitive) || prop.isSensitive === true;
            if (isSensCheckbox.checked) {
                if (reviewerWrapper) reviewerWrapper.classList.remove('hidden');
            } else {
                if (reviewerWrapper) reviewerWrapper.classList.add('hidden');
            }

            if (reviewerList) {
                reviewerList.innerHTML = '<p style="font-size: 0.8rem; color: var(--text-muted);">Loading reviewers...</p>';
                fetchWithAuth('/api/list-reviewers')
                    .then(res => res.json())
                    .then(data => {
                        if (data.success && data.reviewers) {
                            const currentUids = (existingData && existingData.permittedUids) || prop.permittedUids || [];
                            reviewerList.innerHTML = data.reviewers.map(r => `
                                <label style="display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem; padding: 0.4rem 0.6rem; background: var(--bg-card); border: 1px solid var(--border); border-radius: 4px; cursor: pointer;">
                                    <input type="checkbox" name="pModalPermittedReviewers" value="${r.uid}" ${currentUids.includes(r.uid) ? 'checked' : ''}>
                                    <span>${r.name} ${r.surname}</span>
                                </label>
                            `).join('');
                        } else {
                            reviewerList.innerHTML = '<p style="color: var(--danger); font-size: 0.8rem;">Failed to load reviewers.</p>';
                        }
                    })
                    .catch(err => {
                        reviewerList.innerHTML = `<p style="color: var(--danger); font-size: 0.8rem;">Error: ${err.message}</p>`;
                    });
            }

            isSensCheckbox.onchange = () => {
                if (isSensCheckbox.checked) {
                    if (reviewerWrapper) reviewerWrapper.classList.remove('hidden');
                } else {
                    if (reviewerWrapper) reviewerWrapper.classList.add('hidden');
                }
            };
        }
        
        const backdrop = document.getElementById('pModalBackdrop');
        backdrop.style.display = 'flex';
        document.body.style.overflow = 'hidden';
    }
    function closePModal() {
        const backdrop = document.getElementById('pModalBackdrop');
        if (backdrop) backdrop.style.display = 'none';
        document.body.style.overflow = '';
        const form = document.getElementById('pModalForm');
        if (form) form.reset();
        const feedback = document.getElementById('pModalCommFeedback');
        if (feedback) feedback.textContent = '';
    }
    document.getElementById('pModalCloseBtn').onclick = closePModal;
    document.getElementById('pModalCancelBtn').onclick = closePModal;
    document.getElementById('pModalForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const id = document.getElementById('pModalProposalId').value;
        const storyType = document.getElementById('pModalStoryType')?.value || 'Standard';
        const liveStudioInterview = (storyType === 'Studio');
        const liveStudioSeason = liveStudioInterview ? document.getElementById('pModalSeasonNum')?.value || null : null;
        const liveStudioEpisode = liveStudioInterview ? document.getElementById('pModalEpisodeNum')?.value || null : null;
        const presenter = document.getElementById('pModalPresenter')?.value || '';
        const legal_req = document.querySelector('input[name="pModalLegalReq"]:checked')?.value || 'no';
        const manualCommissionNumber = document.getElementById('pModalCommNum').value.trim();
        const isSensitive = document.getElementById('pModalIsSensitive')?.checked || false;
        const permittedUids = Array.from(document.querySelectorAll('input[name="pModalPermittedReviewers"]:checked')).map(cb => cb.value);

        const metadata = {
            manualCommissionNumber: storyType === 'TFU' ? null : (manualCommissionNumber || null),
            storyType,
            duration: document.getElementById('pModalDuration').value,
            deliveryDate: document.getElementById('pModalDeliveryDate').value,
            rate: document.getElementById('pModalRate').value,
            contractAccepted: document.getElementById('pModalContract').checked,
            presenter,
            legal_req,
            liveStudioInterview,
            liveStudioSeason,
            liveStudioEpisode,
            isSensitive,
            permittedUids
        };
        closePModal();
        await handleAdminAction(id, 'accept', metadata);
    });

    // --- TFU / STORY TYPE LOGIC ---
    const pModalStoryTypeEl = document.getElementById('pModalStoryType');
    const pModalCommNumEl = document.getElementById('pModalCommNum');
    const pModalCommNumGroup = document.getElementById('pModalCommNumGroup');
    const pModalLiveStudioGroupEl = document.getElementById('pModalLiveStudioGroup');
    const pModalSeasonNumEl = document.getElementById('pModalSeasonNum');
    const pModalEpisodeNumEl = document.getElementById('pModalEpisodeNum');
    const pModalCommFeedbackEl = document.getElementById('pModalCommFeedback');

    function updatePModalLiveStudioCommNum() {
        const isStudio = (pModalStoryTypeEl && pModalStoryTypeEl.value === 'Studio');
        if (isStudio) {
            const season = (pModalSeasonNumEl ? pModalSeasonNumEl.value.trim() : '');
            const episode = (pModalEpisodeNumEl ? pModalEpisodeNumEl.value.trim() : '');
            if (season || episode) {
                pModalCommNumEl.value = `CB${season}${episode}`;
            } else {
                pModalCommNumEl.value = '';
            }
            if (pModalCommFeedbackEl) {
                pModalCommFeedbackEl.textContent = `Generated: CB${season}${episode}`;
                pModalCommFeedbackEl.style.color = 'var(--primary)';
            }
        }
    }

    if (pModalStoryTypeEl) {
        pModalStoryTypeEl.addEventListener('change', (e) => {
            const type = e.target.value;
            
            if (type === 'TFU') {
                if (pModalCommNumGroup) pModalCommNumGroup.style.display = 'none';
                if (pModalLiveStudioGroupEl) pModalLiveStudioGroupEl.style.display = 'none';
                if (pModalCommNumEl) {
                    pModalCommNumEl.readOnly = false;
                    pModalCommNumEl.value = '';
                    if (pModalCommFeedbackEl) pModalCommFeedbackEl.textContent = '';
                }
            } else if (type === 'Studio') {
                if (pModalCommNumGroup) pModalCommNumGroup.style.display = 'block';
                if (pModalLiveStudioGroupEl) pModalLiveStudioGroupEl.style.display = 'grid';
                if (pModalCommNumEl) {
                    pModalCommNumEl.readOnly = true;
                    updatePModalLiveStudioCommNum();
                }
            } else {
                if (pModalCommNumGroup) pModalCommNumGroup.style.display = 'block';
                if (pModalLiveStudioGroupEl) pModalLiveStudioGroupEl.style.display = 'none';
                if (pModalCommNumEl) {
                    pModalCommNumEl.readOnly = false;
                    pModalCommNumEl.value = '';
                    if (pModalCommFeedbackEl) pModalCommFeedbackEl.textContent = '';
                }
            }
        });
    }

    if (pModalSeasonNumEl) pModalSeasonNumEl.addEventListener('input', updatePModalLiveStudioCommNum);
    if (pModalEpisodeNumEl) pModalEpisodeNumEl.addEventListener('input', updatePModalLiveStudioCommNum);
    // --- DOWNLOAD HELPERS ---
    window.downloadFootagePDF = async (submissionId, files) => {
        const declarationFile = (files || []).find(f => f.fieldname === 'declaration');
        if (!declarationFile) {
            alert('No PDF declaration found for this submission.');
            return;
        }

        try {
            loadingOverlay.classList.add('active');
            document.getElementById('loadingHeading').textContent = "Downloading PDF...";
            const token = await window.auth.getIdToken();
            const response = await fetch(`/api/get-file?id=${submissionId}&path=${encodeURIComponent(declarationFile.storagePath)}`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            
            if (!response.ok) throw new Error('File access denied or not found');
            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = declarationFile.filename || 'Footage_Declaration.pdf';
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);
        } catch (err) {
            alert('Download failed: ' + err.message);
        } finally {
            loadingOverlay.classList.remove('active');
        }
    };

    window.downloadFootageExcel = (footage, storyTitle) => {
        if (!footage || footage.length === 0) {
            alert('No footage data to export.');
            return;
        }

        const headers = ["Type", "Clip Name", "Description", "Source", "Contact", "Agreement", "TC In", "TC Out", "Duration", "Licence Required", "Licence Period", "Resale Allowed"];
        const rows = footage.map(f => [
            f.type,
            f.clip_name,
            f.description,
            f.source,
            f.contact,
            f.agreement,
            f.tc_in,
            f.tc_out,
            f.duration,
            f.licence_req,
            f.licence_period,
            f.resale
        ]);

        let csvContent = "\ufeff" // BOM for Excel
            + headers.join(",") + "\n"
            + rows.map(e => e.map(val => `"${(val || '').toString().replace(/"/g, '""')}"`).join(",")).join("\n");

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        const comm = document.getElementById('displayCommNum').textContent || 'N/A';
        const safeStory = storyTitle.replace(/[\\/:*?"<>|]/g, '');
        link.setAttribute("download", `${comm} - ${safeStory} - Footage Declaration.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    if (!urlParams.get('id')) {
        addResearcherRow();
        addCameraRow();
    }


    function setupDeliverablesBar(sub, linkedAssets, isReadOnly) {
        const statusStr = (sub.status || '').toLowerCase();
        const isCommissioned = statusStr === 'accepted' || statusStr === 'paid';
        const phaseBar = document.getElementById('productionPhaseBar');
        
        if (phaseBar && isCommissioned) {
            phaseBar.classList.remove('hidden');
            
            // Hide Footage Dec and Call Sheet if restricted
            if (sub._isRestrictedView) {
                const fdec = document.getElementById('btnFootageDec');
                const csheet = document.getElementById('btnCallSheet');
                if (fdec) fdec.style.display = 'none';
                if (csheet) csheet.style.display = 'none';
            }

            document.getElementById('btnFootageDec').onclick = () => {
                const comm = sub.commissionNumber || '';
                const story = encodeURIComponent(sub.story_title || '');
                const producerName = (sub.submittedByName && sub.submittedBySurname) ? `${sub.submittedByName} ${sub.submittedBySurname}` : sub.submittedByEmail;
                const producer = encodeURIComponent(producerName || '');
                const delivery = sub.acceptanceDetails?.deliveryDate || '';
                
                const existingFootage = linkedAssets.find(a => a.formType === 'insert_footage');
                let url = `insert_footage_declaration.html?comm=${comm}&story=${story}&delivery=${delivery}&producer=${producer}&project=${sub.id}`;
                if (existingFootage) url += `&id=${existingFootage.id}`;
                window.location.href = url;
            };
            
            const btnStoryProposal = document.getElementById('btnStoryProposal');
            if (btnStoryProposal) {
                btnStoryProposal.onclick = () => {
                    history.pushState(null, "", window.location.pathname + window.location.search);
                    checkStandaloneMode();
                    window.scrollTo(0, 0);
                };
            }

            document.getElementById('btnCallSheet').onclick = () => {
                if (window.location.hash === '#CallSheet' || window.location.hash === '#CallSheetEdit') {
                    history.pushState(null, "", window.location.pathname + window.location.search);
                    checkStandaloneMode();
                } else {
                    window.location.hash = '#CallSheet';
                }
                window.scrollTo(0, 0);
            };
            
            document.getElementById('btnFinalScript').onclick = () => {
                const existingScript = linkedAssets.find(a => a.formType === 'final_script');
                const url = existingScript 
                    ? `final_script.html?id=${sub.id}&assetId=${existingScript.id}` 
                    : `final_script.html?id=${sub.id}`;
                window.location.href = url;
            };

            const btnReleases = document.getElementById('btnStoryReleases');
            if (btnReleases) {
                btnReleases.onclick = () => {
                    window.viewStoryLegalForms(sub.id, sub.commissionNumber || '', sub.story_title || '');
                };
            }
        } else if (phaseBar) {
            phaseBar.classList.add('hidden');
        }
    }

    // Modal to view all releases and legal forms associated with this story
    window.viewStoryLegalForms = async (proposalId, commNum, storyTitle) => {
        const overlay = document.createElement('div');
        overlay.className = 'share-modal-overlay';
        overlay.style.cssText = 'position: fixed; inset: 0; background: rgba(15, 23, 42, 0.7); backdrop-filter: blur(4px); display: flex; align-items: center; justify-content: center; z-index: 9999; padding: 1rem;';
        overlay.innerHTML = `
            <div style="background: var(--bg-card, #ffffff); border: 1px solid var(--border, #cbd5e1); border-radius: 12px; max-width: 650px; width: 100%; max-height: 85vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.2);">
                <div style="padding: 1.25rem 1.5rem; border-bottom: 1px solid var(--border, #e2e8f0); display: flex; justify-content: space-between; align-items: center; background: var(--bg-light, #f8fafc);">
                    <div>
                        <h3 style="margin: 0; font-size: 1.15rem; color: var(--text-main, #0f172a); font-weight: 700;">📑 Releases & Legal Forms</h3>
                        <p style="margin: 0.25rem 0 0; font-size: 0.85rem; color: var(--text-muted, #64748b);"><strong>${commNum || 'No Comm #'}</strong> &bull; ${storyTitle}</p>
                    </div>
                    <button type="button" id="closeLegalModalBtn" style="background: none; border: none; font-size: 1.5rem; color: var(--text-muted); cursor: pointer; line-height: 1;">&times;</button>
                </div>
                <div id="legalFormsListContainer" style="padding: 1.5rem; overflow-y: auto; flex: 1;">
                    <div style="text-align: center; padding: 2rem; color: var(--text-muted);">
                        <div class="spinner-small" style="margin: 0 auto 0.75rem;"></div>
                        Loading signed releases for this commission...
                    </div>
                </div>
                <div style="padding: 1rem 1.5rem; border-top: 1px solid var(--border, #e2e8f0); background: var(--bg-light, #f8fafc); display: flex; justify-content: space-between; align-items: center;">
                    <a href="forms_hub.html?story=${encodeURIComponent(storyTitle)}&comm=${encodeURIComponent(commNum)}" class="btn-soft" style="font-size: 0.85rem; text-decoration: none; padding: 0.5rem 0.9rem; background: var(--primary, #008fbe); color: white; border-radius: 6px;">
                        ➕ Create New Release
                    </a>
                    <button type="button" id="closeLegalModalBtn2" class="btn-soft" style="font-size: 0.85rem; padding: 0.5rem 0.9rem;">Close</button>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);

        const loadLegalForms = async (isSilent = false) => {
            const container = overlay.querySelector('#legalFormsListContainer');
            if (!container) return;
            if (!isSilent) {
                container.innerHTML = `
                    <div style="text-align: center; padding: 2rem; color: var(--text-muted);">
                        <div class="spinner-small" style="margin: 0 auto 0.75rem;"></div>
                        Loading signed releases for this commission...
                    </div>
                `;
            }

            try {
                const url = `/api/proposal-legal-forms?proposalId=${encodeURIComponent(proposalId)}&commNum=${encodeURIComponent(commNum)}`;
                const res = await fetchWithAuth(url);
                const data = await res.json();
                const token = await (window.auth ? window.auth.getIdToken() : getIdToken());

                const currentUser = window.auth ? (window.auth.getCurrentUser ? window.auth.getCurrentUser() : window.auth.getUser()) : null;
                const canDelete = currentUser && (
                    (typeof isAdmin === 'function' && isAdmin(currentUser)) ||
                    (typeof isSuperAdmin === 'function' && isSuperAdmin(currentUser)) ||
                    (typeof isEditorialProduction === 'function' && isEditorialProduction(currentUser)) ||
                    (window.auth.isAdmin && window.auth.isAdmin(currentUser)) ||
                    (window.auth.isSuperAdmin && window.auth.isSuperAdmin(currentUser)) ||
                    (window.auth.isEditorialProduction && window.auth.isEditorialProduction(currentUser))
                );

                if (!data.success || !data.forms || data.forms.length === 0) {
                    container.innerHTML = `
                        <div style="text-align: center; padding: 2.5rem 1rem; color: var(--text-muted);">
                            <p style="font-size: 2rem; margin: 0 0 0.5rem;">📄</p>
                            <p style="font-weight: 600; color: var(--text-main); margin-bottom: 0.25rem;">No legal forms recorded yet</p>
                            <p style="font-size: 0.85rem; max-width: 380px; margin: 0 auto 1.25rem;">When interviewees or contributors sign forms with commission <strong>${commNum || 'N/A'}</strong>, they will automatically appear here.</p>
                        </div>
                    `;
                    return;
                }

                // Category grouping definitions in exact required order
                const categoryConfigs = [
                    { title: 'Participant Release Forms', types: ['participant_release'] },
                    { title: 'Minor Release Forms', types: ['minor_release'] },
                    { title: 'Music Agreement Forms', types: ['music_agreement'] },
                    { title: 'Location Agreement Forms', types: ['location_agreement'] },
                    { title: 'Footage Release Forms', types: ['footage_agreement', 'footage_release_agreement', 'footage_release'] },
                    { title: 'Insert Sheets Form', types: ['insert_sheet'] },
                    { title: 'Story Footage Declarations', types: ['insert_footage'] },
                    { title: 'Travel Booking Forms', types: ['travel_booking'] }
                ];

                const formPageMap = {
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

                if (!window.copyLegalFormShareLink) {
                    window.copyLegalFormShareLink = async (shareUrl, btnEl) => {
                        try {
                            await navigator.clipboard.writeText(shareUrl);
                            if (btnEl) {
                                const orig = btnEl.innerHTML;
                                btnEl.innerHTML = '✓ Link Copied!';
                                setTimeout(() => { btnEl.innerHTML = orig; }, 2200);
                            }
                        } catch (e) {
                            prompt('Copy Co-Signer Link:', shareUrl);
                        }
                    };
                }

                const groupsWithForms = categoryConfigs.map(cat => {
                    const matched = data.forms.filter(f => cat.types.includes(f.formType));
                    return { title: cat.title, forms: matched };
                }).filter(g => g.forms.length > 0);

                // Handle any other form types not in standard categories
                const knownTypes = categoryConfigs.flatMap(c => c.types);
                const otherForms = data.forms.filter(f => !knownTypes.includes(f.formType));
                if (otherForms.length > 0) {
                    groupsWithForms.push({ title: 'Other Releases & Agreements', forms: otherForms });
                }

                if (groupsWithForms.length === 0) {
                    container.innerHTML = `
                        <div style="text-align: center; padding: 2.5rem 1rem; color: var(--text-muted);">
                            <p style="font-size: 2rem; margin: 0 0 0.5rem;">📄</p>
                            <p style="font-weight: 600; color: var(--text-main); margin-bottom: 0.25rem;">No legal forms recorded yet</p>
                            <p style="font-size: 0.85rem; max-width: 380px; margin: 0 auto 1.25rem;">When interviewees or contributors sign forms with commission <strong>${commNum || 'N/A'}</strong>, they will automatically appear here.</p>
                        </div>
                    `;
                    return;
                }

                container.innerHTML = `
                    <div id="storyLegalFormsList" style="display: flex; flex-direction: column; gap: 1.5rem;">
                        ${groupsWithForms.map(group => `
                            <div class="legal-group-section" style="display: flex; flex-direction: column; gap: 0.6rem;">
                                <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1.5px solid var(--border, #e2e8f0); padding-bottom: 0.4rem;">
                                    <h4 style="margin: 0; font-size: 0.95rem; font-weight: 700; color: var(--text-main, #0f172a); display: flex; align-items: center; gap: 0.4rem;">
                                        <span>📂</span> ${group.title}
                                    </h4>
                                    <span style="font-size: 0.75rem; background: var(--bg-light, #f1f5f9); color: var(--text-muted, #64748b); padding: 0.15rem 0.5rem; border-radius: 999px; font-weight: 600;">
                                        ${group.forms.length}
                                    </span>
                                </div>
                                <div style="display: flex; flex-direction: column; gap: 0.6rem;">
                                    ${group.forms.map(f => {
                                        const isCountersignable = ['participant_release', 'minor_release', 'location_agreement', 'music_agreement', 'footage_agreement', 'footage_release_agreement', 'footage_release'].includes(f.formType);
                                        const isApprovedOrDone = !isCountersignable ||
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

                                        // Signed by co-signer and awaiting producer review & approval
                                        const isAwaitingApproval = !isApprovedOrDone && (
                                            hasDualFile ||
                                            f.status === 'PENDING_APPROVAL' || 
                                            f.status === 'pending_producer_approval' || 
                                            f.status === 'pending_approval' || 
                                            !!f.hasParticipantSig || 
                                            !!f.cosignedAt
                                        );

                                        let badgeStyle = 'background: #fef3c7; color: #b45309; border: 1px solid #fde68a;';
                                        let badgeLabel = '⏳ Awaiting Co-Signer';

                                        if (isApprovedOrDone || (hasDualFile && f.status !== 'PENDING_APPROVAL')) {
                                            badgeStyle = 'background: #dcfce7; color: #15803d; border: 1px solid #bbf7d0;';
                                            badgeLabel = '✓ Completed';
                                        } else if (isAwaitingApproval) {
                                            badgeStyle = 'background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd;';
                                            badgeLabel = '✍️ Co-Signed • Awaiting Approval';
                                        } else {
                                            badgeStyle = 'background: #fef3c7; color: #b45309; border: 1px solid #fde68a;';
                                            badgeLabel = '⏳ Awaiting Co-Signer';
                                        }

                                        const formattedType = (f.formType || 'release').replace(/_/g, ' ').toUpperCase();
                                        const primaryFile = (f.files && f.files.length > 0)
                                            ? (f.files.find(file => file.fieldname === 'dualSignedPdf' || (file.filename && file.filename.startsWith('DualSigned_'))) || f.files[f.files.length - 1])
                                            : null;
                                        const targetPage = formPageMap[f.formType] || `${f.formType}.html`;

                                        return `
                                            <div class="legal-form-item" data-form-id="${f.id}" style="background: var(--bg-card, #ffffff); border: 1px solid var(--border, #e2e8f0); border-radius: 8px; padding: 0.85rem 1rem; display: flex; justify-content: space-between; align-items: center; gap: 1rem; transition: all 0.2s ease;">
                                                <div>
                                                    <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.25rem; flex-wrap: wrap;">
                                                        <span style="font-weight: 700; font-size: 0.9rem; color: var(--text-main);">${escapeHtml(f.contributorName)}</span>
                                                        <span style="font-size: 0.7rem; font-weight: 700; padding: 0.15rem 0.45rem; border-radius: 4px; ${badgeStyle}">${badgeLabel}</span>
                                                    </div>
                                                    <div style="font-size: 0.78rem; color: var(--text-muted);">
                                                        <strong>${formattedType}</strong> &bull; Producer: ${escapeHtml(f.producerName || '—')}
                                                    </div>
                                                </div>
                                                <div style="display: flex; gap: 0.4rem; align-items: center; flex-shrink: 0; flex-wrap: wrap; justify-content: flex-end;">
                                                    ${primaryFile ? `
                                                        <a href="/api/get-submission-file?path=${encodeURIComponent(primaryFile.storagePath)}&inline=true${token ? `&token=${encodeURIComponent(token)}` : ''}" target="_blank" class="btn-soft" style="font-size: 0.75rem; text-decoration: none; padding: 0.35rem 0.65rem; background: var(--bg-light, #f1f5f9); color: var(--text-main, #334155); border: 1px solid var(--border, #cbd5e1); border-radius: 4px;" title="View signed PDF">
                                                            📄 View PDF
                                                        </a>
                                                    ` : ''}
                                                    ${isCountersignable && !isApprovedOrDone ? `
                                                        ${isAwaitingApproval ? `
                                                            <a href="${targetPage}?id=${f.id}&action=approve" target="_blank" class="btn-soft" style="font-size: 0.75rem; text-decoration: none; padding: 0.35rem 0.65rem; background: #16a34a; color: white; border-radius: 4px; font-weight: 700; display: inline-flex; align-items: center; gap: 0.25rem;" title="Review co-signed agreement and approve for final submission">
                                                                ✅ Review &amp; Approve
                                                            </a>
                                                        ` : `
                                                            <button type="button" class="btn-soft" onclick="window.copyLegalFormShareLink('${(f.shareUrl || `${window.location.origin}/s/${f.shareToken || f.id}`).replace(/'/g, "\\'")}', this)" style="font-size: 0.75rem; padding: 0.35rem 0.65rem; background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; border-radius: 4px; font-weight: 600; cursor: pointer;" title="Copy co-signing link to share with participant/owner">
                                                                🔗 Copy Link
                                                            </button>
                                                            <a href="${targetPage}?id=${f.id}&action=countersign" target="_blank" class="btn-soft" style="font-size: 0.75rem; text-decoration: none; padding: 0.35rem 0.65rem; background: #008fbe; color: white; border-radius: 4px; font-weight: 600;" title="Open to sign or generate co-signer link">
                                                                ✍️ Countersign
                                                            </a>
                                                        `}
                                                    ` : ''}
                                                    <a href="${targetPage}?id=${f.id}&action=countersign&mode=edit" target="_blank" class="btn-soft" style="font-size: 0.75rem; text-decoration: none; padding: 0.35rem 0.65rem; background: var(--bg-light, #f1f5f9); color: var(--text-main, #334155); border: 1px solid var(--border, #cbd5e1); border-radius: 4px;" title="Edit details to fix typos or mistakes">
                                                        ✏️ Edit
                                                    </a>
                                                    ${canDelete ? `
                                                        <button type="button" class="btn-soft btn-delete-legal-form" onclick="window.deleteStoryLegalForm('${f.id}', '${(f.contributorName || 'Form').replace(/'/g, "\\'")}', '${formattedType.replace(/'/g, "\\'")}', this)" style="font-size: 0.75rem; padding: 0.35rem 0.65rem; background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5; border-radius: 4px; cursor: pointer;" title="Delete this legal form">
                                                            🗑️ Delete
                                                        </button>
                                                    ` : ''}
                                                </div>
                                            </div>
                                        `;
                                    }).join('')}
                                </div>
                            </div>
                        `).join('')}
                    </div>
                `;
            } catch (err) {
                if (!isSilent) {
                    container.innerHTML = `
                        <div style="text-align: center; padding: 2rem; color: var(--danger);">
                            Error loading legal forms: ${err.message}
                        </div>
                    `;
                }
            }
        };

        // Real-time synchronization: BroadcastChannel, storage event, window focus, and window.opener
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

        const focusHandler = () => {
            loadLegalForms(true);
        };
        window.addEventListener('focus', focusHandler);

        window.refreshCurrentLegalFormsModal = () => {
            loadLegalForms(true);
        };

        const close = () => {
            try { if (syncBc) syncBc.close(); } catch (e) {}
            window.removeEventListener('storage', storageHandler);
            window.removeEventListener('focus', focusHandler);
            if (window.refreshCurrentLegalFormsModal) {
                window.refreshCurrentLegalFormsModal = null;
            }
            overlay.remove();
        };

        overlay.querySelector('#closeLegalModalBtn').addEventListener('click', close);
        overlay.querySelector('#closeLegalModalBtn2').addEventListener('click', close);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });

        // Initial load
        loadLegalForms(false);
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

function renderProjectAssets(assets, proposal) {
    const section = document.getElementById('projectAssetsSection');
    const list = document.getElementById('projectAssetsList');
    if (!section || !list) return;
    const urlParams = new URLSearchParams(window.location.search);
    const viewMode = urlParams.get('view');
    const isCallSheet = window.location.hash === '#CallSheet';
    const isAllowedView = viewMode === 'preview' || viewMode === 'admin';
    const hasFinalScript = proposal.details && proposal.details.finalScript;
    const csData = proposal.details && proposal.details.callSheet;
    const statusStr = (proposal.status || '').toLowerCase();
    const isCommissioned = statusStr === 'accepted' || statusStr === 'paid';
    const hasCallSheetData = isCommissioned && checkHasCallSheetData(csData);
    
    let hasAnyVisibleAsset = hasCallSheetData || hasFinalScript || (assets && assets.length > 0);
    
    if (proposal._isRestrictedView) {
        // In restricted view, only Final Script is allowed
        const hasAssetFinalScript = assets && assets.some(a => a.formType === 'final_script');
        hasAnyVisibleAsset = hasFinalScript || hasAssetFinalScript;
    }
    
    if (!hasAnyVisibleAsset) {
        section.classList.add('hidden');
        return;
    }
    if (!isAllowedView || isCallSheet) {
        section.classList.add('hidden');
        return;
    }
    section.classList.remove('hidden');
    list.innerHTML = '';
    if (hasFinalScript) {
        const card = document.createElement('div');
        card.style.cssText = `background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 1.25rem; display: flex; flex-direction: column; gap: 0.75rem; transition: all 0.2s; box-shadow: var(--shadow-sm); border-left: 4px solid #7c3aed;`;
        const date = proposal.lastUpdatedAt ? formatStoryDate(proposal.lastUpdatedAt) : (proposal.submittedAt ? formatStoryDate(proposal.submittedAt) : 'N/A');
        const comm = proposal.commissionNumber || 'N/A';
        const story = proposal.story_title || 'N/A';
        const finalName = `${comm} - ${story} - Final Script`;
        const downloadBtn = proposal._isRestrictedView ? '' : `<button onclick="window.downloadFinalScriptPDF('${proposal.id}')" class="btn-soft" style="padding: 0.4rem 0.8rem; font-size: 0.75rem; flex: 1; border: 1px solid #7c3aed !important; color: #7c3aed;">Download PDF</button>`;
        card.innerHTML = `<div style="display: flex; justify-content: space-between; align-items: flex-start;"><span style="font-size: 0.7rem; font-weight: 800; color: #7c3aed; letter-spacing: 0.05em;">FINAL SCRIPT</span><span style="font-size: 0.7rem; color: var(--text-muted);">${date}</span></div><div style="font-weight: 700; color: var(--text-main); font-size: 0.9rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${finalName}">${finalName}</div><div style="display: flex; gap: 0.5rem; margin-top: auto; padding-top: 0.5rem;">${downloadBtn}<button onclick="window.location.href='final_script.html?id=${proposal.id}&mode=view'" class="btn-soft" style="padding: 0.4rem 0.8rem; font-size: 0.75rem; flex: 1; border: 1px solid var(--border) !important;">View Details</button></div>`;
        list.appendChild(card);
    }
    if (hasCallSheetData && !proposal._isRestrictedView) {
        const card = document.createElement('div');
        card.style.cssText = `background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 1.25rem; display: flex; flex-direction: column; gap: 0.75rem; transition: all 0.2s; box-shadow: var(--shadow-sm); border-left: 4px solid var(--success);`;
        const date = proposal.lastUpdatedAt ? formatStoryDate(proposal.lastUpdatedAt) : (proposal.submittedAt ? formatStoryDate(proposal.submittedAt) : 'N/A');
        const comm = proposal.commissionNumber || 'N/A';
        const story = proposal.story_title || 'N/A';
        const finalName = `${comm} - ${story} - Call Sheet`;
        card.innerHTML = `<div style="display: flex; justify-content: space-between; align-items: flex-start;"><span style="font-size: 0.7rem; font-weight: 800; color: var(--success); letter-spacing: 0.05em;">CALL SHEET</span><span style="font-size: 0.7rem; color: var(--text-muted);">${date}</span></div><div style="font-weight: 700; color: var(--text-main); font-size: 0.9rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${finalName}">${finalName}</div><div style="display: flex; gap: 0.5rem; margin-top: auto; padding-top: 0.5rem;"><button onclick="window.downloadCallSheetPDF()" class="btn-soft" style="padding: 0.4rem 0.8rem; font-size: 0.75rem; flex: 1; border: 1px solid var(--success) !important; color: var(--success);">Download PDF</button><a href="#CallSheet" class="btn-soft" style="padding: 0.4rem 0.8rem; font-size: 0.75rem; text-decoration: none; text-align: center; border: 1px solid var(--border) !important;">View Details</a></div>`;
        list.appendChild(card);
    }
    assets.forEach(asset => {
        // Restricted View: Only show final_script
        if (proposal._isRestrictedView && asset.formType !== 'final_script') return;
        if (asset.formType === 'music_cue_sheet') return;
        
        const card = document.createElement('div');
        card.style.cssText = `background: var(--bg-card); border: 1px solid var(--border); border-radius: var(--radius-md); padding: 1.25rem; display: flex; flex-direction: column; gap: 0.75rem; transition: all 0.2s; box-shadow: var(--shadow-sm);`;
        let date = 'N/A';
        if (asset.submittedAt) {
            const d = asset.submittedAt._seconds ? new Date(asset.submittedAt._seconds * 1000) : new Date(asset.submittedAt);
            date = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
        }
        const typeLabel = asset.formType.replace(/_/g, ' ').split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
        const displayType = asset.formType === 'insert_footage' ? 'Footage Declaration' : typeLabel;
        const comm = proposal.commissionNumber || 'N/A';
        const story = proposal.story_title || 'N/A';
        const finalName = `${comm} - ${story} - ${displayType}`;
        let typeColor = 'var(--primary)';
        if (asset.formType === 'insert_footage') typeColor = '#f59e0b';
        if (asset.formType === 'final_script') typeColor = '#7c3aed';
        const mainFile = asset.files && asset.files[0];
        const downloadBtn = proposal._isRestrictedView ? '' : `<button onclick="window.downloadAsset('${asset.id}', '${mainFile?.storagePath || ''}', '${finalName.replace(/'/g, "\\'")}.pdf')" class="btn-soft" style="padding: 0.4rem 0.8rem; font-size: 0.75rem; flex: 1; border: 1px solid ${typeColor} !important; color: ${typeColor};">Download PDF</button>`;
        card.innerHTML = `<div style="display: flex; justify-content: space-between; align-items: flex-start;"><span style="font-size: 0.7rem; font-weight: 800; color: ${typeColor}; letter-spacing: 0.05em;">${displayType.toUpperCase()}</span><span style="font-size: 0.7rem; color: var(--text-muted);">${date}</span></div><div style="font-weight: 700; color: var(--text-main); font-size: 0.9rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${finalName}">${finalName}</div><div style="display: flex; gap: 0.5rem; margin-top: auto; padding-top: 0.5rem;">${downloadBtn}<a href="${asset.formType === 'insert_footage' ? 'insert_footage_declaration.html' : 'final_script.html'}?id=${asset.id}&project=${proposal.id}" class="btn-soft" style="padding: 0.4rem 0.8rem; font-size: 0.75rem; text-decoration: none; text-align: center; border: 1px solid var(--border) !important;">View Details</a></div>`;
        list.appendChild(card);
    });
}

window.downloadAsset = async (assetId, storagePath, customName) => {
    const sub = window.currentProposal;
    if (sub && sub._isRestrictedView) {
        alert("Download is disabled for this view.");
        return;
    }
    if (!assetId || !storagePath) {
        alert("Invalid file path.");
        return;
    }
    try {
        const loadingOverlay = document.getElementById('loadingOverlay');
        if (loadingOverlay) loadingOverlay.classList.add('active');
        const response = await fetchWithAuth(`/api/get-file?id=${assetId}&path=${encodeURIComponent(storagePath)}`);
        if (!response.ok) throw new Error('Failed to download file');
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = customName || storagePath.split('/').pop() || 'download.pdf';
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        a.remove();
    } catch (err) {
        console.error('Download failed:', err);
        alert('Failed to download file: ' + err.message);
    } finally {
        const loadingOverlay = document.getElementById('loadingOverlay');
        if (loadingOverlay) loadingOverlay.classList.remove('active');
    }
};

window.downloadFinalScriptPDF = async (id) => {
    const sub = window.currentProposal;
    if (!sub) {
        alert("No proposal data loaded.");
        return;
    }
    if (sub._isRestrictedView) {
        alert("Download is disabled for this view.");
        return;
    }

    const fs = sub.details && sub.details.finalScript;
    if (!fs) {
        alert("No Final Script data found for this project.");
        return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
    const pageWidth = doc.internal.pageSize.getWidth();
    const loadingOverlay = document.getElementById('loadingOverlay');

    if (loadingOverlay) {
        loadingOverlay.classList.add('active');
        document.getElementById('loadingHeading').textContent = 'Generating PDF';
        document.getElementById('loadingSubtext').textContent = 'Please wait while we prepare your document...';
    }

    const normalizeParagraphs = (text) => {
        if (!text) return '';
        let normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        const paragraphs = normalized.split(/\n{2,}/);
        return paragraphs
            .map(p => p.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim())
            .filter(p => p !== '')
            .join('\n\n');
    };

    try {
        const margin = 15;
        let currentY = 15;

        // 1. BRANDING LOGOS
        // Top Left: CAP Logo BLACK
        if (typeof CAP_LOGO_B64 !== 'undefined' && CAP_LOGO_B64) {
            const props = doc.getImageProperties(CAP_LOGO_B64);
            const caWidth = 40;
            const caHeight = caWidth * (props.height / props.width);
            doc.addImage(CAP_LOGO_B64, 'PNG', margin, currentY, caWidth, caHeight);
        }

        // Top Right: CB Logo NEW
        if (typeof CB_LOGO_B64 !== 'undefined' && CB_LOGO_B64) {
            const props = doc.getImageProperties(CB_LOGO_B64);
            const cbWidth = 25;
            const cbHeight = cbWidth * (props.height / props.width);
            doc.addImage(CB_LOGO_B64, 'PNG', pageWidth - margin - cbWidth, currentY, cbWidth, cbHeight);
        }
        
        currentY = 42;

        doc.setFontSize(22);
        doc.setTextColor(0, 143, 190);
        doc.setFont('helvetica', 'bold');
        doc.text('FINAL SCRIPT', pageWidth / 2, currentY, { align: 'center' });
        currentY += 12;

        const duration = sub.acceptanceDetails?.duration || sub.details?.duration || sub.duration || '—';
        const metadata = [
            ['Commission No', sub.commissionNumber || 'N/A'],
            ['Story Name', sub.story_title || 'Untitled'],
            ['Duration', duration]
        ];

        doc.autoTable({
            startY: currentY,
            body: metadata,
            theme: 'striped',
            styles: { fontSize: 10, cellPadding: 2 },
            columnStyles: { 0: { fontStyle: 'bold', cellWidth: 40 } },
            margin: { left: margin, right: margin }
        });
        currentY = doc.lastAutoTable.finalY + 12;

        // Promo Lines
        const promoLines = fs.promoLines || [];
        if (promoLines.length > 0) {
            doc.setFontSize(12);
            doc.setTextColor(0, 143, 190);
            doc.setFont('helvetica', 'bold');
            doc.text('PROMO LINES', margin, currentY);
            currentY += 8;
            
            doc.autoTable({
                startY: currentY,
                body: promoLines.map(line => [line]),
                theme: 'plain',
                styles: { fontSize: 10, cellPadding: 1 },
                margin: { left: margin, right: margin }
            });
            currentY = doc.lastAutoTable.finalY + 12;
        }

        const renderTextSection = (title, text) => {
            if (!text) return;
            const cleanContent = text.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]*>/g, '');
            const normalized = normalizeParagraphs(cleanContent);
            if (!normalized) return;

            if (currentY > 260) { doc.addPage(); currentY = 20; }
            doc.setFontSize(12);
            doc.setTextColor(0, 143, 190);
            doc.setFont('helvetica', 'bold');
            doc.text(title.toUpperCase(), margin, currentY);
            currentY += 8;
            
            doc.setFontSize(10);
            doc.setTextColor(33, 33, 33);
            doc.setFont('helvetica', 'normal');
            
            const paragraphs = normalized.split('\n\n');
            const bottomMargin = 270;
            const lineHeight = 5.5;

            for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
                const lines = doc.splitTextToSize(paragraphs[pIdx], pageWidth - (margin * 2));
                for (let lIdx = 0; lIdx < lines.length; lIdx++) {
                    if (currentY > bottomMargin) {
                        doc.addPage();
                        currentY = 20;
                        doc.setFontSize(10);
                        doc.setTextColor(33, 33, 33);
                        doc.setFont('helvetica', 'normal');
                    }
                    doc.text(lines[lIdx], margin, currentY);
                    currentY += lineHeight;
                }
                currentY += 4;
            }
            currentY += 6;
        };

        // Press Release
        renderTextSection('PRESS RELEASE', fs.pressRelease);

        // Script Content
        renderTextSection('SCRIPT CONTENT', fs.content);

        const blob = doc.output('blob');
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `Final_Script_${sub.commissionNumber || id}_${Date.now()}.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        if (loadingOverlay) loadingOverlay.classList.remove('active');
    } catch (err) {
        console.error('Final Script PDF generation failed:', err);
        alert('Failed to generate Final Script PDF.');
        if (loadingOverlay) loadingOverlay.classList.remove('active');
    }
};


window.downloadCallSheetFile = async (id, path, filename) => {
    try {
        const loadingOverlay = document.getElementById('loadingOverlay');
        if (loadingOverlay) loadingOverlay.classList.add('active');
        const token = await window.auth.getIdToken();
        const response = await fetch(`/api/get-call-sheet-file?id=${id}&path=${encodeURIComponent(path)}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (!response.ok) throw new Error('File download failed');
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
    } catch (err) {
        alert('Download failed: ' + err.message);
    } finally {
        const loadingOverlay = document.getElementById('loadingOverlay');
        if (loadingOverlay) loadingOverlay.classList.remove('active');
    }
};

function showCallSheetPreview(sub, assets) {
    console.log("[DEBUG] showCallSheetPreview");
    const form = document.getElementById('proposalForm');
    if (form) form.classList.add('hidden');
    const summaryDiv = document.getElementById('proposalSummary');
    if (summaryDiv) {
        summaryDiv.classList.remove('hidden');
        summaryDiv.style.display = 'block';
        renderCallSheetReport(sub);
    }
    setupDeliverablesBar(sub, assets, true);
    document.title = "Call Sheet - Carte Blanche";
    
    // Setup header action button
    const proposalPdfBtn = document.getElementById('topDownloadProposalBtn');
    if (proposalPdfBtn) {
        proposalPdfBtn.classList.add('hidden');
        proposalPdfBtn.style.display = 'none';
    }
    const topEditProposalBtn = document.getElementById('topEditProposalBtn');
    if (topEditProposalBtn) {
        topEditProposalBtn.classList.add('hidden');
        topEditProposalBtn.style.display = 'none';
    }
    const csPdfBtn = document.getElementById('topDownloadCallSheetBtn');
    if (csPdfBtn) {
        csPdfBtn.classList.remove('hidden');
        csPdfBtn.style.display = 'inline-block';
    }
    
    // Setup Edit Call Sheet Button
    const editBtn = document.getElementById('topEditCallSheetBtn');
    if (editBtn) {
        editBtn.classList.remove('hidden');
        editBtn.style.display = 'inline-block';
        editBtn.onclick = () => {
            const adminQuery = isAdminView ? '&view=admin' : '';
            window.location.href = `proposal.html?id=${sub.id}${adminQuery}#CallSheetEdit`;
        };
    }
    
    const backBtn = document.getElementById('backToProposalBtn');
    if (backBtn) {
        backBtn.classList.remove('hidden');
        backBtn.style.display = 'inline-block';
        const targetView = isAdminView ? 'admin' : (isPreviewView ? 'preview' : '');
        backBtn.href = targetView ? `proposal.html?id=${sub.id}&view=${targetView}` : `proposal.html?id=${sub.id}`;
        backBtn.onclick = (e) => {
            e.preventDefault();
            history.pushState(null, "", window.location.pathname + window.location.search);
            checkStandaloneMode();
            window.scrollTo(0, 0);
        };
    }
}

function renderCallSheetReport(sub) {
    const summaryDiv = document.getElementById('proposalSummary');
    if (!summaryDiv) return;
    
    const cs = (sub.details && sub.details.callSheet) || {};
    const t = cs.travel || {};
    
    let flightFileHtml = '—';
    if (t.flight_file_path) {
        flightFileHtml = `<button type="button" class="btn-soft" onclick="window.downloadCallSheetFile('${sub.id}', '${t.flight_file_path}', '${t.flight_filename || 'Flight_Booking.pdf'}')" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;">Download PDF/Image</button>`;
    }
    
    let accomFileHtml = '—';
    if (t.accom_file_path) {
        accomFileHtml = `<button type="button" class="btn-soft" onclick="window.downloadCallSheetFile('${sub.id}', '${t.accom_file_path}', '${t.accom_filename || 'Accommodation_Booking.pdf'}')" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;">Download PDF/Image</button>`;
    }

    let transFileHtml = '—';
    if (t.trans_file_path) {
        transFileHtml = `<button type="button" class="btn-soft" onclick="window.downloadCallSheetFile('${sub.id}', '${t.trans_file_path}', '${t.trans_filename || 'Transport_Booking.pdf'}')" style="padding: 0.25rem 0.5rem; font-size: 0.75rem;">Download PDF/Image</button>`;
    }

    const crewHtml = (cs.crew || []).map(m => `
        <tr style="border-bottom: 1px solid var(--border);">
            <td style="padding: 0.75rem 0.5rem; font-weight: 600;">${m.role}</td>
            <td style="padding: 0.75rem 0.5rem;">${m.name}</td>
            <td style="padding: 0.75rem 0.5rem;">${m.surname || '—'}</td>
            <td style="padding: 0.75rem 0.5rem;">${m.phone}</td>
        </tr>
    `).join('');

    const securityHtml = cs.security && (cs.security.name || cs.security.surname || cs.security.phone) ? `
        <tr style="border-bottom: 1px solid var(--border); background: var(--bg-light);">
            <td style="padding: 0.75rem 0.5rem; font-weight: 600;">Security ${cs.security.company ? `(${cs.security.company})` : ''}</td>
            <td style="padding: 0.75rem 0.5rem;">${cs.security.name || '—'}</td>
            <td style="padding: 0.75rem 0.5rem;">${cs.security.surname || '—'}</td>
            <td style="padding: 0.75rem 0.5rem;">${cs.security.phone || '—'}</td>
        </tr>
    ` : '';

    const moSectionsHtml = (cs.movement_orders || []).map((sec, idx) => `
        <div style="margin-bottom: 2rem; border: 1px solid var(--border); padding: 1.25rem; border-radius: 8px; background: var(--bg-card);">
            <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1rem;">
                <h4 style="color: var(--success); margin: 0; font-size: 0.95rem; font-weight: 700;">Movement Order #${idx + 1}</h4>
                <span style="font-size: 0.85rem; font-weight: 600; color: var(--text-muted);">Shoot Day: ${sec.shootDay || '—'} | Date: ${sec.shootDate || '—'}</span>
            </div>
            <table style="width: 100%; border-collapse: collapse; font-size: 0.9rem;">
                <thead>
                    <tr style="border-bottom: 1px solid var(--border); color: var(--text-muted); font-size: 0.75rem; text-transform: uppercase;">
                        <th style="text-align: left; padding: 0.5rem; width: 150px;">Time</th>
                        <th style="text-align: left; padding: 0.5rem;">What's Happening?</th>
                        <th style="text-align: left; padding: 0.5rem;">Location</th>
                        <th style="text-align: left; padding: 0.5rem;">Address</th>
                    </tr>
                </thead>
                <tbody>
                    ${sec.items && sec.items.length > 0 ? sec.items.map(r => `
                        <tr style="border-bottom: 1px solid var(--border);">
                            <td style="padding: 0.75rem 0.5rem; font-weight: 600;">${r.time}</td>
                            <td style="padding: 0.75rem 0.5rem;">${r.what}</td>
                            <td style="padding: 0.75rem 0.5rem;">${r.location}</td>
                            <td style="padding: 0.75rem 0.5rem;">${r.address || '—'}</td>
                        </tr>
                    `).join('') : `<tr><td colspan="4" style="padding: 1rem; text-align: center; color: var(--text-muted);">No movement items recorded.</td></tr>`}
                </tbody>
            </table>
        </div>
    `).join('');

    const flightsHtml = (t.flights || []).map(f => `
        <tr style="border-bottom: 1px solid var(--border);">
            <td style="padding: 0.75rem 0.5rem;">${f.name}</td>
            <td style="padding: 0.75rem 0.5rem;">${f.surname}</td>
            <td style="padding: 0.75rem 0.5rem;">${f.flight_number || '—'}</td>
            <td style="padding: 0.75rem 0.5rem;">${f.airline || '—'}</td>
            <td style="padding: 0.75rem 0.5rem;">${f.dep_date || '—'}</td>
            <td style="padding: 0.75rem 0.5rem;">${f.dep_time || '—'}</td>
            <td style="padding: 0.75rem 0.5rem;">${f.arr_date || '—'}</td>
            <td style="padding: 0.75rem 0.5rem;">${f.arr_time || '—'}</td>
        </tr>
    `).join('');

    const accomsHtml = (t.accoms || []).map(a => `
        <tr style="border-bottom: 1px solid var(--border);">
            <td style="padding: 0.75rem 0.5rem;">${a.name}</td>
            <td style="padding: 0.75rem 0.5rem;">${a.surname}</td>
            <td style="padding: 0.75rem 0.5rem;">${a.hotel_name || '—'}</td>
            <td style="padding: 0.75rem 0.5rem;">${a.address || '—'}</td>
            <td style="padding: 0.75rem 0.5rem;">${a.from_date || '—'} to ${a.to_date || '—'}</td>
        </tr>
    `).join('');

    const transportsHtml = (t.transports || []).map(trBlock => `
        <div style="margin-bottom: 1rem; padding: 1rem; border: 1px solid var(--border); border-radius: 6px; background: var(--bg-light);">
            <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 0.75rem; font-size: 0.85rem; margin-bottom: 0.5rem;">
                <div><span style="color: var(--text-muted); display: block;">Passenger</span><b>${trBlock.name} ${trBlock.surname}</b></div>
                <div><span style="color: var(--text-muted); display: block;">Driver</span><b>${trBlock.driver || '—'}</b></div>
                <div></div>
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr 1.2fr 1.2fr; gap: 0.75rem; font-size: 0.85rem; margin-bottom: 0.5rem; border-top: 1px dotted var(--border); padding-top: 0.5rem;">
                <div><span style="color: var(--text-muted); display: block;">From Date</span><b>${trBlock.from_date || '—'}</b></div>
                <div><span style="color: var(--text-muted); display: block;">From Time</span><b>${trBlock.from_time || '—'}</b></div>
                <div><span style="color: var(--text-muted); display: block;">From Location</span><b>${trBlock.from_loc || '—'}</b></div>
                <div><span style="color: var(--text-muted); display: block;">To Location</span><b>${trBlock.to_loc || '—'}</b></div>
            </div>
            <div style="display: grid; grid-template-columns: 1fr 1fr 1.2fr 1.2fr; gap: 0.75rem; font-size: 0.85rem; border-top: 1px dotted var(--border); padding-top: 0.5rem;">
                <div><span style="color: var(--text-muted); display: block;">To Date</span><b>${trBlock.to_date || '—'}</b></div>
                <div><span style="color: var(--text-muted); display: block;">To Time</span><b>${trBlock.to_time || '—'}</b></div>
                <div><span style="color: var(--text-muted); display: block;">From Location</span><b>${trBlock.return_from_loc || '—'}</b></div>
                <div><span style="color: var(--text-muted); display: block;">To Location</span><b>${trBlock.return_to_loc || '—'}</b></div>
            </div>
        </div>
    `).join('');

    const eq = cs.equipment || {};

    summaryDiv.innerHTML = `
        <div style="max-width: 900px; margin: 0 auto; padding: 3rem; background: var(--bg-card); border: 1px solid var(--border); border-radius: 12px; box-shadow: var(--shadow-lg); color: var(--text-main); font-family: 'Inter', sans-serif;">
            <div style="border-bottom: 2px solid var(--success); padding-bottom: 1.5rem; margin-bottom: 2.5rem; display: flex; justify-content: space-between; align-items: flex-start;">
                <div>
                    <h1 style="font-size: 2.25rem; margin: 0; color: var(--text-main); line-height: 1.2;">CALL SHEET</h1>
                    <p style="margin: 0.75rem 0 0 0; color: var(--text-muted); font-size: 0.9rem;">
                        Story: <b style="color: var(--text-main);">${sub.story_title}</b>
                    </p>
                    <p style="margin: 0.25rem 0 0 0; color: var(--text-muted); font-size: 0.9rem;">
                        Shoot Dates: <b style="color: var(--text-main);">${cs.shoot_dates ? cs.shoot_dates.map(d => formatStoryDate(d)).join(', ') : '—'}</b>
                    </p>
                </div>
                <div style="text-align: right;">
                    <div style="font-size: 0.7rem; font-weight: 800; color: var(--success); letter-spacing: 0.1em; text-transform: uppercase; margin-bottom: 0.25rem;">Commission Number</div>
                    <div style="background: rgba(16, 185, 129, 0.1); border: 2px solid var(--success); color: var(--success); padding: 0.75rem 1.5rem; border-radius: 12px; font-weight: 900; font-size: 1.75rem; display: inline-block;">
                        #${sub.commissionNumber || 'N/A'}
                    </div>
                </div>
            </div>

            <!-- SECTION 1: CREW DETAILS -->
            <div style="margin-bottom: 3rem;">
                <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.85rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1.5rem; font-weight: 700;">Crew Details</h3>
                <table style="width: 100%; border-collapse: collapse; font-size: 0.9rem;">
                    <thead>
                        <tr style="border-bottom: 1px solid var(--border); color: var(--text-muted); font-size: 0.75rem; text-transform: uppercase;">
                            <th style="text-align: left; padding: 0.5rem; width: 25%;">Role</th>
                            <th style="text-align: left; padding: 0.5rem; width: 25%;">Name</th>
                            <th style="text-align: left; padding: 0.5rem; width: 25%;">Surname</th>
                            <th style="text-align: left; padding: 0.5rem; width: 25%;">Cell Number</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${crewHtml}
                        ${securityHtml}
                    </tbody>
                </table>
            </div>

            <!-- SECTION 2: STORY RISK ASSESSMENT -->
            <div style="margin-bottom: 3rem;">
                <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.85rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1.5rem; font-weight: 700;">Risk Assessment</h3>
                <div style="background: rgba(0,0,0,0.02); padding: 1.25rem; border-radius: 8px; border: 1px dashed var(--border);">
                    <p style="margin: 0; font-size: 0.9rem; line-height: 1.5; white-space: pre-wrap;">${cs.risk_assessment || 'No risk assessment / story description provided.'}</p>
                </div>
            </div>

            <!-- SECTION 3: MOVEMENT ORDER -->
            <div style="margin-bottom: 3rem;">
                <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.85rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1.5rem; font-weight: 700;">Movement Order</h3>
                ${moSectionsHtml || '<div style="color: var(--text-muted); font-size: 0.9rem;">No movement orders scheduled.</div>'}
            </div>

            <!-- SECTION 4: EQUIPMENT -->
            <div style="margin-bottom: 3rem;">
                <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.85rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1.5rem; font-weight: 700;">Equipment</h3>
                ${eq.as_per_dop ? `
                    <div style="font-weight: 700; font-size: 1.05rem; color: var(--success); padding: 1.25rem; border: 1px dashed rgba(16, 185, 129, 0.4); border-radius: 8px; background: rgba(16, 185, 129, 0.05); display: flex; align-items: center; gap: 0.5rem;">
                        🎬 As Per the DOP and supporting crew
                    </div>
                ` : `
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1.5rem; font-size: 0.9rem;">
                        <div>
                            <span style="color: var(--text-muted); font-size: 0.75rem; display: block; text-transform: uppercase; margin-bottom: 0.2rem;">Camera Equipment</span>
                            <div style="font-weight: 600; line-height: 1.4;">
                                ${(eq.cameras && eq.cameras.length > 0)
                                  ? eq.cameras.map(c => `• ${c.type || '—'}: ${c.desc || '—'}`).join('<br>')
                                  : `• ${eq.camera_type || '—'}: ${eq.camera_desc || '—'}`}
                            </div>
                        </div>
                        <div>
                            <span style="color: var(--text-muted); font-size: 0.75rem; display: block; text-transform: uppercase; margin-bottom: 0.2rem;">Audio Equipment</span>
                            <div style="font-weight: 600; line-height: 1.4;">
                                ${(eq.audios && eq.audios.length > 0)
                                  ? eq.audios.map(a => `• ${a.type || '—'}: ${a.desc || '—'}`).join('<br>')
                                  : `• ${eq.audio_type || '—'}: ${eq.audio_desc || '—'}`}
                            </div>
                        </div>
                        <div><span style="color: var(--text-muted); font-size: 0.75rem; display: block; text-transform: uppercase; margin-bottom: 0.2rem;">Lenses</span><span style="font-weight: 600;">${eq.lenses_desc || '—'}</span></div>
                        <div><span style="color: var(--text-muted); font-size: 0.75rem; display: block; text-transform: uppercase; margin-bottom: 0.2rem;">Lighting Kit</span><span style="font-weight: 600;">${eq.lighting_desc || '—'}</span></div>
                        <div><span style="color: var(--text-muted); font-size: 0.75rem; display: block; text-transform: uppercase; margin-bottom: 0.2rem;">Rigs</span><span style="font-weight: 600;">${eq.rigs_desc || '—'}</span></div>
                        <div><span style="color: var(--text-muted); font-size: 0.75rem; display: block; text-transform: uppercase; margin-bottom: 0.2rem;">Other Equipment</span><span style="font-weight: 600;">${eq.other_desc || '—'}</span></div>
                    </div>
                `}
            </div>

            <!-- SECTION 5: TRAVEL AND VEHICLES -->
            <div style="margin-bottom: 3rem;">
                <h3 style="text-transform: uppercase; letter-spacing: 1px; font-size: 0.85rem; color: var(--primary); border-bottom: 1px solid var(--border); padding-bottom: 0.5rem; margin-bottom: 1.5rem; font-weight: 700;">Travel & Vehicles</h3>
                
                <!-- Flight Details -->
                <div style="margin-bottom: 1.5rem; border: 1px solid var(--border); padding: 1.25rem; border-radius: 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
                        <h4 style="font-size: 0.9rem; color: var(--success); margin: 0; font-weight: 700;">Flight Details</h4>
                        <div>${flightFileHtml}</div>
                    </div>
                    <table style="width: 100%; border-collapse: collapse; font-size: 0.85rem;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border); color: var(--text-muted); text-transform: uppercase;">
                                <th style="text-align: left; padding: 0.4rem;">Name</th>
                                <th style="text-align: left; padding: 0.4rem;">Surname</th>
                                <th style="text-align: left; padding: 0.4rem;">Flight Number</th>
                                <th style="text-align: left; padding: 0.4rem;">Airline</th>
                                <th style="text-align: left; padding: 0.4rem;">Departure Date</th>
                                <th style="text-align: left; padding: 0.4rem;">Departure Time</th>
                                <th style="text-align: left; padding: 0.4rem;">Arrival Date</th>
                                <th style="text-align: left; padding: 0.4rem;">Arrival Time</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${flightsHtml || '<tr><td colspan="8" style="text-align: center; color: var(--text-muted); padding: 0.5rem;">No flights.</td></tr>'}
                        </tbody>
                    </table>
                </div>

                <!-- Accommodation Details -->
                <div style="margin-bottom: 1.5rem; border: 1px solid var(--border); padding: 1.25rem; border-radius: 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
                        <h4 style="font-size: 0.9rem; color: var(--success); margin: 0; font-weight: 700;">Accommodation Details</h4>
                        <div>${accomFileHtml}</div>
                    </div>
                    <table style="width: 100%; border-collapse: collapse; font-size: 0.85rem;">
                        <thead>
                            <tr style="border-bottom: 1px solid var(--border); color: var(--text-muted); text-transform: uppercase;">
                                <th style="text-align: left; padding: 0.4rem;">Name</th>
                                <th style="text-align: left; padding: 0.4rem;">Surname</th>
                                <th style="text-align: left; padding: 0.4rem;">Hotel/B&B Name</th>
                                <th style="text-align: left; padding: 0.4rem;">Address</th>
                                <th style="text-align: left; padding: 0.4rem;">Dates</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${accomsHtml || '<tr><td colspan="5" style="text-align: center; color: var(--text-muted); padding: 0.5rem;">No accommodation details.</td></tr>'}
                        </tbody>
                    </table>
                </div>

                <!-- Transport Details -->
                <div style="border: 1px solid var(--border); padding: 1.25rem; border-radius: 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 1rem;">
                        <h4 style="font-size: 0.9rem; color: var(--success); margin: 0; font-weight: 700;">Transport Details</h4>
                        <div>${transFileHtml}</div>
                    </div>
                    <div>
                        ${transportsHtml || '<div style="text-align: center; color: var(--text-muted); font-size: 0.85rem;">No transport details.</div>'}
                    </div>
                </div>
            </div>

            <div style="margin-top: 5rem; padding-top: 2.5rem; border-top: 1px solid var(--border); text-align: center;" class="no-print">
                <p style="margin-top: 0;"><a href="proposal.html?id=${sub.id}&view=preview" style="color: var(--text-muted); font-size: 0.9rem; text-decoration: none; display: inline-flex; align-items: center; gap: 0.5rem;">← Back to Proposal Preview</a></p>
            </div>
        </div>
    `;
}

window.buildCallSheetPDFDocument = async (sub) => {
    try {
        const cs = (sub.details && sub.details.callSheet) || {};
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 15;
    let currentY = 15;

    // Branding Logos
    if (typeof CAP_LOGO_B64 !== 'undefined' && CAP_LOGO_B64) {
        const props = doc.getImageProperties(CAP_LOGO_B64);
        const caWidth = 40;
        const caHeight = caWidth * (props.height / props.width);
        doc.addImage(CAP_LOGO_B64, 'PNG', margin, currentY, caWidth, caHeight);
    }
    if (typeof CB_LOGO_B64 !== 'undefined' && CB_LOGO_B64) {
        const props = doc.getImageProperties(CB_LOGO_B64);
        const cbWidth = 25;
        const cbHeight = cbWidth * (props.height / props.width);
        doc.addImage(CB_LOGO_B64, 'PNG', pageWidth - margin - cbWidth, currentY, cbWidth, cbHeight);
    }
    currentY = 42;

    doc.setFontSize(22);
    doc.setTextColor(16, 185, 129); // Green accent
    doc.setFont('helvetica', 'bold');
    doc.text('CALL SHEET', pageWidth / 2, currentY, { align: 'center' });
    currentY += 10;

        // Core details table
        const metadata = [
            ['Story Title', sub.story_title || 'Untitled'],
            ['Commission No', sub.commissionNumber || 'N/A'],
            ['Shoot Dates', cs.shoot_dates ? cs.shoot_dates.map(d => formatStoryDate(d)).join(', ') : '—']
        ];
        doc.autoTable({
            startY: currentY,
            body: metadata,
            theme: 'striped',
            styles: { fontSize: 10, cellPadding: 2 },
            columnStyles: { 0: { fontStyle: 'bold', cellWidth: 40 } },
            margin: { left: margin, right: margin }
        });
        currentY = doc.lastAutoTable.finalY + 10;

        // Crew table
        doc.setFontSize(12);
        doc.setTextColor(16, 185, 129);
        doc.setFont('helvetica', 'bold');
        doc.text('CREW DETAILS', margin, currentY);
        currentY += 6;

        const crewData = (cs.crew || []).map(m => [
            m.role || '—', 
            `${m.name || ''} ${m.surname || ''}`.trim() || '—', 
            m.phone || '—'
        ]);
        if (cs.security && (cs.security.name || cs.security.surname || cs.security.phone)) {
            const secName = `${cs.security.name || ''} ${cs.security.surname || ''}`.trim() || '—';
            const companyText = cs.security.company ? ` (${cs.security.company})` : '';
            crewData.push([`Security${companyText}`, secName, cs.security.phone || '—']);
        }
        doc.autoTable({
            startY: currentY,
            head: [['Role', 'Name & Surname', 'Cell Number']],
            body: crewData,
            theme: 'striped',
            headStyles: { fillColor: [16, 185, 129], textColor: 255 },
            styles: { fontSize: 9, cellPadding: 2.5 },
            margin: { left: margin, right: margin }
        });
        currentY = doc.lastAutoTable.finalY + 10;

        // Risk Assessment
        doc.setFontSize(12);
        doc.setTextColor(16, 185, 129);
        doc.setFont('helvetica', 'bold');
        doc.text('RISK ASSESSMENT / STORY DESCRIPTION', margin, currentY);
        currentY += 6;
        doc.setFontSize(9);
        doc.setTextColor(33, 33, 33);
        doc.setFont('helvetica', 'normal');
        const splitDesc = doc.splitTextToSize(cs.risk_assessment || 'No risk assessment provided.', pageWidth - margin * 2);
        doc.text(splitDesc, margin, currentY);
        currentY += (splitDesc.length * 5) + 10;

        // Movement Orders
        if (cs.movement_orders && cs.movement_orders.length > 0) {
            cs.movement_orders.forEach((sec, idx) => {
                if (currentY > 240) { doc.addPage(); currentY = 20; }
                doc.setFontSize(11);
                doc.setTextColor(16, 185, 129);
                doc.setFont('helvetica', 'bold');
                doc.text(`MOVEMENT ORDER SECTION #${idx + 1} (Shoot Day: ${sec.shootDay || '—'}, Date: ${sec.shootDate || '—'})`, margin, currentY);
                currentY += 6;
                const moData = (sec.items || []).map(r => [r.time || '', r.what || '', r.location || '', r.address || '']);
                doc.autoTable({
                    startY: currentY,
                    head: [['Time', 'What\'s Happening?', 'Location', 'Address']],
                    body: moData.length > 0 ? moData : [['—', 'No movement slots scheduled.', '—', '—']],
                    theme: 'striped',
                    headStyles: { fillColor: [16, 185, 129], textColor: 255 },
                    styles: { fontSize: 9, cellPadding: 2.5 },
                    margin: { left: margin, right: margin }
                });
                currentY = doc.lastAutoTable.finalY + 8;
            });
            currentY += 4;
        }

        // Equipment
        if (currentY > 230) { doc.addPage(); currentY = 20; }
        doc.setFontSize(11);
        doc.setTextColor(16, 185, 129);
        doc.setFont('helvetica', 'bold');
        doc.text('KIT / EQUIPMENT', margin, currentY);
        currentY += 6;
        const eq = cs.equipment || {};
        const kitData = [];
        if (eq.as_per_dop) {
            kitData.push(['Equipment details', 'As Per the DOP and supporting crew']);
        } else {
            if (eq.cameras && eq.cameras.length > 0) {
                eq.cameras.forEach((c, idx) => {
                    kitData.push([idx === 0 ? 'Camera Equipment' : '', `${c.type || '—'}: ${c.desc || '—'}`]);
                });
            } else {
                kitData.push([`Camera (${eq.camera_type || '—'})`, eq.camera_desc || '—']);
            }
            if (eq.audios && eq.audios.length > 0) {
                eq.audios.forEach((a, idx) => {
                    kitData.push([idx === 0 ? 'Audio/Sound Equipment' : '', `${a.type || '—'}: ${a.desc || '—'}`]);
                });
            } else {
                kitData.push([`Audio (${eq.audio_type || '—'})`, eq.audio_desc || '—']);
            }
            kitData.push(['Lenses', eq.lenses_desc || '—']);
            kitData.push(['Lighting Kit', eq.lighting_desc || '—']);
            kitData.push(['Rigs', eq.rigs_desc || '—']);
            kitData.push(['Other', eq.other_desc || '—']);
        }
        doc.autoTable({
            startY: currentY,
            body: kitData,
            theme: 'plain',
            styles: { fontSize: 9, cellPadding: 2 },
            columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50 } },
            margin: { left: margin, right: margin }
        });
        currentY = doc.lastAutoTable.finalY + 10;

        // Travel & Vehicles
        if (currentY > 220) { doc.addPage(); currentY = 20; }
        doc.setFontSize(11);
        doc.setTextColor(16, 185, 129);
        doc.setFont('helvetica', 'bold');
        doc.text('TRAVEL AND VEHICLES', margin, currentY);
        currentY += 6;

        const travel = cs.travel || {};
        
        // Flights
        if (travel.flights && travel.flights.length > 0) {
            doc.setFontSize(9);
            doc.setTextColor(50, 50, 50);
            doc.text('Flight Details:', margin, currentY);
            currentY += 4;
            const flightDataRows = travel.flights.map(f => [
                f.name || '—',
                f.surname || '—',
                f.flight_number || '—',
                f.airline || '—',
                f.dep_date || '—',
                f.dep_time || '—',
                f.arr_date || '—',
                f.arr_time || '—'
            ]);
            doc.autoTable({
                startY: currentY,
                head: [['Name', 'Surname', 'Flight No', 'Airline', 'Dep Date', 'Dep Time', 'Arr Date', 'Arr Time']],
                body: flightDataRows,
                theme: 'striped',
                headStyles: { fillColor: [16, 185, 129], textColor: 255 },
                styles: { fontSize: 8, cellPadding: 2 },
                margin: { left: margin, right: margin }
            });
            currentY = doc.lastAutoTable.finalY + 6;
        }

        // Accommodation
        if (travel.accoms && travel.accoms.length > 0) {
            if (currentY > 240) { doc.addPage(); currentY = 20; }
            doc.setFontSize(9);
            doc.setTextColor(50, 50, 50);
            doc.text('Accommodation Details:', margin, currentY);
            currentY += 4;
            const accomDataRows = travel.accoms.map(a => [a.name || '—', a.surname || '—', a.location || '—', `${a.from_date || '—'} to ${a.to_date || '—'}`]);
            doc.autoTable({
                startY: currentY,
                head: [['Name', 'Surname', 'Location', 'Dates']],
                body: accomDataRows,
                theme: 'striped',
                headStyles: { fillColor: [16, 185, 129], textColor: 255 },
                styles: { fontSize: 8.5, cellPadding: 2 },
                margin: { left: margin, right: margin }
            });
            currentY = doc.lastAutoTable.finalY + 6;
        }

        // Transports
        if (travel.transports && travel.transports.length > 0) {
            if (currentY > 240) { doc.addPage(); currentY = 20; }
            doc.setFontSize(9);
            doc.setTextColor(50, 50, 50);
            doc.text('Transport Details:', margin, currentY);
            currentY += 4;
            const transportDataRows = travel.transports.map(t => [
                `${t.name || ''} ${t.surname || ''}`.trim(),
                t.driver || '—',
                `Outbound: ${t.from_loc || '—'} -> ${t.to_loc || '—'}\nReturn: ${t.return_from_loc || '—'} -> ${t.return_to_loc || '—'}`,
                `Outbound: ${t.from_date || '—'} @ ${t.from_time || '—'}\nReturn: ${t.to_date || '—'} @ ${t.to_time || '—'}`
            ]);
            doc.autoTable({
                startY: currentY,
                head: [['Passenger', 'Driver', 'Route Details', 'Schedule (Date & Time)']],
                body: transportDataRows,
                theme: 'striped',
                headStyles: { fillColor: [16, 185, 129], textColor: 255 },
                styles: { fontSize: 8.5, cellPadding: 2 },
                margin: { left: margin, right: margin }
            });
            currentY = doc.lastAutoTable.finalY + 6;
        }

        return doc;
    } catch (err) {
        console.error('Call Sheet PDF generation failed:', err);
        throw err;
    }
};

window.downloadCallSheetPDF = async (prop) => {
    const sub = prop || window.currentProposal;
    if (!sub) {
        alert("No proposal data loaded.");
        return;
    }
    const loadingOverlay = document.getElementById('loadingOverlay');
    if (loadingOverlay) {
        loadingOverlay.classList.add('active');
        document.getElementById('loadingHeading').textContent = 'Generating PDF';
        document.getElementById('loadingSubtext').textContent = 'Please wait while we prepare your Call Sheet PDF...';
    }
    try {
        const doc = await window.buildCallSheetPDFDocument(sub);
        const blob = doc.output('blob');
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `Call_Sheet_${sub.commissionNumber || sub.id}_${Date.now()}.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        if (loadingOverlay) loadingOverlay.classList.remove('active');
    } catch (err) {
        console.error('Failed to download Call Sheet PDF:', err);
        alert('Failed to generate and download Call sheet PDF.');
        if (loadingOverlay) loadingOverlay.classList.remove('active');
    }
};


window.downloadProposalPDF = async () => {
    const sub = window.currentProposal;
    if (!sub) {
        alert("No proposal data loaded.");
        return;
    }
    if (sub._isRestrictedView) {
        alert("Download is disabled for this view.");
        return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4', compress: true });
    const pageWidth = doc.internal.pageSize.getWidth();
    const loadingOverlay = document.getElementById('loadingOverlay');

    if (loadingOverlay) {
        loadingOverlay.classList.add('active');
        document.getElementById('loadingHeading').textContent = 'Generating PDF';
        document.getElementById('loadingSubtext').textContent = 'Please wait while we prepare your document...';
    }

    const normalizeParagraphs = (text) => {
        if (!text) return '';
        let normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
        const paragraphs = normalized.split(/\n{2,}/);
        return paragraphs
            .map(p => p.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim())
            .filter(p => p !== '')
            .join('\n\n');
    };

    try {
        const margin = 15;
        let currentY = 15;

        // 1. BRANDING LOGOS
        // Top Left: CAP Logo BLACK
        if (typeof CAP_LOGO_B64 !== 'undefined' && CAP_LOGO_B64) {
            const props = doc.getImageProperties(CAP_LOGO_B64);
            const caWidth = 40;
            const caHeight = caWidth * (props.height / props.width);
            doc.addImage(CAP_LOGO_B64, 'PNG', margin, currentY, caWidth, caHeight);
        }

        // Top Right: CB Logo NEW
        if (typeof CB_LOGO_B64 !== 'undefined' && CB_LOGO_B64) {
            const props = doc.getImageProperties(CB_LOGO_B64);
            const cbWidth = 25;
            const cbHeight = cbWidth * (props.height / props.width);
            doc.addImage(CB_LOGO_B64, 'PNG', pageWidth - margin - cbWidth, currentY, cbWidth, cbHeight);
        }
        
        currentY = 42;

        doc.setFontSize(22);
        doc.setTextColor(0, 143, 190);
        doc.setFont('helvetica', 'bold');
        doc.text('STORY PROPOSAL', pageWidth / 2, currentY, { align: 'center' });
        currentY += 12;

        // Metadata table
        const date = sub.submittedAt ? (sub.submittedAt._seconds ? new Date(sub.submittedAt._seconds * 1000) : new Date(sub.submittedAt)) : new Date();
        const submitter = (sub.submittedByName && sub.submittedBySurname) ? `${sub.submittedByName} ${sub.submittedBySurname}` : (sub.historicalSubmitterName || sub.submittedByEmail);
        
        const metadata = [
            ['Story Title', sub.story_title || 'Untitled'],
            ['Commission No', sub.commissionNumber || 'N/A'],
            ['Producer', submitter],
            ['Submitted Date', date.toLocaleDateString()],
            ['Location', sub._isRestrictedView ? '—' : ((Array.isArray(sub.locations) && sub.locations.length > 0) ? sub.locations.map(l => `${l.country || ''}${l.province ? ` / ${l.province}` : ''}`).join(', ') : `${sub.country || '—'} / ${sub.province || '—'}`)]
        ];

        doc.autoTable({
            startY: currentY,
            body: metadata,
            theme: 'striped',
            styles: { fontSize: 10, cellPadding: 2 },
            columnStyles: { 0: { fontStyle: 'bold', cellWidth: 40 } },
            margin: { left: margin, right: margin }
        });
        currentY = doc.lastAutoTable.finalY + 12;

        // Sections
        const addSection = (title, content) => {
            if (!content) return;
            
            // Clean HTML tags and normalize paragraphs
            const cleanContent = content.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]*>/g, '');
            const normalized = normalizeParagraphs(cleanContent);
            if (!normalized) return;

            if (currentY > 260) { doc.addPage(); currentY = 20; }
            doc.setFontSize(12);
            doc.setTextColor(0, 143, 190);
            doc.setFont('helvetica', 'bold');
            doc.text(title.toUpperCase(), margin, currentY);
            currentY += 8;

            doc.setFontSize(10);
            doc.setTextColor(33, 33, 33);
            doc.setFont('helvetica', 'normal');
            
            const paragraphs = normalized.split('\n\n');
            const bottomMargin = 270;
            const lineHeight = 5.5;

            for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
                const lines = doc.splitTextToSize(paragraphs[pIdx], pageWidth - (margin * 2));
                for (let lIdx = 0; lIdx < lines.length; lIdx++) {
                    if (currentY > bottomMargin) {
                        doc.addPage();
                        currentY = 20;
                        doc.setFontSize(10);
                        doc.setTextColor(33, 33, 33);
                        doc.setFont('helvetica', 'normal');
                    }
                    doc.text(lines[lIdx], margin, currentY);
                    currentY += lineHeight;
                }
                currentY += 4; // Space between paragraphs
            }
            currentY += 6; // Space after section
        };

        addSection('One Liner', sub.one_liner);
        addSection('Story Summary', sub.summary || '');

        if (!sub._isRestrictedView && sub.extra_budget === 'yes' && Array.isArray(sub.budgetItems) && sub.budgetItems.length > 0) {
            const validBudgets = sub.budgetItems.filter(b => b);
            if (validBudgets.length > 0) {
                if (currentY > 250) { doc.addPage(); currentY = 20; }
                doc.setFontSize(12);
                doc.setTextColor(0, 143, 190);
                doc.setFont('helvetica', 'bold');
                doc.text('EXTRA BUDGET ITEMS', margin, currentY);
                currentY += 8;
                
                doc.autoTable({
                    startY: currentY,
                    head: [['Item', 'Reason']],
                    body: validBudgets.map(b => [b.item || '', b.reason || '']),
                    theme: 'striped',
                    headStyles: { fillColor: [0, 143, 190], textColor: 255 },
                    styles: { fontSize: 9 },
                    margin: { left: margin, right: margin }
                });
                currentY = doc.lastAutoTable.finalY + 12;
            }
        }

        // Case Studies (with POPIA Protection)
        if (!sub._isRestrictedView && sub.caseStudies && (Array.isArray(sub.caseStudies) ? sub.caseStudies.length > 0 : String(sub.caseStudies).trim().length > 0)) {
            if (currentY > 250) { doc.addPage(); currentY = 20; }
            doc.setFontSize(12);
            doc.setTextColor(0, 143, 190);
            doc.setFont('helvetica', 'bold');
            doc.text('CASE STUDIES (POPIA PROTECTED)', margin, currentY);
            currentY += 8;
            
            if (Array.isArray(sub.caseStudies)) {
                const validCaseStudies = sub.caseStudies.filter(cs => cs);
                doc.autoTable({
                    startY: currentY,
                    head: [['Name', 'Role / Relation', 'Contact Details']],
                    body: validCaseStudies.map(cs => {
                        const name = typeof cs === 'string' ? cs : `${cs.name || ''} ${cs.surname || ''}`.trim();
                        const role = (typeof cs === 'object' && cs.role) || 'Case Study';
                        if (typeof cs === 'object' && cs.confidential) {
                            return [name, role, '[CONFIDENTIAL - POPIA Protected Source]'];
                        }
                        const contact = typeof cs === 'object' ? [cs.phone, cs.email].filter(Boolean).join(' | ') : '';
                        return [name, role, contact || '—'];
                    }),
                    theme: 'striped',
                    styles: { fontSize: 9 },
                    headStyles: { fillColor: [0, 143, 190], textColor: 255 },
                    margin: { left: margin, right: margin }
                });
                currentY = doc.lastAutoTable.finalY + 12;
            } else {
                doc.setFontSize(10);
                doc.setFont('helvetica', 'normal');
                doc.setTextColor(50, 50, 50);
                const splitText = doc.splitTextToSize(String(sub.caseStudies), doc.internal.pageSize.getWidth() - (margin * 2));
                doc.text(splitText, margin, currentY);
                currentY += (splitText.length * 5) + 12;
            }
        }

        // Experts
        if (sub.experts && (Array.isArray(sub.experts) ? sub.experts.length > 0 : String(sub.experts).trim().length > 0)) {
            if (currentY > 250) { doc.addPage(); currentY = 20; }
            doc.setFontSize(12);
            doc.setTextColor(0, 143, 190);
            doc.setFont('helvetica', 'bold');
            doc.text('EXPERTS', margin, currentY);
            currentY += 8;
            
            if (Array.isArray(sub.experts)) {
                const validExperts = sub.experts.filter(ex => ex);
                doc.autoTable({
                    startY: currentY,
                    head: [['Name', 'Role / Affiliation', 'Contact Details']],
                    body: validExperts.map(ex => {
                        const name = typeof ex === 'string' ? ex : `${ex.name || ''} ${ex.surname || ''}`.trim();
                        const role = (typeof ex === 'object' && ex.role) || 'Expert';
                        const contact = typeof ex === 'object' ? [ex.phone, ex.email].filter(Boolean).join(' | ') : '';
                        return [name, role, contact || '—'];
                    }),
                    theme: 'striped',
                    styles: { fontSize: 9 },
                    headStyles: { fillColor: [0, 143, 190], textColor: 255 },
                    margin: { left: margin, right: margin }
                });
                currentY = doc.lastAutoTable.finalY + 12;
            } else {
                doc.setFontSize(10);
                doc.setFont('helvetica', 'normal');
                doc.setTextColor(50, 50, 50);
                const splitText = doc.splitTextToSize(String(sub.experts), doc.internal.pageSize.getWidth() - (margin * 2));
                doc.text(splitText, margin, currentY);
                currentY += (splitText.length * 5) + 12;
            }
        }

        // Team / Insert Details
        if (!sub._isRestrictedView && sub.details) {
            if (currentY > 250) { doc.addPage(); currentY = 20; }
            doc.setFontSize(12);
            doc.setTextColor(0, 143, 190);
            doc.setFont('helvetica', 'bold');
            doc.text('INSERT DETAILS / TEAM', margin, currentY);
            currentY += 8;
            
            const getFullName = (obj) => {
                if (typeof obj === 'object' && obj !== null) return `${obj.name || ''} ${obj.surname || ''}`.trim();
                return (obj || '').toString().trim();
            };

            const team = [
                ['Presenter', sub.details.presenter || '—'],
                ['DOP', getFullName(sub.details.dop) || '—'],
                ['Sound', getFullName(sub.details.sound) || '—'],
                ['Offline Editor', getFullName(sub.details.offline_editor) || '—'],
                ['Online Editor', getFullName(sub.details.online_editor) || '—'],
                ['Audio Final Mix', getFullName(sub.details.audio_final_mix) || '—']
            ];
            
            doc.autoTable({
                startY: currentY,
                body: team,
                theme: 'plain',
                styles: { fontSize: 10 },
                columnStyles: { 0: { fontStyle: 'bold', cellWidth: 40 } },
                margin: { left: margin, right: margin }
            });
        }

        const blob = doc.output('blob');
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `Story_Proposal_${sub.commissionNumber || sub.id}_${Date.now()}.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        if (loadingOverlay) loadingOverlay.classList.remove('active');
    } catch (err) {
        console.error('PDF generation failed:', err);
        alert('Failed to generate simplified PDF. Please try again.');
        if (loadingOverlay) loadingOverlay.classList.remove('active');
    }
};

// --- GOOGLE MAPS INTEGRATION FOR CALL SHEET ADDRESS SELECT ---
let map = null;
let marker = null;
let autocomplete = null;
let geocoder = null;
let activeAddressInput = null;
let leafletMap = null;
let leafletMarker = null;
let debounceTimer = null;

function initLeafletMap() {
    if (leafletMap) return;
    const defaultPos = [-26.2041, 28.0473]; // Johannesburg default
    leafletMap = L.map('csMapContainer').setView(defaultPos, 12);
    
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
        subdomains: 'abcd',
        maxZoom: 20
    }).addTo(leafletMap);
    
    leafletMarker = L.marker(defaultPos, { draggable: true }).addTo(leafletMap);
    
    leafletMarker.on('dragend', () => {
        const latLng = leafletMarker.getLatLng();
        reverseGeocodeNominatim(latLng.lat, latLng.lng);
    });
    
    leafletMap.on('click', (e) => {
        const latLng = e.latlng;
        setLeafletMarkerPosition([latLng.lat, latLng.lng]);
        reverseGeocodeNominatim(latLng.lat, latLng.lng);
    });
}

function setLeafletMarkerPosition(pos) {
    if (leafletMarker) {
        leafletMarker.setLatLng(pos);
    }
}

function geocodeAddressNominatim(address) {
    fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(address)}&limit=1`)
        .then(res => res.json())
        .then(data => {
            if (data && data.length > 0) {
                const lat = parseFloat(data[0].lat);
                const lon = parseFloat(data[0].lon);
                const pos = [lat, lon];
                leafletMap.setView(pos, 16);
                setLeafletMarkerPosition(pos);
                document.getElementById('csMapSelectedAddress').value = data[0].display_name;
            }
        })
        .catch(err => {
            console.error("Nominatim geocoding error:", err);
        });
}

function reverseGeocodeNominatim(lat, lon) {
    fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`)
        .then(res => res.json())
        .then(data => {
            if (data && data.display_name) {
                document.getElementById('csMapSelectedAddress').value = data.display_name;
                document.getElementById('csMapSearchInput').value = data.display_name;
            } else {
                document.getElementById('csMapSelectedAddress').value = `${lat}, ${lon}`;
            }
        })
        .catch(err => {
            console.error("Nominatim reverse geocode error:", err);
            document.getElementById('csMapSelectedAddress').value = `${lat}, ${lon}`;
        });
}

// Search Suggestions dropdown logic
const searchInput = document.getElementById('csMapSearchInput');
const suggestionsContainer = document.getElementById('csMapSuggestions');

if (searchInput && suggestionsContainer) {
    searchInput.addEventListener('input', () => {
        clearTimeout(debounceTimer);
        const query = searchInput.value.trim();
        if (!query) {
            suggestionsContainer.style.display = 'none';
            return;
        }
        debounceTimer = setTimeout(() => {
            fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&limit=5&addressdetails=1`)
                .then(res => res.json())
                .then(data => {
                    suggestionsContainer.innerHTML = '';
                    if (data && data.length > 0) {
                        suggestionsContainer.style.display = 'block';
                        data.forEach(item => {
                            const div = document.createElement('div');
                            div.style.padding = '0.75rem';
                            div.style.cursor = 'pointer';
                            div.style.borderBottom = '1px solid var(--border)';
                            div.style.color = 'var(--text-main)';
                            div.style.fontSize = '0.85rem';
                            div.innerText = item.display_name;
                            div.addEventListener('mouseenter', () => {
                                div.style.background = 'rgba(255, 255, 255, 0.05)';
                            });
                            div.addEventListener('mouseleave', () => {
                                div.style.background = 'none';
                            });
                            div.addEventListener('click', () => {
                                const lat = parseFloat(item.lat);
                                const lon = parseFloat(item.lon);
                                const pos = [lat, lon];
                                leafletMap.setView(pos, 16);
                                setLeafletMarkerPosition(pos);
                                
                                document.getElementById('csMapSelectedAddress').value = item.display_name;
                                searchInput.value = item.display_name;
                                suggestionsContainer.style.display = 'none';
                            });
                            suggestionsContainer.appendChild(div);
                        });
                    } else {
                        suggestionsContainer.style.display = 'none';
                    }
                })
                .catch(err => {
                    console.error("Nominatim search error:", err);
                });
        }, 300);
    });

    // Close suggestions dropdown when clicking outside
    document.addEventListener('click', (e) => {
        if (e.target !== searchInput && e.target !== suggestionsContainer) {
            suggestionsContainer.style.display = 'none';
        }
    });
}

window.openMapModal = function(inputElement) {
    activeAddressInput = inputElement;
    const currentAddr = inputElement.value || '';
    
    document.getElementById('csMapSelectedAddress').value = currentAddr;
    document.getElementById('csMapSearchInput').value = currentAddr;
    
    const modal = document.getElementById('csMapModal');
    modal.classList.add('active');
    
    initLeafletMap();
    
    setTimeout(() => {
        if (leafletMap) {
            leafletMap.invalidateSize();
            if (currentAddr) {
                geocodeAddressNominatim(currentAddr);
            } else {
                if (navigator.geolocation) {
                    navigator.geolocation.getCurrentPosition((pos) => {
                        const userPos = [pos.coords.latitude, pos.coords.longitude];
                        leafletMap.setView(userPos, 14);
                        setLeafletMarkerPosition(userPos);
                    }, () => {
                        const defaultPos = [-26.2041, 28.0473];
                        leafletMap.setView(defaultPos, 12);
                        setLeafletMarkerPosition(defaultPos);
                    });
                } else {
                    const defaultPos = [-26.2041, 28.0473];
                    leafletMap.setView(defaultPos, 12);
                    setLeafletMarkerPosition(defaultPos);
                }
            }
        }
    }, 200);
};

function closeMapModal() {
    document.getElementById('csMapModal').classList.remove('active');
}

document.getElementById('csMapModalCloseBtn').onclick = closeMapModal;
document.getElementById('csMapModalCancelBtn').onclick = closeMapModal;
document.getElementById('csMapModalConfirmBtn').onclick = () => {
    if (activeAddressInput) {
        activeAddressInput.value = document.getElementById('csMapSelectedAddress').value;
        activeAddressInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    closeMapModal();
};
});
