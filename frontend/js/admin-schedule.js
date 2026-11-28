/**
 * Admin schedule views (day / week) backed by GET/DELETE /admin/appointments.
 * Depends on config.js and api.js.
 */

(function initAdminSchedule() {
  const rangeLabelEl = document.getElementById("schedule-range-label");
  const listEl = document.getElementById("schedule-list");
  const emptyEl = document.getElementById("schedule-empty");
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

  /**
   * Format an API timestamptz for the יומן in Asia/Jerusalem.
   * @param {string} iso
   * @returns {string}
   */
  function formatWhen(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return String(iso || "");
    }
    const datePart = new Intl.DateTimeFormat("he-IL", {
      timeZone: "Asia/Jerusalem",
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
    }).format(date);
    const timePart = new Intl.DateTimeFormat("he-IL", {
      timeZone: "Asia/Jerusalem",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date);
    return `${datePart} · ${timePart}`;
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

  /**
   * @param {unknown} rows
   */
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
      const when = formatWhen(row.starts_at || "");
      const service = row.service_name || "שירות";
      const client = row.client_name || "לקוחה";
      const phone = row.client_phone || "";
      const id = row.id;

      card.innerHTML = `
        <strong>${escapeHtml(when)}</strong>
        <p class="meta">${escapeHtml(String(service))} · ${escapeHtml(String(client))}${
          phone ? ` · ${escapeHtml(String(phone))}` : ""
        }</p>
        <div class="schedule-card-actions">
          <button type="button" class="secondary schedule-cancel" data-id="${escapeHtml(String(id))}">
            ביטול תור
          </button>
        </div>
      `;
      const cancelBtn = card.querySelector(".schedule-cancel");
      cancelBtn?.addEventListener("click", () => {
        cancelAppointment(id, client);
      });
      listEl.appendChild(card);
    }
  }

  /**
   * @param {number|string} id
   * @param {string} clientName
   */
  async function cancelAppointment(id, clientName) {
    showError("");
    const label = clientName ? ` של ${clientName}` : "";
    if (!window.confirm(`לבטל את התור${label}?`)) {
      return;
    }
    try {
      await apiRequest(`/admin/appointments/${encodeURIComponent(String(id))}`, {
        method: "DELETE",
      });
      await loadSchedule();
    } catch (error) {
      showError((error && error.userMessage) || "ביטול התור נכשל.");
    }
  }

  async function loadSchedule() {
    showError("");
    updateRangeLabel();

    if (!getAdminToken()) {
      showEmpty("הזיני קוד ניהול ב״הגדרות״ כדי לטעון את היומן.");
      return;
    }

    const { from, to } = currentRange();
    const path = `/admin/appointments?from=${encodeURIComponent(toIsoDate(from))}&to=${encodeURIComponent(toIsoDate(to))}`;

    try {
      const { data } = await apiRequest(path);
      renderAppointments(data);
    } catch (error) {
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
