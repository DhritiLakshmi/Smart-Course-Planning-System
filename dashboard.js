document.addEventListener("DOMContentLoaded", async () => {
    // 1. Check Authentication
    const userJson = localStorage.getItem("user");
    if (!userJson) {
        // Not logged in, redirect to login
        window.location.href = "login.html";
        return;
    }

    const user = JSON.parse(userJson);
    document.getElementById("userNameDisplay").textContent = user.name;

    // 2. Elements
    const loadingState = document.getElementById("loadingState");
    const emptyState = document.getElementById("emptyState");
    const errorState = document.getElementById("errorState");
    const schedulesContainer = document.getElementById("schedulesContainer");
    const refreshBtn = document.getElementById("refreshBtn");
    const logoutBtn = document.getElementById("logoutBtn");
    const scheduleModalBody = document.getElementById("scheduleModalBody");

    // Modal instance
    const scheduleModal = new bootstrap.Modal(document.getElementById('scheduleModal'));

    // 3. Logout
    logoutBtn.addEventListener("click", () => {
        localStorage.removeItem("user");
        window.location.href = "login.html";
    });

    // 4. Fetch Schedules
    const fetchSchedules = async () => {
        // Reset UI
        loadingState.classList.remove("d-none");
        emptyState.classList.add("d-none");
        errorState.classList.add("d-none");
        schedulesContainer.innerHTML = "";

        try {
            const response = await fetch(`/api/user-schedules?userId=${user.id}`);
            const result = await response.json();

            loadingState.classList.add("d-none");

            if (result.success) {
                const schedules = result.schedules;
                if (schedules.length === 0) {
                    emptyState.classList.remove("d-none");
                } else {
                    renderSchedules(schedules);
                }
            } else {
                errorState.classList.remove("d-none");
                document.getElementById("errorMsg").textContent = result.message || "Failed to load schedules.";
            }
        } catch (error) {
            loadingState.classList.add("d-none");
            errorState.classList.remove("d-none");
            document.getElementById("errorMsg").textContent = "Connection error. Make sure the server is running.";
        }
    };

    // 5. Render Schedules
    const renderSchedules = (schedules) => {
        schedules.forEach((schedule, index) => {
            const dateStr = new Date(schedule.createdAt).toLocaleDateString("en-US", {
                year: 'numeric', month: 'short', day: 'numeric',
                hour: '2-digit', minute:'2-digit'
            });

            const col = document.createElement("div");
            col.className = "col-md-6 col-lg-4";

            col.innerHTML = `
                <div class="card h-100 shadow-sm border-0 rounded-4 overflow-hidden">
                    <div class="card-header bg-primary text-white py-3 border-0">
                        <h5 class="mb-0 fw-bold text-truncate"><i class="bi bi-calendar-check me-2"></i>Schedule #${index + 1}</h5>
                    </div>
                    <div class="card-body">
                        <p class="mb-1 text-muted small"><i class="bi bi-person-fill me-1"></i> ${schedule.facultyName}</p>
                        <p class="mb-3 text-muted small"><i class="bi bi-envelope-fill me-1"></i> ${schedule.email}</p>
                        
                        <div class="d-flex justify-content-between mb-2">
                            <span class="badge bg-light text-dark border"><i class="bi bi-calendar-event me-1"></i> Start: ${schedule.semesterStart}</span>
                        </div>
                        <div class="d-flex justify-content-between mb-3">
                            <span class="badge bg-light text-dark border"><i class="bi bi-calendar-event-fill me-1"></i> End: ${schedule.semesterEnd}</span>
                        </div>
                        
                        <p class="mb-0 text-muted small"><i class="bi bi-clock-history me-1"></i> Generated: ${dateStr}</p>
                    </div>
                    <div class="card-footer bg-white border-top-0 pt-0 pb-3 text-center d-flex gap-2">
                        <button class="btn btn-outline-primary rounded-pill px-4 view-btn flex-grow-1">
                            <i class="bi bi-eye-fill me-2"></i>View
                        </button>
                        <button class="btn btn-outline-success rounded-pill px-3 clone-btn" title="Clone Schedule">
                            <i class="bi bi-files"></i>
                        </button>
                        <button class="btn btn-outline-danger rounded-pill px-3 delete-btn" title="Delete Schedule">
                            <i class="bi bi-trash-fill"></i>
                        </button>
                    </div>
                </div>
            `;

            // Attach view event
            const viewBtn = col.querySelector(".view-btn");
            viewBtn.addEventListener("click", () => {
                // Populate and show modal
                scheduleModalBody.innerHTML = schedule.scheduleOutput;
                scheduleModal.show();
            });

            // Attach clone event
            const cloneBtn = col.querySelector(".clone-btn");
            cloneBtn.addEventListener("click", () => {
                if(!schedule.rawData) {
                    alert("This schedule was created before the Clone feature was added and cannot be cloned.");
                    return;
                }
                sessionStorage.setItem("cloneData", JSON.stringify(schedule));
                window.location.href = "index.html";
            });

            // Attach delete event
            const deleteBtn = col.querySelector(".delete-btn");
            deleteBtn.addEventListener("click", async () => {
                if (confirm("Are you sure you want to delete this schedule? This action cannot be undone.")) {
                    try {
                        // Change button state to show loading
                        deleteBtn.disabled = true;
                        deleteBtn.innerHTML = '<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>';

                        const response = await fetch(`/api/delete-schedule?id=${schedule._id}`, {
                            method: 'DELETE'
                        });
                        const result = await response.json();

                        if (result.success) {
                            // Reload schedules dynamically
                            fetchSchedules();
                        } else {
                            alert("Failed to delete schedule: " + result.message);
                            deleteBtn.disabled = false;
                            deleteBtn.innerHTML = '<i class="bi bi-trash-fill"></i>';
                        }
                    } catch (error) {
                        console.error("Error deleting schedule:", error);
                        alert("An error occurred while deleting the schedule.");
                        deleteBtn.disabled = false;
                        deleteBtn.innerHTML = '<i class="bi bi-trash-fill"></i>';
                    }
                }
            });

            schedulesContainer.appendChild(col);
        });
    };

    // 6. Bulletproof Print functionality
    document.getElementById("printModalBtn").addEventListener("click", () => {
        const scheduleHtml = document.getElementById("scheduleModalBody").innerHTML;
        
        // Hide the modal backdrop temporarily
        const backdrops = document.querySelectorAll('.modal-backdrop');
        backdrops.forEach(b => b.style.display = 'none');
        
        // Swap out the body
        const originalBody = document.body.innerHTML;
        document.body.classList.add('print-friendly-body'); // <--- Fixes CSS hiding
        document.body.innerHTML = `
            <div class="container bg-white" style="margin-top: 20px;">
                <div class="text-center mb-4">
                    <h2 class="display-6 fw-bold">Your Saved Schedule</h2>
                </div>
                ${scheduleHtml}
            </div>
        `;
        
        window.print();
        
        // Reloading the page is the safest way to restore the DOM and JS event listeners exactly as they were
        window.location.reload();
    });

    // Initialize
    fetchSchedules();
    refreshBtn.addEventListener("click", fetchSchedules);
});
