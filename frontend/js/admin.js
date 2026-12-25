/**
 * Admin shell: panel navigation + token chip / blur lock.
 * Depends on config.js and api.js.
 */

(function initAdminShell() {
  const panels = {
    services: document.getElementById("panel-services"),
    availability: document.getElementById("panel-availability"),
    schedule: document.getElementById("panel-schedule"),
  };
  const navButtons = Array.from(
    document.querySelectorAll("[data-admin-nav]"),
  );
  const authStatusEl = document.getElementById("auth-status");
  const authChipEl = document.getElementById("auth-chip");
  const tokenPopover = document.getElementById("token-popover");
  const tokenPopoverClose = document.getElementById("token-popover-close");
  const tokenInput = document.getElementById("admin-token");
  const form = document.getElementById("token-form");
  const tokenSubmit = form ? form.querySelector('button[type="submit"]') : null;
  const adminMain = document.getElementById("admin-main");

  const VALID_PANELS = new Set(Object.keys(panels));
  const DEFAULT_PANEL = "services";

  let authenticated = false;

  function currentPanelFromHash() {
    const raw = (location.hash || `#${DEFAULT_PANEL}`).slice(1);
    if (raw === "settings") {
      return DEFAULT_PANEL;
    }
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

  function setLocked(locked) {
    document.body.classList.toggle("admin-locked", locked);
    if (adminMain) {
      adminMain.setAttribute("aria-hidden", locked ? "true" : "false");
    }
  }

  function setPopoverOpen(open) {
    if (!tokenPopover || !authChipEl) {
      return;
    }
    tokenPopover.hidden = !open;
    authChipEl.setAttribute("aria-expanded", open ? "true" : "false");
    if (open && tokenInput) {
      tokenInput.focus();
      tokenInput.select();
    }
  }

  function showAuthState(state, message) {
    authenticated = state === "ok";
    setLocked(!authenticated);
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
    setControlBusy(tokenSubmit, true);
    try {
      const { data } = await apiRequest("/admin/ping");
      if (data && data.status === "ok") {
        showAuthState("ok", "מחוברת ל־API עם קוד ניהול תקין.");
        setPopoverOpen(false);
        window.dispatchEvent(new CustomEvent("admin:auth-ok"));
        return;
      }
      showAuthState("error", "השרת השיב תשובה לא צפויה.");
    } finally {
      setControlBusy(tokenSubmit, false);
    }
  }

  for (const button of navButtons) {
    button.addEventListener("click", () => {
      const target = button.getAttribute("data-admin-nav");
      showPanel(target);
    });
  }

  window.addEventListener("hashchange", () => {
    const hash = (location.hash || "").slice(1);
    if (hash === "settings") {
      setPopoverOpen(true);
      history.replaceState(null, "", `#${currentPanelFromHash()}`);
      return;
    }
    showPanel(currentPanelFromHash());
  });

  if (tokenInput) {
    tokenInput.value = getAdminToken();
  }

  if (authChipEl) {
    authChipEl.addEventListener("click", () => {
      const open = tokenPopover && tokenPopover.hidden;
      setPopoverOpen(Boolean(open));
    });
  }

  tokenPopoverClose?.addEventListener("click", () => {
    setPopoverOpen(false);
    authChipEl?.focus();
  });

  document.addEventListener("click", (event) => {
    if (!tokenPopover || tokenPopover.hidden) {
      return;
    }
    const control = event.target.closest(".auth-control");
    if (!control) {
      setPopoverOpen(false);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") {
      return;
    }
    if (tokenPopover && !tokenPopover.hidden) {
      setPopoverOpen(false);
      authChipEl?.focus();
      return;
    }
    window.dispatchEvent(new CustomEvent("admin:escape"));
  });

  if (form) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (tokenSubmit?.disabled) {
        return;
      }
      setAdminToken(tokenInput.value);
      showAuthState("loading", "בודקת קוד ניהול…");
      pingAdmin().catch((error) => {
        showAuthState(
          "error",
          (error && error.userMessage) || "הבדיקה נכשלה.",
        );
      });
    });
  }

  // Start locked until a successful ping.
  setLocked(true);
  showPanel(currentPanelFromHash());

  if (getAdminToken()) {
    showAuthState("loading", "בודקת קוד ניהול…");
    pingAdmin().catch((error) => {
      showAuthState(
        "error",
        (error && error.userMessage) || "הבדיקה נכשלה.",
      );
      setPopoverOpen(true);
    });
  } else {
    showAuthState("loading", "לחצי על קוד ניהול כדי להתחבר.");
    setPopoverOpen(true);
  }
})();
