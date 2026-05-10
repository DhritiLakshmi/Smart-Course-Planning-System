// Make pdf.js worker globally available
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';

// Scroll handling
function scrollToForm(e) {
    if (e) e.preventDefault();
    const el = document.getElementById("planner");
    window.scrollTo({ top: el.offsetTop - 80, behavior: "smooth" });
}

// Elements Configuration
const form = document.getElementById("courseForm");
const classesInput = document.getElementById("classes");
const dayCheckboxes = document.querySelectorAll(".day-checkbox");

const mappingContainer = document.getElementById("dayClassesMapping");
const mappingInputs = document.getElementById("mappingInputs");
const mappingStatus = document.getElementById("mappingStatus");
const classesToDistributeCount = document.getElementById("classesToDistributeCount");
const errorMsg = document.getElementById("errorMsg");
const cloneAlert = document.getElementById("cloneAlert");

// Global scope to hold extracted data
window.lastGeneratedRawData = null;
window.activeCloneData = null;

// ----------------------------------------------------
// UI Logic: Dynamic Class Mapping Validation
// ----------------------------------------------------
function updateMappingUI() {
    const classesPerWeek = parseInt(classesInput.value) || 0;
    const selectedDays = Array.from(dayCheckboxes).filter(cb => cb.checked);

    // We only need mapping if the selected days are fewer than classes per week
    if (classesPerWeek > 0 && selectedDays.length > 0 && selectedDays.length < classesPerWeek) {
        mappingContainer.classList.remove("d-none");
        classesToDistributeCount.textContent = classesPerWeek;

        // Preserve existing values to avoid wiping user input on every checkbox toggle
        const existingValues = {};
        document.querySelectorAll(".day-class-input").forEach(input => {
            existingValues[input.dataset.day] = input.value;
        });

        mappingInputs.innerHTML = "";

        selectedDays.forEach(cb => {
            const dayName = cb.nextElementSibling.textContent.trim();
            const dayVal = cb.value;
            const prevVal = existingValues[dayVal] || 1; // Default to 1 class

            const col = document.createElement("div");
            col.className = "col-md-6 col-lg-4";
            col.innerHTML = `
                <div class="input-group input-group-sm mb-2 shadow-sm rounded-pill overflow-hidden">
                    <span class="input-group-text bg-dark text-white border-0 fw-bold px-3">${dayName}</span>
                    <input type="number" class="form-control day-class-input border-0 text-center fw-bold" data-day="${dayVal}" value="${prevVal}" min="1" required>
                </div>
            `;
            mappingInputs.appendChild(col);
        });

        // Re-attach validation listeners to newly generated inputs
        document.querySelectorAll(".day-class-input").forEach(input => {
            input.addEventListener("input", validateMappingSum);
        });

        validateMappingSum();
    } else {
        mappingContainer.classList.add("d-none");
    }
}

function validateMappingSum() {
    const classesPerWeek = parseInt(classesInput.value) || 0;
    let sum = 0;
    document.querySelectorAll(".day-class-input").forEach(input => {
        sum += parseInt(input.value) || 0;
    });

    if (sum === classesPerWeek) {
        mappingStatus.innerHTML = `<span class="text-success"><i class="bi bi-check-circle-fill me-1"></i> Allocation valid: ${sum}/${classesPerWeek} classes distributed perfectly.</span>`;
        return true;
    } else {
        mappingStatus.innerHTML = `<span class="text-danger"><i class="bi bi-x-circle-fill me-1"></i> Allocation invalid: Total is ${sum}. It must equal exactly ${classesPerWeek}.</span>`;
        return false;
    }
}

// Bind Listeners
classesInput.addEventListener("input", updateMappingUI);
dayCheckboxes.forEach(cb => cb.addEventListener("change", updateMappingUI));

// ----------------------------------------------------
// Core Logic: PDF Parsing
// ----------------------------------------------------
async function extractTextFromPDF(file) {
    return new Promise((resolve, reject) => {
        const fileReader = new FileReader();
        fileReader.onload = async function () {
            try {
                const typedarray = new Uint8Array(this.result);
                const pdf = await pdfjsLib.getDocument(typedarray).promise;
                let fullText = "";

                // Try standard text extraction first
                for (let i = 1; i <= pdf.numPages; i++) {
                    const page = await pdf.getPage(i);
                    const textContent = await page.getTextContent();

                    let lastY = null;
                    let pageText = "";
                    for (let item of textContent.items) {
                        if (lastY !== null && Math.abs(item.transform[5] - lastY) > 5) {
                            pageText += "\n";
                        }
                        pageText += item.str + " ";
                        lastY = item.transform[5];
                    }
                    fullText += pageText + "\n";
                }

                // If text layer is empty (image-based PDF), use Tesseract OCR
                if (fullText.trim().length < 10) {
                    console.log("Empty text layer detected. Running OCR fallback...");
                    // Update loading UI to inform user about OCR delay
                    const loadingText = document.querySelector("#loadingOverlay h4");
                    if (loadingText) loadingText.textContent = "Scanning Image PDF with OCR (This takes longer)...";

                    fullText = "";

                    for (let i = 1; i <= pdf.numPages; i++) {
                        const page = await pdf.getPage(i);
                        // Scale 2.0 provides better resolution for OCR accuracy
                        const viewport = page.getViewport({ scale: 2.0 });

                        const canvas = document.createElement("canvas");
                        const context = canvas.getContext("2d");
                        canvas.height = viewport.height;
                        canvas.width = viewport.width;

                        // Render PDF page to hidden canvas
                        await page.render({ canvasContext: context, viewport: viewport }).promise;

                        // Pass canvas to Tesseract for OCR
                        const { data: { text } } = await Tesseract.recognize(
                            canvas,
                            'eng',
                            { logger: m => console.log("OCR Progress:", m) }
                        );

                        fullText += text + "\n";
                    }
                }

                resolve(fullText);
            } catch (err) {
                reject(err);
            }
        };
        fileReader.onerror = () => reject(fileReader.error);
        fileReader.readAsArrayBuffer(file);
    });
}

function showError(msg) {
    errorMsg.innerHTML = `<i class="bi bi-exclamation-triangle-fill me-2"></i>${msg}`;
    errorMsg.classList.remove("d-none");
    document.getElementById("loadingOverlay").classList.add("d-none");
}

// Submit flow
form.addEventListener("submit", async function (e) {
    e.preventDefault();
    errorMsg.classList.add("d-none");

    // Read Form Values
    // Append T00:00:00 so JS treats as LOCAL midnight, not UTC midnight.
    // Without this, "2026-04-03" in IST (UTC+5:30) becomes April 2 locally,
    // shifting every scheduled date by one day and breaking holiday detection.
    const start = new Date(document.getElementById("start").value + "T00:00:00");
    const end = new Date(document.getElementById("end").value + "T00:00:00");
    const classesPerWeek = parseInt(classesInput.value);
    const holidayFile = document.getElementById("holidayFile").files[0];
    const topicsFile = document.getElementById("topicsFile").files[0];

    // Obtain selected days (1=Mon, 2=Tue... 6=Sat)
    const selectedDays = Array.from(dayCheckboxes).filter(cb => cb.checked).map(cb => parseInt(cb.value));

    // Validations before PDF parse
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return showError("Please enter valid start and end dates.");
    if (start >= end) return showError("End date must be scheduled after the start date.");
    if (selectedDays.length === 0) return showError("Please select at least one teaching day.");
    if (selectedDays.length > classesPerWeek) return showError("You have selected more teaching days than total classes per week.");
    if (!holidayFile || !topicsFile) return showError("Please upload both the Holidays and the Topics PDF files.");

    // Process Class Mappings
    let classesMap = {}; // mapping structure { DayOfWeek: NumberOfClasses }
    if (selectedDays.length < classesPerWeek) {
        if (!validateMappingSum()) return showError("The classes allocated to specific days do not equal the Total Classes Per Week.");
        document.querySelectorAll(".day-class-input").forEach(input => {
            classesMap[parseInt(input.dataset.day)] = parseInt(input.value);
        });
    } else {
        // If they equal exactly, each selected day gets exactly 1 class
        selectedDays.forEach(day => classesMap[day] = 1);
    }

    // Enter Loading State
    document.getElementById("loadingOverlay").classList.remove("d-none");

    try {
        let holidaysMap = {};
        let expandedTopics = [];

        // Check if we have active cloned data and the user DID NOT upload new PDFs
        const usingClonedData = window.activeCloneData && !holidayFile && !topicsFile;

        if (usingClonedData) {
            console.log("Using cloned raw data, skipping PDF extraction.");
            holidaysMap = window.activeCloneData.holidaysMap;
            expandedTopics = window.activeCloneData.expandedTopics;
        } else {
            // Require files if not using cloned data
            if (!holidayFile || !topicsFile) {
                document.getElementById("loadingOverlay").classList.add("d-none");
                showError("Please upload both the Holidays and Topics PDFs.");
                return;
            }

            // Run extraction parallelly for speed
            let [holidayText, topicsText] = await Promise.all([
                extractTextFromPDF(holidayFile),
                extractTextFromPDF(topicsFile)
            ]);

        // ----------------------------------------------------
        // Parse Holidays
        // Extremely robust extraction using split and comprehensive date patterns
        // ----------------------------------------------------
        // We use the outer holidaysMap

        // Clean up OCR specific artifacts (often happens with table borders)
        // 1. Replace vertical bars and brackets with spaces
        holidayText = holidayText.replace(/[\[\]\|]/g, ' ');
        // 2. Fix vertical bar OCR'd as '1' before an 8 digit date (e.g. 103032026 -> 03032026)
        holidayText = holidayText.replace(/\b1(\d{8})\b/g, '$1');
        // 3. Fix vertical bar OCR'd as '1' before a date with dot (e.g. 127.032026 -> 27.032026)
        holidayText = holidayText.replace(/\b1(\d{2}[\.\-\/\,]\d{2,6})\b/g, '$1');
        // 4. Fix missing dots in 8-digit dates (DDMMYYYY) (e.g. 19032026 -> 19.03.2026)
        // Only match when first two digits are a valid day (01-31) and next two are a valid month (01-12)
        holidayText = holidayText.replace(/\b(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])(20\d{2}|19\d{2})\b/g, '$1.$2.$3');
        // 5. Fix missing dots in 6-digit dates (DDMMYY) (e.g. 140326 -> 14.03.26)
        // Only match when first two digits are a valid day (01-31) and next two are a valid month (01-12)
        holidayText = holidayText.replace(/\b(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])(\d{2})\b/g, '$1.$2.$3');
        // 6. Fix missing middle dot e.g., 22.032026 -> 22.03.2026
        holidayText = holidayText.replace(/\b(\d{2})[\.\-\/\,](\d{2})(\d{4})\b/g, '$1.$2.$3');

        // This regex matches:
        // 1. Numeric dates with optional spaces and optional years: DD . MM . YYYY or DD - MM or YYYY - MM - DD
        // 2. Text dates with optional years: 15 Aug 2024, August 15, 15th August
        const dateRegexGlobal = /((?:\d{1,2}\s*[\.\-\/\,]\s*\d{1,2}(?:\s*[\.\-\/\,]\s*\d{2,4})?)|(?:\d{4}\s*[\.\-\/\,]\s*\d{1,2}\s*[\.\-\/\,]\s*\d{1,2})|(?:\d{1,2}(?:st|nd|rd|th)?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?:\s+(?:,\s*)?\d{2,4})?)|(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2}(?:st|nd|rd|th)?(?:\s+(?:,\s*)?\d{2,4})?))/gi;

        let holidayParts = holidayText.split(dateRegexGlobal);

        // Parts array: [ "text before", "date1", "reason1", "date2", "reason2", ... ]
        for (let i = 1; i < holidayParts.length; i += 2) {
            let dateStr = holidayParts[i].trim();
            // The text between two dates contains: [DayOfWeek] [FESTIVAL NAME] [serial number of next row]
            // We must strip: leading day-of-week, trailing serial number, OCR noise, and keep only the festival name.
            let rawReason = (holidayParts[i + 1] || "").replace(/\n/g, ' ').trim();

            const daysOfWeek = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
            let reasonWords = rawReason.split(/\s+/).filter(w => w.length > 0);

            // Strip leading day-of-week (e.g., "FRIDAY GOOD FRIDAY 11" → "GOOD FRIDAY 11")
            if (reasonWords.length > 0 && daysOfWeek.includes(reasonWords[0].toLowerCase())) {
                reasonWords.shift();
            }
            // Strip trailing serial number (e.g., "GOOD FRIDAY 11" → "GOOD FRIDAY")
            if (reasonWords.length > 0 && /^\d+$/.test(reasonWords[reasonWords.length - 1])) {
                reasonWords.pop();
            }
            // Strip leading punctuation
            let reason = reasonWords.join(' ').replace(/^[^\w\s]+/, '').trim();
            // Strip OCR noise tokens (single non-alpha chars like "i=", "=")
            reason = reason.replace(/\s+[^\w\s]{1,2}(?=\s|$)/g, '').trim() || "Holiday Event";

            // Parse dateStr robustly
            let year, month, day;

            // Check if it's a numeric date
            if (/[\.\-\/\,]/.test(dateStr)) {
                let numericParts = dateStr.replace(/\s+/g, '').split(/[\.\-\/\,]/);
                if (numericParts.length >= 2) {
                    if (numericParts.length === 3 && numericParts[0].length === 4) {
                        // YYYY-MM-DD
                        year = numericParts[0]; month = numericParts[1]; day = numericParts[2];
                    } else if (numericParts.length === 3) {
                        // DD-MM-YYYY or MM-DD-YYYY
                        day = numericParts[0]; month = numericParts[1]; year = numericParts[2];
                        if (year.length === 2) year = "20" + year; // Assume 20xx
                        if (parseInt(month) > 12) {
                            let temp = day; day = month; month = temp;
                        }
                    } else if (numericParts.length === 2) {
                        // DD-MM or MM-DD
                        day = numericParts[0]; month = numericParts[1];
                        year = new Date().getFullYear().toString(); // Default to current year
                        if (parseInt(month) > 12) {
                            let temp = day; day = month; month = temp;
                        }
                    }
                }
            } else {
                // Check if it's a text date (e.g., 15 Aug 2024 or 15 Aug)
                // Remove suffixes like st, nd, rd, th from the day part to help Date.parse
                let cleanTextDate = dateStr.replace(/(\d+)(st|nd|rd|th)/i, '$1');
                let d = new Date(cleanTextDate);
                if (!isNaN(d.getTime())) {
                    year = d.getFullYear().toString();
                    month = (d.getMonth() + 1).toString();
                    day = d.getDate().toString();
                }
            }

            if (year && month && day) {
                const padM = month.padStart(2, '0');
                const padD = day.padStart(2, '0');

                // Validate the parsed date is actually a real calendar date
                const parsedDate = new Date(`${year}-${padM}-${padD}T00:00:00`);
                const isValidDate = !isNaN(parsedDate.getTime()) &&
                    parsedDate.getFullYear() === parseInt(year) &&
                    parsedDate.getMonth() + 1 === parseInt(padM) &&
                    parsedDate.getDate() === parseInt(padD);

                if (isValidDate) {
                    const dateISO = `${year}-${padM}-${padD}`;
                    holidaysMap[dateISO] = reason;
                    // Only store a wildcard (no-year) entry when no year was present in the source
                    if (!year || year === new Date().getFullYear().toString()) {
                        holidaysMap[`${padM}-${padD}`] = reason;
                    }
                }
                // NOTE: The old "ambiguity swap" that also stored swapped day/month entries
                // was removed — it caused false holiday matches for valid class days.
            }
        }

        // ----------------------------------------------------
        // Parse Topics
        // Format expected: tabular column of Topic Name followed by Integer tracking classes
        // Example "Chapter 1 Introduction 3" -> "Chapter 1 Introduction" (3 classes)
        // ----------------------------------------------------
        const topics = [];
        let lines = topicsText.split('\n');
        let currentTopicWords = [];

        for (let line of lines) {
            let tokens = line.trim().split(/\s+/);
            if (tokens.length === 0 || tokens[0] === "") continue;

            let lastToken = tokens[tokens.length - 1];

            // Check if the last token is a number
            if (/^\d+$/.test(lastToken) && (tokens.length > 1 || currentTopicWords.length > 0)) {
                let requiredClasses = parseInt(lastToken, 10);
                tokens.pop(); // Remove the class count

                // Add remaining tokens from this line to the buffer
                currentTopicWords.push(...tokens);

                topics.push({
                    name: currentTopicWords.join(" ").trim(),
                    required: requiredClasses
                });

                currentTopicWords = []; // Reset for next topic
            } else {
                // No number at the end, so this entire line is part of the topic name
                currentTopicWords.push(...tokens);
            }
        }

        // Flatten topics sequence based on their requested days
        // E.g., { name: 'Basics', required: 2 } => ['Basics (Part 1/2)', 'Basics (Part 2/2)']
        topics.forEach(t => {
            for (let c = 0; c < t.required; c++) {
                expandedTopics.push(t.name + (t.required > 1 ? ` (Part ${c + 1}/${t.required})` : ''));
            }
        });

        // Fallback for empty parsing
        if (expandedTopics.length === 0) {
            console.warn("Parse warning: Could not identify structural topics. Topics array is empty.");
        }
        } // End of extraction else block

        // Save for payload
        window.lastGeneratedRawData = {
            holidaysMap: holidaysMap,
            expandedTopics: expandedTopics
        };

        // ----------------------------------------------------
        // Schedule Building Logic
        // ----------------------------------------------------
        let scheduleHtml = `
            <table class="table">
                <thead>
                    <tr>
                        <th>S.No</th>
                        <th>Date</th>
                        <th>Day</th>
                        <th>Topic / Event</th>
                    </tr>
                </thead>
                <tbody>
        `;

        let current = new Date(start);
        let topicCursor = 0;
        let serialNo = 1;

        // Iterate through physical calendar days
        while (current <= end) {
            let dayOfWeek = current.getDay(); // 0(Sun) - 6(Sat)

            let isoCheckDate = current.getFullYear() + "-" +
                String(current.getMonth() + 1).padStart(2, '0') + "-" +
                String(current.getDate()).padStart(2, '0');
            let isoMonthDay = String(current.getMonth() + 1).padStart(2, '0') + "-" +
                String(current.getDate()).padStart(2, '0');

            if (selectedDays.includes(dayOfWeek)) {

                let displayDate = current.toLocaleDateString("en-US", { day: "2-digit", month: "short", year: "numeric" });
                let displayDay = current.toLocaleDateString("en-US", { weekday: "long" });

                // Detect Holiday clash — match by exact YYYY-MM-DD first, then MM-DD wildcard
                let matchedHolidayReason = holidaysMap[isoCheckDate] || holidaysMap[isoMonthDay];

                if (matchedHolidayReason) {
                    // Holiday falls on a scheduled class day — skip assigning any topics,
                    // but show one row per the day's class slots with a holiday note.
                    let classesToday = classesMap[dayOfWeek];
                    for (let c = 0; c < classesToday; c++) {
                        scheduleHtml += `
                            <tr class="holiday-row">
                                <td><span class="badge bg-danger text-white rounded-pill px-2">${serialNo++}</span></td>
                                <td>
                                    <strong class="text-dark">${displayDate}</strong>
                                    ${classesToday > 1 ? `<br><small class="text-muted"><i class="bi bi-clock me-1"></i>Class Session ${c + 1}</small>` : ''}
                                </td>
                                <td>${displayDay} <i class="bi bi-moon-stars text-danger ms-1"></i></td>
                                <td>
                                    <i class="bi bi-calendar-x text-danger me-1"></i>
                                    <span class="text-danger fw-semibold">Holiday – ${matchedHolidayReason}</span>
                                </td>
                            </tr>
                        `;
                    }
                } else {
                    // Valid Class Processing
                    // Execute loops according to mapped count (e.g., 2 classes on a Monday)
                    let classesToday = classesMap[dayOfWeek];

                    for (let c = 0; c < classesToday; c++) {
                        let topicName = topicCursor < expandedTopics.length ? expandedTopics[topicCursor++] : "📌 Buffer / Revision Space";

                        // Output markup
                        scheduleHtml += `
                            <tr>
                                <td><span class="badge bg-secondary text-white rounded-pill px-2">${serialNo++}</span></td>
                                <td>
                                    <strong class="text-dark">${displayDate}</strong>
                                    ${classesToday > 1 ? `<br><small class="text-muted"><i class="bi bi-clock me-1"></i>Class Session ${c + 1}</small>` : ''}
                                </td>
                                <td>${displayDay}</td>
                                <td class="fw-medium">${topicName}</td>
                            </tr>
                        `;
                    }
                }
            }

            // Advance one day calendar increment
            current.setDate(current.getDate() + 1);
        }

        scheduleHtml += "</tbody></table>";

        // --- DEBUG OUTPUT ---
        // Let's print out what the system actually parsed for Holidays to help the user debug
        let debugHtml = `<div class="mt-4 p-3 bg-dark text-warning rounded-3 small">
            <h6 class="fw-bold"><i class="bi bi-bug-fill"></i> System Debug Info (Parsed Holidays)</h6>
            <p class="mb-1">Total holidays detected: <strong>${Object.keys(holidaysMap).length}</strong></p>
            <ul class="mb-2">
        `;
        for (let [d, r] of Object.entries(holidaysMap)) {
            debugHtml += `<li><strong>${d}</strong> : ${r}</li>`;
        }
        if (Object.keys(holidaysMap).length === 0) {
            debugHtml += `<li><em>No holidays were matched. Check if your PDF dates use DD.MM.YYYY format.</em></li>`;
        }
        debugHtml += `</ul>`;
        if (!usingClonedData) {
            debugHtml += `
            <h6 class="fw-bold mt-3"><i class="bi bi-file-text"></i> Raw Text Extracted from Holiday PDF:</h6>
            <textarea class="form-control bg-dark text-light border-secondary" rows="5" readonly>${typeof holidayText !== 'undefined' ? holidayText : ''}</textarea>
            
            <h6 class="fw-bold mt-3"><i class="bi bi-file-text"></i> Raw Text Extracted from Topics PDF:</h6>
            <textarea class="form-control bg-dark text-light border-secondary" rows="5" readonly>${typeof topicsText !== 'undefined' ? topicsText : ''}</textarea>
            `;
        }
        debugHtml += `</div>`;
        document.getElementById("output").innerHTML = scheduleHtml + debugHtml;
        document.getElementById("resultSection").classList.remove("d-none");

        // Clear UI states
        document.getElementById("loadingOverlay").classList.add("d-none");

        // Animate scroll to results
        setTimeout(() => {
            document.getElementById("resultSection").scrollIntoView({ behavior: "smooth", block: "start" });
        }, 100);

    } catch (err) {
        console.error("Extraction Processing Error: ", err);
        showError(`Parsing Error: Unable to read PDF data properly. ${err.message || 'Please ensure PDFs contain readable text vectors, not images.'}`);
    }
});

// ----------------------------------------------------
// Save to Database Logic
// ----------------------------------------------------
const saveDbBtn = document.getElementById("saveDbBtn");
const dbMessage = document.getElementById("dbMessage");

// Check login state for navbar
document.addEventListener("DOMContentLoaded", () => {
    const userJson = localStorage.getItem("user");
    const authNavLi = document.getElementById("authNavLi");
    const courseForm = document.getElementById("courseForm");

    if (userJson) {
        if(authNavLi) {
            const user = JSON.parse(userJson);
            authNavLi.innerHTML = `<a class="nav-link btn btn-primary text-white ms-lg-3 px-4 rounded-pill glow-btn border-0 mt-2 mt-lg-0" href="dashboard.html"><i class="bi bi-speedometer2 me-1"></i>Dashboard</a>`;
            
            // Auto-fill form details if user is logged in
            const nameInput = document.getElementById("name");
            const emailInput = document.getElementById("email");
            if(nameInput && emailInput) {
                nameInput.value = user.name;
                emailInput.value = user.email;
            }
        }
    } else {
        // User is NOT logged in. Block the planner section entirely.
        if (courseForm) {
            courseForm.innerHTML = `
                <div class="text-center py-5">
                    <i class="bi bi-lock-fill display-1 text-white opacity-50 mb-3 d-block"></i>
                    <h3 class="text-white fw-bold">Authentication Required</h3>
                    <p class="text-white opacity-75 mb-4">You must be logged in to use the Smart Course Planner tools and save your schedules.</p>
                    <a href="login.html" class="btn btn-primary btn-lg rounded-pill px-5 shadow-lg glow-btn">Login to Continue</a>
                </div>
            `;
        }
    }

    // Check for clone data
    const cloneDataStr = sessionStorage.getItem("cloneData");
    if (cloneDataStr && courseForm) {
        try {
            const cloneData = JSON.parse(cloneDataStr);
            window.activeCloneData = cloneData.rawData;

            document.getElementById("start").value = cloneData.semesterStart || "";
            document.getElementById("end").value = cloneData.semesterEnd || "";
            document.getElementById("classes").value = cloneData.classesPerWeek || "";

            // Show clone alert
            if (cloneAlert) {
                cloneAlert.classList.remove("d-none");
            }
            
            // Note: We don't restore the specific day checkboxes here because we didn't save them in the DB in the previous version.
            // The user will just re-select their days.
            
            // Clear it so it doesn't persist if they refresh manually later
            sessionStorage.removeItem("cloneData");
        } catch(e) {
            console.error("Error parsing clone data", e);
        }
    }
});

if (saveDbBtn) {
    saveDbBtn.addEventListener("click", async () => {
        // Gather data
        const name = document.getElementById("name").value;
        const email = document.getElementById("email").value;
        const start = document.getElementById("start").value;
        const end = document.getElementById("end").value;
        const classes = document.getElementById("classes").value;
        const scheduleHtml = document.getElementById("output").innerHTML;

        if (!scheduleHtml.trim()) {
            dbMessage.className = "alert alert-warning mt-3";
            dbMessage.innerHTML = "<i class='bi bi-exclamation-triangle-fill me-2'></i>No schedule generated yet to save.";
            dbMessage.classList.remove("d-none");
            return;
        }

        saveDbBtn.disabled = true;
        saveDbBtn.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Saving...';

        const payload = {
            facultyName: name,
            email: email,
            semesterStart: start,
            semesterEnd: end,
            classesPerWeek: classes,
            scheduleOutput: scheduleHtml,
            rawData: window.lastGeneratedRawData
        };

        const userJson = localStorage.getItem("user");
        if (userJson) {
            payload.userId = JSON.parse(userJson).id;
        }

        try {
            const response = await fetch('/api/save-schedule', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(payload)
            });

            const result = await response.json();

            if (result.success) {
                dbMessage.className = "alert alert-success mt-3";
                dbMessage.innerHTML = `<i class='bi bi-check-circle-fill me-2'></i>${result.message} <a href="dashboard.html" class="alert-link ms-2">View Dashboard</a>`;
            } else {
                dbMessage.className = "alert alert-danger mt-3";
                dbMessage.innerHTML = `<i class='bi bi-x-circle-fill me-2'></i>Failed to save: ${result.message}`;
            }
        } catch (error) {
            console.error("Error saving to DB:", error);
            dbMessage.className = "alert alert-danger mt-3";
            dbMessage.innerHTML = `<i class='bi bi-x-circle-fill me-2'></i>Error: Could not connect to the server.`;
        } finally {
            dbMessage.classList.remove("d-none");
            saveDbBtn.disabled = false;
            saveDbBtn.innerHTML = '<i class="bi bi-database-fill-add me-2"></i>Save to Database';
            setTimeout(() => {
                dbMessage.classList.add("d-none");
            }, 5000);
        }
    });
}