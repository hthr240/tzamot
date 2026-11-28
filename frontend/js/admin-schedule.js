/**
 * Admin schedule views (day / week). Appointments API arrives in Sprint 3;
 * until then we show an honest empty state (and soft-handle 404).
 * Depends on config.js and api.js.
 */

(function initAdminSchedule() {
  const rangeLabelEl = document.getElementById("schedule-range-label");
  const listEl = document.getElementById("schedule-list");
  const emptyEl = document.getElementById("schedule-empty");
  const noteEl = document.getElementById("schedule-note");
  const errorEl = document.getElementById("schedule-error");
  const prevBtn = document.getElementById("schedule-prev");
  const nextBtn = document.getElementById("schedule-next");
  const modeButtons = Array.from(
    document.querySelectorAll("[data-schedule-mode]"),
  );

  if (!listEl || !rangeLabelEl) {
    return;
  }

  const DAY_NAMES = [
    "ראשון",
    "שני",
    "שלישי",
    "רביעי",
    "חמישי",
    "שישי",
    "שבת",
  ];

  /** @type {"day" | "week"} */
  let mode = "day";
  /** @type {Date} */
  let anchor = startOfDay(new Date());

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function toIsoDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function startOfDay(d) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  }

  function startOfWeekSunday(d) {
    const copy = startOfDay(d);
    copy.setDate(copy.getDate() - copy.getDay());
    return copy;
  }

  function addDays(d, n) {
    const copy = startOfDay(d);
    copy.setDate(copy.getDate() + n);
    return copy;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function showError(message) {
    if (!errorEl) {
      return;
    }
    errorEl.hidden = !message;
    errorEl.textContent = message || "";
  }

  function currentRange() {
    if (mode === "week") {
      const from = startOfWeekSunday(anchor);
      return { from, to: addDays(from, 6) };
    }
    return { from: anchor, to: anchor };
  }

  function updateRangeLabel() {
    const { from, to } = currentRange();
    if (mode === "day") {
      rangeLabelEl.textContent = `${DAY_NAMES[from.getDay()]} · ${toIsoDate(from)}`;
      return;
    }
    rangeLabelEl.textContent = `${toIsoDate(from)} – ${toIsoDate(to)}`;
  }

  function updateModeButtons() {
    for (const button of modeButtons) {
      const value = button.getAttribute("data-schedule-mode");
      if (value === mode) {
        button.setAttribute("aria-pressed", "true");
      } else {
        button.setAttribute("aria-pressed", "false");
      }
    }
  }

  function setMode(nextMode, { reload = true } = {}) {
    mode = nextMode === "week" ? "week" : "day";
    if (mode === "week") {
      anchor = startOfWeekSunday(anchor);
    }
    updateModeButtons();
    if (reload) {
      loadSchedule();
    } else {
      updateRangeLabel();
    }
  }

  function showEmpty(message) {
    listEl.replaceChildren();
    if (emptyEl) {
      emptyEl.hidden = false;
      emptyEl.textContent = message;
    }
  }

  function renderAppointments(rows) {
    listEl.replaceChildren();
    const items = Array.isArray(rows) ? rows : [];
    if (emptyEl) {
      emptyEl.hidden = items.length > 0;
      if (items.length === 0) {
        emptyEl.textContent = "אין תורים בטווח שנבחר.";
      }
    }

    for (const row of items) {
      const card = document.createElement("article");
      card.className = "schedule-card";
      const when = row.starts_at || row.start || "";
      const service = row.service_name || row.service || "שירות";
      const client = row.client_name || "לקוחה";
      const phone = row.client_phone || "";
      card.innerHTML = `
        <strong>${escapeHtml(String(when))}</strong>
        <p class="meta">${escapeHtml(String(service))} · ${escapeHtml(String(client))}${
          phone ? ` · ${escapeHtml(String(phone))}` : ""
        }</p>
      `;
      listEl.appendChild(card);
    }
  }

  async function loadSchedule() {
    showError("");
    updateRangeLabel();

    if (!getAdminToken()) {
      showEmpty("הזיני קוד ניהול ב״הגדרות״ כדי לטעון את היומן.");
      if (noteEl) {
        noteEl.hidden = false;
      }
      return;
    }

    const { from, to } = currentRange();
    const path = `/admin/appointments?from=${encodeURIComponent(toIsoDate(from))}&to=${encodeURIComponent(toIsoDate(to))}`;

    try {
      const { data } = await apiRequest(path);
      renderAppointments(data);
      if (noteEl) {
        noteEl.hidden = Array.isArray(data) && data.length > 0;
      }
    } catch (error) {
      // Endpoint lands in Sprint 3 — keep the layout ready with an empty state.
      if (error && (error.status === 404 || error.status === 405)) {
        showEmpty("אין תורים להצגה עדיין.");
        if (noteEl) {
          noteEl.hidden = false;
          noteEl.textContent =
            "ממשק היומן מוכן. GET /admin/appointments יתחבר בספרינט 3 (מנוע ההזמנות).";
        }
        return;
      }
      showEmpty("");
      if (emptyEl) {
        emptyEl.hidden = true;
      }
      showError((error && error.userMessage) || "טעינת היומן נכשלה.");
    }
  }

  prevBtn?.addEventListener("click", () => {
    anchor = addDays(anchor, mode === "week" ? -7 : -1);
    loadSchedule();
  });

  nextBtn?.addEventListener("click", () => {
    anchor = addDays(anchor, mode === "week" ? 7 : 1);
    loadSchedule();
  });

  for (const button of modeButtons) {
    button.addEventListener("click", () => {
      setMode(button.getAttribute("data-schedule-mode") || "day");
    });
  }

  window.addEventListener("admin:panel-shown", (event) => {
    if (event.detail === "schedule") {
      loadSchedule();
    }
  });

  window.addEventListener("admin:auth-ok", () => {
    if ((location.hash || "").slice(1) === "schedule") {
      loadSchedule();
    }
  });

  setMode("day", { reload: false });
  if ((location.hash || "").slice(1) === "schedule") {
    loadSchedule();
  }
})();
