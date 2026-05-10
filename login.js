document.addEventListener("DOMContentLoaded", () => {
    const authForm = document.getElementById("authForm");
    const toggleModeBtn = document.getElementById("toggleModeBtn");
    const nameGroup = document.getElementById("nameGroup");
    const formTitle = document.getElementById("formTitle");
    const formSubtitle = document.getElementById("formSubtitle");
    const submitBtn = document.getElementById("submitBtn");
    const toggleText = document.getElementById("toggleText");
    const authAlert = document.getElementById("authAlert");

    let isLoginMode = true;

    toggleModeBtn.addEventListener("click", (e) => {
        e.preventDefault();
        isLoginMode = !isLoginMode;
        authAlert.classList.add("d-none");

        if (isLoginMode) {
            formTitle.textContent = "Welcome Back";
            formSubtitle.textContent = "Login to access your saved schedules.";
            nameGroup.classList.add("d-none");
            document.getElementById("name").required = false;
            submitBtn.textContent = "Login";
            toggleText.innerHTML = `Don't have an account? <a href="#" id="toggleModeBtn" class="text-primary fw-bold text-decoration-none">Register here</a>`;
        } else {
            formTitle.textContent = "Create Account";
            formSubtitle.textContent = "Register to save and manage your schedules.";
            nameGroup.classList.remove("d-none");
            document.getElementById("name").required = true;
            submitBtn.textContent = "Register";
            toggleText.innerHTML = `Already have an account? <a href="#" id="toggleModeBtn" class="text-primary fw-bold text-decoration-none">Login here</a>`;
        }
        
        // Re-attach listener to newly rendered toggle button
        document.getElementById("toggleModeBtn").addEventListener("click", arguments.callee);
    });

    authForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        authAlert.classList.add("d-none");
        
        const email = document.getElementById("email").value;
        const password = document.getElementById("password").value;
        const name = document.getElementById("name").value;

        const endpoint = isLoginMode ? '/api/login' : '/api/register';
        const payload = { email, password };
        if (!isLoginMode) payload.name = name;

        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Processing...';

        try {
            const response = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            const result = await response.json();

            if (result.success) {
                // Save user info to localStorage
                localStorage.setItem("user", JSON.stringify({
                    id: result.user.id,
                    name: result.user.name,
                    email: result.user.email
                }));

                authAlert.className = "alert alert-success";
                authAlert.innerHTML = `<i class="bi bi-check-circle-fill me-2"></i>${result.message} Redirecting...`;
                authAlert.classList.remove("d-none");

                setTimeout(() => {
                    window.location.href = "dashboard.html";
                }, 1500);
            } else {
                authAlert.className = "alert alert-danger";
                authAlert.innerHTML = `<i class="bi bi-x-circle-fill me-2"></i>${result.message}`;
                authAlert.classList.remove("d-none");
                submitBtn.disabled = false;
                submitBtn.textContent = isLoginMode ? "Login" : "Register";
            }
        } catch (error) {
            authAlert.className = "alert alert-danger";
            authAlert.innerHTML = `<i class="bi bi-exclamation-triangle-fill me-2"></i>Server connection failed.`;
            authAlert.classList.remove("d-none");
            submitBtn.disabled = false;
            submitBtn.textContent = isLoginMode ? "Login" : "Register";
        }
    });
});
