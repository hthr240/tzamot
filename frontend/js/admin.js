/**
 * Admin shell: panel navigation + token / ping wiring.
 * Depends on config.js and api.js.
 */

(function initAdminShell() {
  const panels = {
    services: document.getElementById("panel-services"),
    availability: document.getElementById("panel-availability"),
    schedule: document.getElementById("panel-schedule"),
    settings: document.getElementById("panel-settings"),
  };
  const navButtons = Array.from(
    document.querySelectorAll("[data-admin-nav]"),
  );
  const apiBaseEl = document.getElementById("api-base");
  const authStatusEl = document.getElementById("auth-status");
  const authChipEl = document.getElementById("auth-chip");
  const statusEl = document.getElementById("admin-status");
  const tokenInput = document.getElementById("admin-token");
  const form = document.getElementById("token-form");

  const VALID_PANELS = new Set(Object.keys(panels));

  const DEFAULT_PANEL = "settings";

  function currentPanelFromHash() {
    const raw = (location.hash || `#${DEFAULT_PANEL}`).slice(1);
    return VALID_PANELS.has(raw) ? raw : DEFAULT_PANEL;
  }

  function showPanel(name) {
    const panelName = VALID_PANELS.has(name) ? name : DEFAULT_PANEL;
    for (const [key, el] of Object.entries(panels)) {
      if (!el) {
        continue;
      }
      el.hidden = key !== panelName;
    }
    for (const button of navButtons) {
      const target = button.getAttribute("data-admin-nav");
      if (target === panelName) {
        button.setAttribute("aria-current", "page");
      } else {
        button.removeAttribute("aria-current");
      }
    }
    if (location.hash.slice(1) !== panelName) {
      history.replaceState(null, "", `#${panelName}`);
    }
    window.dispatchEvent(
      new CustomEvent("admin:panel-shown", { detail: panelName }),
    );
  }

  function showAuthState(state, message) {
    if (statusEl) {
      statusEl.dataset.state = state;
    }
    if (authStatusEl) {
      authStatusEl.textContent = message;
    }
    if (authChipEl) {
      authChipEl.dataset.state = state;
      if (state === "ok") {
        authChipEl.textContent = "מחוברת";
      } else if (state === "error") {
        authChipEl.textContent = "לא מחוברת";
      } else {
        authChipEl.textContent = "קוד ניהול";
      }
    }
  }

  async function pingAdmin() {
    const { data } = await apiRequest("/admin/ping");
    if (data && data.status === "ok") {
      showAuthState("ok", "מחוברת ל־API עם קוד ניהול תקין.");
      window.dispatchEvent(new CustomEvent("admin:auth-ok"));
      return;
    }
    showAuthState("error", "השרת השיב תשובה לא צפויה.");
  }

  for (const button of navButtons) {
    button.addEventListener("click", () => {
      const target = button.getAttribute("data-admin-nav");
      showPanel(target);
    });
  }

  window.addEventListener("hashchange", () => {
    showPanel(currentPanelFromHash());
  });

  if (apiBaseEl) {
    apiBaseEl.textContent = API_BASE;
  }
  if (tokenInput) {
    tokenInput.value = getAdminToken();
  }

  if (form) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      setAdminToken(tokenInput.value);
      pingAdmin().catch((error) => {
        showAuthState(
          "error",
          (error && error.userMessage) || "הבדיקה נכשלה.",
        );
      });
    });
  }

  showPanel(currentPanelFromHash());

  if (getAdminToken()) {
    pingAdmin().catch((error) => {
      showAuthState(
        "error",
        (error && error.userMessage) || "הבדיקה נכשלה.",
      );
    });
  } else {
    showAuthState("loading", "הזיני קוד ניהול ב״הגדרות״ כדי להתחבר.");
  }
})();
