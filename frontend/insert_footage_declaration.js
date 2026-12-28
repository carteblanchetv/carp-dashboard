// insert_footage_declaration.js
// VERSION: 5.3.5 (Auth-Ready Init, Auto Edit Mode & Error Surfacing)

function initInsertFootageDeclaration() {
    console.log('Script loaded: insert_footage_declaration.js 5.3.5');
    const tableBody = document.getElementById('footageTableBody');
    const addRowBtn = document.getElementById('addRowBtn');
    const form = document.getElementById('insertFootageForm');
    const loadingOverlay = document.getElementById('loadingOverlay');

    const urlParams = new URLSearchParams(window.location.search);
    let submissionId = urlParams.get('id');
    const projectComm = urlParams.get('comm');
    const projectStory = urlParams.get('story');
    const projectId = urlParams.get('project');
    const projectDelivery = urlParams.get('delivery');
    const projectProducer = urlParams.get('producer');
    
    let isEditMode = !!submissionId;
    let hasExistingFiles = false;

    const backBtn = document.getElementById('backToProposalBtn');
    const backToId = projectId || submissionId;
    console.log("[DEBUG] Back Button Logic - ID:", backToId, "Btn exists:", !!backBtn);
    if (backBtn && backToId) {
        backBtn.classList.remove('hidden');
        backBtn.style.display = 'flex';
        backBtn.href = `proposal.html?id=${backToId}&view=preview`;
    }

    const headerBackBtn = document.getElementById('headerBackToProposalBtn');
    if (headerBackBtn && backToId) {
        headerBackBtn.classList.remove('hidden');
        headerBackBtn.style.display = 'inline-flex';
        headerBackBtn.href = `proposal.html?id=${backToId}&view=preview`;
    }

    const footerBackBtn = document.getElementById('footerBackBtn');
    if (footerBackBtn && backToId) {
        footerBackBtn.href = `proposal.html?id=${backToId}&view=preview`;
        footerBackBtn.textContent = '← Back to Proposal';
    }

    // Pre-fill from project
    if (projectComm) document.getElementById('commission_number').value = projectComm;
    if (projectStory) document.getElementById('story_name').value = decodeURIComponent(projectStory);
    if (projectDelivery) {
        document.getElementById('delivery_date').value = projectDelivery;
    } else if (document.getElementById('delivery_date') && !document.getElementById('delivery_date').value) {
        document.getElementById('delivery_date').value = new Date().toISOString().split('T')[0];
    }
    
    // Wait for Firebase Auth module to initialize and restore the user session before making authenticated API calls
    const waitForAuth = async () => {
        const deadline = Date.now() + 8000;
        while ((!window.auth || typeof window.auth.getUser !== 'function') && Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 50));
        }
        if (window.auth && typeof window.auth.getUser === 'function') {
            await window.auth.getUser();
        }
    };
    const authReadyPromise = waitForAuth();

    // --- STORY DELIVERABLES BAR ---
    const loadProjectForBar = async () => {
        const idToUse = projectId || submissionId; // submissionId might be from edit mode
        if (!idToUse) return;
        try {
            await authReadyPromise;
            const res = await window.auth.fetchWithAuth(`/api/get-submission/${idToUse}`);
            const result = await res.json();
            if (result.success) {
                const sub = result.submission;
                const assets = result.linkedAssets || [];
                const existingFootage = assets.find(a => a.formType === 'insert_footage');
                const existingScript = assets.find(a => a.formType === 'final_script');

                // If opened in create mode for a project that already has a footage declaration, switch to edit mode
                if (!isEditMode && existingFootage && existingFootage.id) {
                    const redirectParams = new URLSearchParams(window.location.search);
                    redirectParams.set('id', existingFootage.id);
                    if (!redirectParams.get('project') && sub.id) {
                        redirectParams.set('project', sub.id);
                    }
                    window.location.replace(`${window.location.pathname}?${redirectParams.toString()}`);
                    return;
                }

                const isCommissioned = sub.status === 'accepted' || sub.status === 'paid';
                const phaseBar = document.getElementById('productionPhaseBar');
                if (phaseBar && isCommissioned) {
                    phaseBar.classList.remove('hidden');
                    if (sub._isRestrictedView) {
                        const btnFootageDec = document.getElementById('btnFootageDec');
                        const btnCallSheet = document.getElementById('btnCallSheet');
                        if (btnFootageDec) btnFootageDec.style.display = 'none';
                        if (btnCallSheet) btnCallSheet.style.display = 'none';
                    }

                    document.getElementById('btnFootageDec').onclick = () => {
                        if (isEditMode && submissionId === existingFootage?.id) {
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                        } else if (existingFootage) {
                            window.location.href = `insert_footage_declaration.html?id=${existingFootage.id}&project=${sub.id}`;
                        } else {
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                        }
                    };
                    document.getElementById('btnCallSheet').onclick = () => {
                        window.location.href = `proposal.html?id=${sub.id}#CallSheet`;
                    };
                    document.getElementById('btnFinalScript').onclick = () => {
                        const url = existingScript 
                            ? `final_script.html?id=${sub.id}&assetId=${existingScript.id}` 
                            : `final_script.html?id=${sub.id}`;
                        window.location.href = url;
                    };
                }
            }
        } catch (e) {
            console.warn("Failed to load project for action bar", e);
        }
    };
    loadProjectForBar();
    
    // Producers logic moved inside autofillProfile to ensure list is loaded first

    // Load Producers and Auto-populate
    const autofillProfile = async () => {
        const producerSelect = document.getElementById('producer_name');
        try {
            await authReadyPromise;
            // 1. Fetch All Producers
            const [producersRes, profileRes] = await Promise.all([
                window.auth.fetchWithAuth('/api/list-producers'),
                window.auth.fetchWithAuth('/api/profile')
            ]);

            const pResult = await producersRes.json();
            const profResult = await profileRes.json();

            if (pResult.success && producerSelect) {
                pResult.producers.forEach(p => {
                    const opt = document.createElement('option');
                    opt.value = `${p.name} ${p.surname}`.trim();
                    opt.textContent = `${p.name} ${p.surname}`.trim();
                    producerSelect.appendChild(opt);
                });
            }

            // 2. Select Producer
            if (projectProducer && producerSelect) {
                const decProducer = decodeURIComponent(projectProducer);
                // Ensure the producer exists in options, if not add it
                let found = false;
                Array.from(producerSelect.options).forEach(opt => {
                    if (opt.value === decProducer) found = true;
                });
                if (!found) {
                    const opt = document.createElement('option');
                    opt.value = decProducer;
                    opt.textContent = decProducer;
                    producerSelect.appendChild(opt);
                }
                producerSelect.value = decProducer;
            } else if (profResult.success && profResult.name && producerSelect) {
                const fullName = `${profResult.name} ${profResult.surname}`.trim();
                producerSelect.value = fullName;
            }
        } catch (err) {
            console.warn('Producers load/autofill failed:', err);
        }
    };
    const producersPromise = autofillProfile();

    // --- EXISTING FILES LOGIC (EDIT MODE) ---
    async function deleteExistingFile(storagePath) {
        if (!confirm('Are you sure you want to delete this file? This cannot be undone.')) return;
        
        try {
            loadingOverlay.classList.add('active');
            const response = await window.auth.fetchWithAuth('/api/delete-file', {
                method: 'POST',
                body: JSON.stringify({ id: submissionId, path: storagePath })
            });
            const result = await response.json();
            if (result.success) {
                location.reload(); // Refresh to show updated list
            } else {
                throw new Error(result.error);
            }
        } catch (err) {
            alert('Delete failed: ' + err.message);
            loadingOverlay.classList.remove('active');
        }
    }

    async function viewExistingFile(storagePath) {
        try {
            loadingOverlay.classList.add('active');
            document.getElementById('loadingHeading').textContent = "Opening File...";
            const response = await window.auth.fetchWithAuth(`/api/get-file?id=${submissionId}&path=${encodeURIComponent(storagePath)}`);
            
            if (!response.ok) throw new Error('File access denied or not found');
            
            const blob = await response.blob();
            const url = window.URL.createObjectURL(blob);
            window.open(url, '_blank');
            loadingOverlay.classList.remove('active');
        } catch (error) {
            console.error('View error:', error);
            alert('Could not open file: ' + error.message);
            loadingOverlay.classList.remove('active');
        }
    }

    async function mergePDFs(declarationArrayBuffer, uploadedFiles) {
        console.log('Merging PDFs...');
        const { PDFDocument } = PDFLib;
        const mergedPdf = await PDFDocument.create();

        // 1. Add Declaration Pages
        const declarationPdf = await PDFDocument.load(declarationArrayBuffer);
        const declarationPages = await mergedPdf.copyPages(declarationPdf, declarationPdf.getPageIndices());
        declarationPages.forEach(page => mergedPdf.addPage(page));

        // 2. Add Uploaded Files
        for (const file of uploadedFiles) {
            try {
                const fileArrayBuffer = await file.arrayBuffer();
                const externalPdf = await PDFDocument.load(fileArrayBuffer);
                const externalPages = await mergedPdf.copyPages(externalPdf, externalPdf.getPageIndices());
                externalPages.forEach(page => mergedPdf.addPage(page));
            } catch (err) {
                console.error(`Error loading file ${file.name}:`, err);
            }
        }

        return await mergedPdf.save();
    }

    const INITIAL_ROWS = 10;
    const DEFAULT_CONTACT = "";
    let signedAgreementContacts = [];

    function normalizeSourceName(val) {
        if (!val || typeof val !== 'string') return '';
        const primary = val.split(/[\u25B8\u25BA\u25B6\u2192>]/)[0];
        return primary
            .normalize('NFC')
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function lookupSignedAgreementContact(source) {
        const normSource = normalizeSourceName(source);
        if (!normSource || normSource.length < 2 || signedAgreementContacts.length === 0) return null;

        const commStr = String(document.getElementById('commission_number')?.value || '').trim();
        const storyStr = String(document.getElementById('story_name')?.value || '').trim().toLowerCase();
        let best = null;
        let bestScore = 0;

        for (const entry of signedAgreementContacts) {
            if (!entry.contact) continue;
            let nameScore = 0;
            for (const n of (entry.normNames || [])) {
                if (n === normSource) {
                    nameScore = Math.max(nameScore, 100);
                } else if (normSource.length >= 4 && n.length >= 4 && (n.includes(normSource) || normSource.includes(n))) {
                    nameScore = Math.max(nameScore, 70);
                }
            }
            if (nameScore === 0) continue;

            let score = nameScore;
            if (commStr && entry.commissionNumber && entry.commissionNumber === commStr) score += 30;
            if (storyStr && entry.storyName && (entry.storyName.includes(storyStr) || storyStr.includes(entry.storyName))) score += 15;
            if (entry.status === 'APPROVED') score += 10;
            if (entry.email) score += 20;
            else if (entry.phone) score += 10;

            if (score > bestScore) {
                bestScore = score;
                best = entry;
            }
        }
        return best;
    }

    function markContactNeedsManual(contactInput, needed) {
        if (!contactInput) return;
        if (needed) {
            contactInput.style.borderColor = '#f59e0b';
            contactInput.style.backgroundColor = 'rgba(245, 158, 11, 0.08)';
            contactInput.placeholder = 'Enter contact manually';
            contactInput.title = 'No signed Footage Agreement email found for this Source — please enter manually.';
        } else {
            contactInput.style.borderColor = '';
            contactInput.style.backgroundColor = '';
            contactInput.placeholder = 'Auto-filled or enter manually';
            contactInput.title = contactInput.dataset.autoFilled === 'true' ? 'Auto-filled from signed Footage Agreement' : '';
        }
    }

    function applyAgreementContactToRow(row) {
        const sourceInput = row.querySelector('input[name="source[]"]');
        const contactInput = row.querySelector('input[name="contact[]"]');
        if (!sourceInput || !contactInput) return false;

        const sourceVal = sourceInput.value.trim();
        if (!sourceVal) {
            markContactNeedsManual(contactInput, false);
            return false;
        }

        const currentContact = contactInput.value.trim();
        const canOverwrite = !currentContact || contactInput.dataset.autoFilled === 'true' || /^as per attached agreement$/i.test(currentContact);
        const match = lookupSignedAgreementContact(sourceVal);

        if (match && match.contact && canOverwrite) {
            contactInput.value = match.contact;
            contactInput.dataset.autoFilled = 'true';
            markContactNeedsManual(contactInput, false);
            return true;
        }
        if (!contactInput.value.trim()) {
            contactInput.dataset.autoFilled = '';
            markContactNeedsManual(contactInput, true);
        } else {
            markContactNeedsManual(contactInput, false);
        }
        return false;
    }

    (async function fetchSignedAgreementContacts() {
        try {
            const res = await window.auth.fetchWithAuth('/api/footage-agreement-contacts');
            const result = await res.json();
            if (result.success && Array.isArray(result.agreements)) {
                signedAgreementContacts = result.agreements;
            }
        } catch (err) {
            console.warn('Could not load signed footage agreement contacts:', err);
        }
    })();

    function sanitizePdfText(value) {
        if (value === null || value === undefined) return '';
        if (typeof value === 'object') return '';
        return String(value)
            .normalize('NFC')
            .replace(/[\u25B8\u25BA\u25B6\u2192\u279C\u27A4\u203A\u00BB]/g, '>')
            .replace(/[\u25C2\u25C4\u25C0\u2190\u2039\u00AB]/g, '<')
            .replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'")
            .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
            .replace(/[\u2010-\u2015\u2212]/g, '-')
            .replace(/\u2026/g, '...')
            .replace(/[\u2022\u2023\u2219\u25E6\u00B7]/g, '-')
            .replace(/\u00D7/g, 'x')
            .replace(/\u00F7/g, '/')
            .replace(/\u2122/g, '(TM)')
            .replace(/\u00A9/g, '(c)')
            .replace(/\u00AE/g, '(R)')
            .replace(/[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g, ' ')
            .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
            .replace(/[^\x09\x0A\x0D\x20-\x7E\xA1-\xFF]/g, '');
    }

    function formatSA(val) {
        if (val.startsWith('0')) return '+27' + val.substring(1);
        return val;
    }

    function formatTimecode(input) {
        let val = input.value.replace(/\D/g, '');
        if (val.length > 6) val = val.slice(0, 6);
        let formatted = '';
        if (val.length > 0) formatted += val.slice(0, 2);
        if (val.length > 2) formatted += ':' + val.slice(2, 4);
        if (val.length > 4) formatted += ':' + val.slice(4, 6);
        input.value = formatted;
    }

    function normalizeTimecode(val) {
        if (!val) return "";
        val = val.trim();
        // Handle Excel AM/PM format (e.g. "12:04:32 AM" -> "00:04:32")
        if (/^\d{1,2}:\d{2}(:\d{2})?\s*(AM|PM)$/i.test(val)) {
            const parts = val.split(/\s+/);
            const timeParts = parts[0].split(':');
            let h = parseInt(timeParts[0]);
            const m = timeParts[1].padStart(2, '0');
            const s = (timeParts[2] || '00').padStart(2, '0');
            const ampm = parts[1].toUpperCase();

            if (ampm === 'PM' && h < 12) h += 12;
            if (ampm === 'AM' && h === 12) h = 0;

            return `${h.toString().padStart(2, '0')}:${m}:${s}`;
        }
        // Handle "0:04:32" -> "00:04:32"
        if (/^\d{1,2}:\d{2}:\d{2}$/.test(val)) {
            const p = val.split(':');
            return `${p[0].padStart(2, '0')}:${p[1].padStart(2, '0')}:${p[2].padStart(2, '0')}`;
        }
        return val;
    }

    function calculateDuration(start, end, displayField) {
        if (!start || !end || start.length < 8 || end.length < 8) {
            displayField.value = '00:00:00';
            return;
        }
        const sParts = start.split(':').map(Number);
        const eParts = end.split(':').map(Number);
        const sSecs = sParts[0] * 3600 + sParts[1] * 60 + sParts[2];
        const eSecs = eParts[0] * 3600 + eParts[1] * 60 + eParts[2];
        let diff = Math.max(0, eSecs - sSecs);
        const h = Math.floor(diff / 3600).toString().padStart(2, '0');
        const m = Math.floor((diff % 3600) / 60).toString().padStart(2, '0');
        const s = (diff % 60).toString().padStart(2, '0');
        displayField.value = `${h}:${m}:${s}`;
    }

    function createRow() {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td><select name="type[]" class="table-input"><option value="Video">Video</option><option value="Photo">Photo</option><option value="Newspaper Clipping">Newspaper Clipping</option><option value="Other">Other</option></select></td>
            <td><input type="text" name="clip_name[]" class="table-input"></td>
            <td><input type="text" name="description[]" class="table-input"></td>
            <td><input type="text" name="source[]" class="table-input"></td>
            <td><input type="text" name="contact[]" class="table-input" value="" placeholder="Auto-filled or enter manually" oninput="this.value = formatSA(this.value)"></td>
            <td><select name="agreement[]" class="table-input"><option value="Yes">Yes</option><option value="No">No</option></select></td>
            <td><input type="text" name="tc_in[]" class="table-input tc-input" placeholder="00:00:00"></td>
            <td><input type="text" name="tc_out[]" class="table-input tc-input" placeholder="00:00:00"></td>
            <td><input type="text" name="duration[]" class="table-input duration-display" readonly placeholder="00:00:00"></td>
            <td><select name="licence_req[]" class="table-input"><option value="Yes">Yes</option><option value="No">No</option></select></td>
            <td><select name="licence_period[]" class="table-input"><option value="1 Year">1 Year</option><option value="2 Years">2 Years</option><option value="In Perpetuity">In Perpetuity</option><option value="Other">Other</option></select></td>
            <td><select name="resale[]" class="table-input"><option value="Yes">Yes</option><option value="No" selected>No</option></select></td>
            <td><button type="button" class="remove-btn" title="Remove">&times;</button></td>
        `;
        const sourceInput = row.querySelector('input[name="source[]"]');
        const contactInput = row.querySelector('input[name="contact[]"]');
        if (sourceInput && contactInput) {
            ['blur', 'change'].forEach(evt => {
                sourceInput.addEventListener(evt, () => applyAgreementContactToRow(row));
            });
            contactInput.addEventListener('input', () => {
                contactInput.dataset.autoFilled = '';
                markContactNeedsManual(contactInput, !contactInput.value.trim() && !!sourceInput.value.trim());
            });
        }
        const tcIn = row.querySelector('input[name="tc_in[]"]');
        const tcOut = row.querySelector('input[name="tc_out[]"]');
        const durField = row.querySelector('input[name="duration[]"]');
        [tcIn, tcOut].forEach(input => {
            input.addEventListener('input', (e) => { formatTimecode(e.target); calculateDuration(tcIn.value, tcOut.value, durField); });
        });
        row.querySelector('.remove-btn').addEventListener('click', () => { if (document.querySelectorAll('#footageTableBody tr').length > 1) row.remove(); });
        tableBody.appendChild(row);
        return row; // return the row for programmatic filling
    }

    // --- IMPORT SPREADSHEET LOGIC ---
    const importDataInput = document.getElementById('importDataInput');
    const importDataBtn = document.getElementById('importDataBtn');
    const mappingModal = document.getElementById('mappingModal');
    const mappingContainer = document.getElementById('mappingContainer');
    const mappingCancelBtn = document.getElementById('mappingCancelBtn');
    const mappingConfirmBtn = document.getElementById('mappingConfirmBtn');

    let parsedData = [];
    let fileHeaders = [];

    const systemFields = [
        { id: 'type', label: 'Type (Video/Photo)', type: 'select', aliases: ['type', 'format', 'media'] },
        { id: 'clip_name', label: 'Clip Name', type: 'text', aliases: ['clip', 'name', 'title', 'file', 'clip name'] },
        { id: 'description', label: 'Description', type: 'text', aliases: ['description', 'desc', 'details', 'notes'] },
        { id: 'source', label: 'Footage Source', type: 'text', aliases: ['source', 'provider', 'archive', 'origin'] },
        { id: 'contact', label: 'Contact Info', type: 'text', aliases: ['contact', 'email', 'phone', 'owner'] },
        { id: 'agreement', label: 'Agreement (Yes/No)', type: 'select', aliases: ['agreement', 'agreed', 'release'] },
        { id: 'tc_in', label: 'TC In', type: 'text', aliases: ['tc in', 'timecode in', 'start', 'in'] },
        { id: 'tc_out', label: 'TC Out', type: 'text', aliases: ['tc out', 'timecode out', 'end', 'out'] },
        { id: 'duration', label: 'Duration', type: 'text', aliases: ['duration', 'length', 'dur'] },
        { id: 'licence_req', label: 'Licence Req. (Yes/No)', type: 'select', aliases: ['licence req', 'license required', 'licensed'] },
        { id: 'licence_period', label: 'Licence Period', type: 'select', aliases: ['licence period', 'license term', 'period'] },
        { id: 'resale', label: 'Resale (Yes/No)', type: 'select', aliases: ['resale', 'resell'] }
    ];

    if (importDataBtn && importDataInput) {
        importDataBtn.addEventListener('click', () => {
            importDataInput.click();
        });

        importDataInput.addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            
            if (file.name.endsWith('.csv')) {
                // Parse CSV using PapaParse
                Papa.parse(file, {
                    header: true,
                    skipEmptyLines: true,
                    complete: function(results) {
                        handleParsedData(results.data, results.meta.fields);
                    }
                });
            } else if (file.name.endsWith('.xlsx') || file.name.endsWith('.xls')) {
                // Parse Excel using SheetJS
                reader.onload = function(evt) {
                    const data = evt.target.result;
                    const workbook = XLSX.read(data, { type: 'binary', cellText: true, cellNF: true });
                    const firstSheetName = workbook.SheetNames[0];
                    const worksheet = workbook.Sheets[firstSheetName];
                    const json = XLSX.utils.sheet_to_json(worksheet, { defval: "", raw: false });
                    
                    if (json.length > 0) {
                        const headers = Object.keys(json[0]);
                        handleParsedData(json, headers);
                    } else {
                        alert("The spreadsheet appears to be empty.");
                    }
                };
                reader.readAsBinaryString(file);
            } else if (file.name.endsWith('.docx')) {
                // Parse Word using Mammoth
                reader.onload = function(evt) {
                    const arrayBuffer = evt.target.result;
                    mammoth.convertToHtml({ arrayBuffer: arrayBuffer })
                        .then(function(result) {
                            const html = result.value;
                            const container = document.createElement('div');
                            container.innerHTML = html;
                            const table = container.querySelector('table');
                            
                            if (table) {
                                const rows = Array.from(table.querySelectorAll('tr'));
                                if (rows.length < 1) {
                                    alert("No data found in Word table.");
                                    return;
                                }
                                
                                // Extract headers from first row
                                const headerCells = Array.from(rows[0].querySelectorAll('td, th'));
                                const headers = headerCells.map(cell => cell.textContent.trim());
                                
                                // Extract data from subsequent rows
                                const data = rows.slice(1).map(row => {
                                    const cells = Array.from(row.querySelectorAll('td'));
                                    const rowObj = {};
                                    headers.forEach((header, i) => {
                                        rowObj[header] = cells[i] ? cells[i].textContent.trim() : "";
                                    });
                                    return rowObj;
                                });
                                
                                handleParsedData(data, headers);
                            } else {
                                alert("No table found in the Word document.");
                            }
                        })
                        .catch(function(err) {
                            console.error("Mammoth error:", err);
                            alert("Failed to parse Word document.");
                        });
                };
                reader.readAsArrayBuffer(file);
            } else {
                alert("Unsupported file format. Please upload a CSV, Excel, or Word file.");
            }
            
            // Reset input so the same file can be selected again
            e.target.value = '';
        });
    }

    function handleParsedData(data, headers) {
        if (!data || data.length === 0) {
            alert("No data found in the file.");
            return;
        }
        parsedData = data;
        fileHeaders = headers;
        
        // Build Mapping UI
        mappingContainer.innerHTML = '';
        
        systemFields.forEach(field => {
            // Try to auto-map based on aliases
            let bestMatch = '';
            const lowerAliases = field.aliases.map(a => a.toLowerCase());
            
            for (const header of headers) {
                const lowerHeader = header.toLowerCase().trim();
                if (lowerAliases.some(alias => lowerHeader.includes(alias))) {
                    bestMatch = header;
                    break;
                }
            }

            const row = document.createElement('div');
            row.style.display = 'grid';
            row.style.gridTemplateColumns = '1fr 1fr';
            row.style.gap = '1rem';
            row.style.alignItems = 'center';
            row.style.paddingBottom = '0.5rem';
            row.style.borderBottom = '1px solid var(--border)';

            let optionsHtml = '<option value="">-- Do Not Import --</option>';
            headers.forEach(header => {
                const selected = (header === bestMatch) ? 'selected' : '';
            optionsHtml += `<option value="${header.replace(/"/g, '&quot;')}" ${selected}>${header}</option>`;
        });

        row.innerHTML = `
            <div style="font-weight: 600; font-size: 0.85rem; color: var(--text-main);">${field.label}</div>
            <div>
                <select class="table-input mapping-select" data-field="${field.id}" style="width: 100%; margin: 0;">
                    ${optionsHtml}
                </select>
            </div>
        `;
            mappingContainer.appendChild(row);
        });

        mappingModal.classList.remove('hidden');
    }

    if (mappingCancelBtn) {
        mappingCancelBtn.addEventListener('click', () => {
            mappingModal.classList.add('hidden');
            parsedData = [];
            fileHeaders = [];
        });
    }

    if (mappingConfirmBtn) {
        mappingConfirmBtn.addEventListener('click', () => {
            const mappingSelects = document.querySelectorAll('.mapping-select');
            const map = {};
            mappingSelects.forEach(select => {
                if (select.value) {
                    map[select.getAttribute('data-field')] = select.value;
                }
            });

            // Identify existing empty rows to fill them first
            const existingRows = Array.from(document.querySelectorAll('#footageTableBody tr'));
            let rowCursor = 0;

            const isRowEmpty = (row) => {
                const clipName = row.querySelector('[name="clip_name[]"]')?.value.trim() || '';
                const description = row.querySelector('[name="description[]"]')?.value.trim() || '';
                const source = row.querySelector('[name="source[]"]')?.value.trim() || '';
                return !clipName && !description && !source;
            };

            // Populate Data
            parsedData.forEach(rowData => {
                let targetRow = null;

                // Find next empty row
                while (rowCursor < existingRows.length) {
                    const row = existingRows[rowCursor];
                    if (isRowEmpty(row)) {
                        targetRow = row;
                        rowCursor++;
                        break;
                    }
                    rowCursor++;
                }

                // If no empty row found, create a new one
                if (!targetRow) {
                    targetRow = createRow();
                }
                
                systemFields.forEach(field => {
                    const mappedHeader = map[field.id];
                    const input = targetRow.querySelector(`[name="${field.id}[]"]`);
                    
                    if (input) {
                        if (mappedHeader && rowData[mappedHeader] !== undefined) {
                            let value = rowData[mappedHeader].toString().trim();
                            
                            if (field.type === 'select') {
                                const lowerVal = value.toLowerCase();
                                Array.from(input.options).forEach(opt => {
                                    if (opt.value.toLowerCase() === lowerVal || opt.textContent.toLowerCase() === lowerVal) {
                                        input.value = opt.value;
                                    }
                                });
                            } else {
                                if (field.id === 'tc_in' || field.id === 'tc_out') {
                                    input.value = normalizeTimecode(value);
                                    formatTimecode(input);
                                } else {
                                    input.value = value;
                                }
                            }
                        } else {
                            // Apply Defaults if column is missing or unmapped
                            if (field.id === 'contact') input.value = DEFAULT_CONTACT;
                            if (field.id === 'licence_period') input.value = "1 Year";
                            if (field.id === 'resale') input.value = "No";
                            if (field.id === 'agreement' && !mappedHeader) input.value = "Yes";
                        }
                    }
                });

                // Auto-resolve Contact from signed Footage Agreement if missing/placeholder
                applyAgreementContactToRow(targetRow);

                // Trigger duration calc for the row
                const tcIn = targetRow.querySelector('input[name="tc_in[]"]');
                const tcOut = targetRow.querySelector('input[name="tc_out[]"]');
                const durField = targetRow.querySelector('input[name="duration[]"]');
                if (tcIn && tcOut && durField) {
                    calculateDuration(tcIn.value, tcOut.value, durField);
                }
            });

            mappingModal.classList.add('hidden');
            parsedData = [];
            fileHeaders = [];

            // Scroll back to the top of the table so user can see imported data
            setTimeout(() => {
                document.getElementById('footageDeclarationSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 100);
        });
    }

    async function loadSubmissionData() {
        if (!isEditMode) return;

        
        try {
            loadingOverlay.classList.add('active');
            document.getElementById('loadingHeading').textContent = "Loading...";
            document.getElementById('loadingSubtext').textContent = "Retrieving saved data...";
            const response = await window.auth.fetchWithAuth(`/api/get-submission/${submissionId}`);
            const result = await response.json();
            
            if (result.success) {
                const sub = result.submission;
                hasExistingFiles = sub.files && sub.files.length > 0;
                // Populate Fields (with fallbacks for both snake_case and camelCase)
                form.story_name.value = sub.story_name || sub.storyName || '';
                form.commission_number.value = sub.commission_number || sub.commissionNumber || '';
                form.producer_name.value = sub.producer_name || sub.producerName || '';
                form.delivery_date.value = sub.delivery_date || sub.deliveryDate || '';
                
                // Populate Table
                if (sub.footage && sub.footage.length > 0) {
                    tableBody.innerHTML = '';
                    sub.footage.forEach(item => {
                        createRow();
                        const row = tableBody.lastElementChild;
                        row.querySelector('select[name="type[]"]').value = item.type;
                        row.querySelector('input[name="clip_name[]"]').value = item.clip_name;
                        row.querySelector('input[name="description[]"]').value = item.description;
                        row.querySelector('input[name="source[]"]').value = item.source;
                        row.querySelector('input[name="contact[]"]').value = typeof item.contact === 'string' ? item.contact : '';
                        row.querySelector('select[name="agreement[]"]').value = item.agreement;
                        row.querySelector('input[name="tc_in[]"]').value = item.tc_in;
                        row.querySelector('input[name="tc_out[]"]').value = item.tc_out;
                        row.querySelector('input[name="duration[]"]').value = item.duration;
                        row.querySelector('select[name="licence_req[]"]').value = item.licence_req;
                        row.querySelector('select[name="licence_period[]"]').value = item.licence_period;
                        row.querySelector('select[name="resale[]"]').value = item.resale;
                    });
                }
                
                // Existing Files
                if (sub.files && sub.files.length > 0) {
                    // Filter out the merged declaration PDF
                    const displayFiles = sub.files.filter(f => f.fieldname !== 'declaration');
                    
                    if (displayFiles.length > 0) {
                        const section = document.createElement('section');
                        section.className = 'form-section';
                        section.innerHTML = `
                            <h2 class="section-title">Already Uploaded Documents</h2>
                            <div class="existing-files-list">
                                ${displayFiles.map(f => `
                                    <div class="existing-file-item">
                                        <span class="file-name">${f.filename}</span>
                                        <div class="file-actions">
                                            <button type="button" class="action-icon-btn view" onclick="window.viewExistingFile('${f.storagePath}')" title="View Document">👁️</button>
                                            <button type="button" class="action-icon-btn remove" onclick="window.deleteExistingFile('${f.storagePath}')" title="Delete Permanently">🗑️</button>
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        `;
                        document.querySelector('.form-actions').insertAdjacentElement('beforebegin', section);
                    }
                }
                
                document.getElementById('submitBtn').textContent = 'Update Declaration';
            }
        } catch (err) {
            console.error("Load failed:", err);
            alert("Failed to load submission data.");
        } finally {
            loadingOverlay.classList.remove('active');
        }
    }

    window.deleteExistingFile = deleteExistingFile;
    window.viewExistingFile = viewExistingFile;

    if (isEditMode) {
        producersPromise.then(() => {
            loadSubmissionData().then(() => {
                if (tableBody.querySelectorAll('tr').length === 0) {
                    for (let i = 0; i < INITIAL_ROWS; i++) createRow();
                }
            });
        });
    } else {
        for (let i = 0; i < INITIAL_ROWS; i++) createRow();
    }
    
    addRowBtn.addEventListener('click', createRow);

    async function generatePDFBlob() {
        console.log('Generating PDF...');
        const { jsPDF } = window.jspdf;
        // Use landscape orientation to fit all 12 columns
        const doc = new jsPDF({ orientation: 'l', unit: 'mm', format: 'a4', compress: true });
        const pageWidth = doc.internal.pageSize.getWidth();
        const margin = 15;
        const y = 15;
        
        // 0. Top Instruction Note
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text('Email the completed form to release@carteblanche.co.za', pageWidth / 2, 8, { align: 'center' });

        // 1. BRANDING LOGOS
        if (typeof getBlackLogo === 'function') {
            const blackLogo = getBlackLogo();
            const props = doc.getImageProperties(blackLogo);
            const caWidth = 40;
            const caHeight = caWidth * (props.height / props.width);
            doc.addImage(blackLogo, 'PNG', margin, y, caWidth, caHeight);
        }
        if (typeof CB_LOGO_B64 !== 'undefined' && CB_LOGO_B64) {
            const props = doc.getImageProperties(CB_LOGO_B64);
            const cbWidth = 25;
            const cbHeight = cbWidth * (props.height / props.width);
            doc.addImage(CB_LOGO_B64, 'PNG', pageWidth - margin - cbWidth, y, cbWidth, cbHeight);
        }

        doc.setFontSize(22);
        doc.setTextColor(0, 143, 190);
        doc.setFont('helvetica', 'bold');
        doc.text('FOOTAGE DECLARATION', pageWidth / 2, 42, { align: 'center' });
        
        // Header Info
        doc.autoTable({
            startY: 50, theme: 'plain', styles: { fontSize: 10, cellPadding: 2 },
            body: [['Commission No:', sanitizePdfText(form.commission_number.value), 'Story Name:', sanitizePdfText(form.story_name.value)], ['Producer:', sanitizePdfText(form.producer_name.value), 'Delivery Date:', sanitizePdfText(form.delivery_date.value)]]
        });

        // Footage Table Data
        const rows = [];
        const tableRows = document.querySelectorAll('#footageTableBody tr');
        
        tableRows.forEach(tr => {
            const rowData = [];
            const inputs = tr.querySelectorAll('.table-input');
            let hasData = false;
            
            inputs.forEach((input, index) => {
                const val = sanitizePdfText((input.tagName === 'SELECT' ? input.options[input.selectedIndex].text : input.value) || '');
                if (index === 1 && val) hasData = true; // Clip Name has data
                if (index === 2 && val) hasData = true; // Description has data
                rowData.push(val);
            });
            
            if (hasData) {
                rows.push(rowData);
            }
        });

        // Render the 12-column table
        doc.autoTable({
            startY: doc.lastAutoTable.finalY + 10,
            head: [['Type', 'Clip Name', 'Description', 'Source', 'Contact', 'Agr?', 'In', 'Out', 'Dur', 'Lic?', 'Period', 'Resale']],
            body: rows,
            theme: 'striped',
            margin: { left: 14, right: 14 },
            headStyles: { fillColor: [0, 143, 190], textColor: 255, fontSize: 7 },
            styles: { fontSize: 7, cellPadding: 1.5, overflow: 'linebreak' },
            columnStyles: {
                0: { cellWidth: 15 }, // Type
                1: { cellWidth: 30 }, // Clip Name
                2: { cellWidth: 50 }, // Description
                3: { cellWidth: 30 }, // Source
                4: { cellWidth: 45 }, // Contact
                5: { cellWidth: 12 }, // Agreement
                6: { cellWidth: 15 }, // In
                7: { cellWidth: 15 }, // Out
                8: { cellWidth: 15 }, // Duration
                9: { cellWidth: 12 }, // Lic Req
                10: { cellWidth: 20 }, // Period
                11: { cellWidth: 10 }  // Resale
            }
        });

        console.log('PDF Generated successfully.');
        return doc.output('blob');
    }

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        console.log('Submit clicked.');

        // Validate that every populated footage row has a Contact entry
        const missingContacts = [];
        document.querySelectorAll('#footageTableBody tr').forEach(tr => {
            const clipVal = tr.querySelector('input[name="clip_name[]"]')?.value.trim() || '';
            const descVal = tr.querySelector('input[name="description[]"]')?.value.trim() || '';
            const contactInput = tr.querySelector('input[name="contact[]"]');
            if ((clipVal || descVal) && contactInput && !contactInput.value.trim()) {
                markContactNeedsManual(contactInput, true);
                missingContacts.push(contactInput);
            }
        });
        if (missingContacts.length > 0) {
            missingContacts[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
            missingContacts[0].focus();
            alert(`${missingContacts.length} row(s) are missing Contact details (no signed Footage Agreement email was found for those sources). Please enter the Contact manually in the highlighted fields before submitting.`);
            return;
        }

        const submitBtn = document.getElementById('submitBtn');
        if (submitBtn) submitBtn.disabled = true;
        
        loadingOverlay.classList.add('active');
        document.getElementById('loadingHeading').textContent = "Processing...";
        document.getElementById('loadingSubtext').textContent = "Please wait, this might take a moment.";

        try {


            const pdfBlob = await generatePDFBlob();
            
            const formData = new FormData(form);
            if (isEditMode) {
                formData.append('id', submissionId);
                formData.append('formType', 'insert_footage');
            }
            if (projectId) {
                formData.append('projectId', projectId);
            }

            // Append declaration PDF
            formData.append('declaration', pdfBlob, `InsertFootage_${isEditMode ? 'Update_' : ''}${Date.now()}.pdf`);
            


            console.log(`Sending data to server...`);
            const token = await window.auth.getIdToken();
            const endpoint = isEditMode ? '/api/update-submission' : '/api/send-insert-footage';
            
            const response = await window.auth.fetchWithAuth(endpoint, { 
                method: 'POST', 
                body: formData 
            });

            console.log('Server response received.');
            let result;
            try {
                result = await response.json();
            } catch (parseErr) {
                throw new Error(`Server error (HTTP ${response.status}). Please try again.`);
            }
            if (!response.ok || !result.success) {
                throw new Error(result.error || `Request failed (HTTP ${response.status})`);
            }

            const wasEditMode = isEditMode;
            if (!isEditMode && result.firestoreDocId) {
                submissionId = result.firestoreDocId;
                isEditMode = true;
                const updatedParams = new URLSearchParams(window.location.search);
                updatedParams.set('id', submissionId);
                window.history.replaceState(null, '', `${window.location.pathname}?${updatedParams.toString()}`);
                if (submitBtn) submitBtn.textContent = 'Update Declaration';
            }

            console.log('Submission complete.');
            loadingOverlay.classList.remove('active');
            const dialog = document.getElementById('successDialog');
            if (dialog) {
                const dialogTitle = dialog.querySelector('.dialog-title');
                const dialogMsg = dialog.querySelector('.dialog-message');
                if (dialogTitle) dialogTitle.textContent = wasEditMode ? 'Updated' : 'Submitted';
                if (dialogMsg) {
                    dialogMsg.textContent = wasEditMode
                        ? 'Your Insert Footage Declaration was successfully updated.'
                        : 'Your Insert Footage Declaration was successfully submitted.';
                }
                dialog.classList.remove('hidden');
                const closeBtn = document.getElementById('dialogCloseBtn');
                let closed = false;
                const dismiss = () => {
                    if (closed) return;
                    closed = true;
                    dialog.classList.add('hidden');
                };
                if (closeBtn) closeBtn.onclick = dismiss;
                setTimeout(dismiss, 2000);
            } else {
                alert('Success!');
                window.location.href = projectId ? `proposal.html?id=${projectId}&view=preview` : 'index.html';
            }
        } catch (error) {
            console.error('CRITICAL ERROR:', error);
            alert(error.message || 'An error occurred. Check browser console.');
        } finally {
            loadingOverlay.classList.remove('active');
            if (submitBtn) submitBtn.disabled = false;
        }
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initInsertFootageDeclaration);
} else {
    initInsertFootageDeclaration();
}



















