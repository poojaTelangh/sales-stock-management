"use strict";

(() => {
    const API_BASE = "http://localhost:8080/api";
    const TOKEN_KEY = "stockflow_token";
    const USERNAME_KEY = "stockflow_username";
    const ROLE_KEY = "stockflow_role";

    function getToken() {
        return localStorage.getItem(TOKEN_KEY);
    }

    function getCurrentUser() {
        return {
            username: localStorage.getItem(USERNAME_KEY) || "",
            role: localStorage.getItem(ROLE_KEY) || ""
        };
    }

    function isAuthenticated() {
        return Boolean(getToken());
    }

    function clearSession() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USERNAME_KEY);
        localStorage.removeItem(ROLE_KEY);
    }

    function logout() {
        clearSession();
        window.location.replace("login.html");
    }

    async function authorizedFetch(url, options = {}) {
        const token = getToken();

        if (!token) {
            logout();
            throw new Error("Your session has expired. Please sign in again.");
        }

        const headers = new Headers(options.headers || {});
        headers.set("Authorization", `Bearer ${token}`);

        if (options.body && !headers.has("Content-Type")) {
            headers.set("Content-Type", "application/json");
        }

        const response = await fetch(url, {
            ...options,
            headers
        });

        if (response.status === 401) {
            clearSession();
            if (!window.location.pathname.endsWith("/login.html")) {
                window.location.replace("login.html");
            }
            throw new Error("Your session has expired. Please sign in again.");
        }

        return response;
    }

    async function login(username, password) {
        const response = await fetch(`${API_BASE}/auth/login`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ username, password })
        });

        let result = {};
        try {
            result = await response.json();
        } catch {
            // The backend may return an empty or non-JSON error response.
        }

        if (!response.ok) {
            throw new Error(result.message || "Invalid username or password.");
        }

        if (!result.token || !result.username || !result.role) {
            throw new Error("The server returned an incomplete login response.");
        }

        localStorage.setItem(TOKEN_KEY, result.token);
        localStorage.setItem(USERNAME_KEY, result.username);
        localStorage.setItem(ROLE_KEY, result.role);

        return result;
    }

    window.stockFlowAuth = {
        getToken,
        getCurrentUser,
        isAuthenticated,
        authorizedFetch,
        login,
        logout,
        clearSession
    };

    document.addEventListener("DOMContentLoaded", () => {
        const loginForm = document.querySelector("#login-form");

        // If an existing session is present, continue to the dashboard.
        if (!loginForm) return;

        if (isAuthenticated()) {
            window.location.replace("index.html");
            return;
        }

        const usernameInput = document.querySelector("#username");
        const passwordInput = document.querySelector("#password");
        const message = document.querySelector("#login-message");
        const submitButton = document.querySelector("#login-submit");
        const toggleButton = document.querySelector("#toggle-password");

        toggleButton?.addEventListener("click", () => {
            const showing = passwordInput.type === "text";
            passwordInput.type = showing ? "password" : "text";
            toggleButton.textContent = showing ? "Show" : "Hide";
            toggleButton.setAttribute(
                "aria-label",
                showing ? "Show password" : "Hide password"
            );
        });

        loginForm.addEventListener("submit", async event => {
            event.preventDefault();

            const username = usernameInput.value.trim();
            const password = passwordInput.value;

            message.textContent = "";
            message.className = "login-message";

            if (!username || !password) {
                message.textContent = "Please enter both username and password.";
                message.classList.add("is-error");
                return;
            }

            submitButton.disabled = true;
            submitButton.classList.add("is-loading");
            submitButton.querySelector(".login-submit-text").textContent = "Signing in...";

            try {
                await login(username, password);
                message.textContent = "Login successful. Opening StockFlow...";
                message.classList.add("is-success");
                window.location.replace("index.html");
            } catch (error) {
                message.textContent = error.message || "Unable to sign in. Please try again.";
                message.classList.add("is-error");
                submitButton.disabled = false;
                submitButton.classList.remove("is-loading");
                submitButton.querySelector(".login-submit-text").textContent = "Sign in";
                passwordInput.focus();
            }
        });
    });
})();
