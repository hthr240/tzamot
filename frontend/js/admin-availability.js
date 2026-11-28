/**
 * Admin availability week view: list/add/remove windows, day off, confirm week.
 * Depends on config.js and api.js.
 */

(function initAdminAvailability() {
  const weekLabelEl = document.getElementById("availability-week-label");
  const daysEl = document.getElementById("availability-days");
  const errorEl = document.getElementById("availability-error");
  const prevBtn = document.getElementById("availability-prev");
  const nextBtn = document.getElementById("availability-next");
  const generateBtn = document.getElementById("availability-generate");
  const confirmBtn = document.getElementById("availability-confirm");

  if (!daysEl || !weekLabelEl) {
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

  /** @type {Date} Sunday of the visible week (local calendar). */
  let weekStart = startOfWeekSunday(new Date());

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function toIsoDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function startOfWeekSunday(d) {
    const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    copy.setDate(copy.getDate() - copy.getDay()); // JS: 0 = Sunday
    return copy;
  }

  function addDays(d, n) {
    const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    copy.setDate(copy.getDate() + n);
    return copy;
  }

  function formatTimeDisplay(value) {
    // API returns "HH:MM:SS"
    return String(value).slice(0, 5);
  }

  function toApiTime(value) {
    // input[type=time] → "HH:MM" ; API accepts that via pydantic time
    if (!value) {
      return value;
    }
    return value.length === 5 ? `${value}:00` : value;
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

  function updateWeekLabel() {
    const end = addDays(weekStart, 6);
    weekLabelEl.textContent = `${toIsoDate(weekStart)} – ${toIsoDate(end)}`;
  }

  function groupByDate(windows) {
    const map = new Map();
    for (let i = 0; i < 7; i += 1) {
      map.set(toIsoDate(addDays(weekStart, i)), []);
    }
    for (const row of windows || []) {
      if (!map.has(row.date)) {
        map.set(row.date, []);
      }
      map.get(row.date).push(row);
    }
    for (const list of map.values()) {
      list.sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));
    }
    return map;
  }

  function renderDays(windows) {
    const byDate = groupByDate(windows);
    daysEl.replaceChildren();

    for (let i = 0; i < 7; i += 1) {
      const dayDate = addDays(weekStart, i);
      const iso = toIsoDate(dayDate);
      const dayWindows = byDate.get(iso) || [];
      const card = document.createElement("article");
      card.className = "day-card";
      card.dataset.date = iso;

      const windowsHtml = dayWindows
        .map(
          (w) => `
            <li class="window-row" data-window-id="${w.id}">
              <span>${escapeHtml(formatTimeDisplay(w.start_time))}–${escapeHtml(formatTimeDisplay(w.end_time))}</span>
              <button type="button" data-action="remove-window" data-window-id="${w.id}">הסרה</button>
            </li>`,
        )
        .join("");

      card.innerHTML = `
        <header class="day-card-header">
          <strong>${DAY_NAMES[i]}</strong>
          <span class="meta">${iso}</span>
        </header>
        ${
          dayWindows.length
            ? `<ul class="window-list">${windowsHtml}</ul>`
            : `<p class="meta day-off">יום חופש / אין חלונות</p>`
        }
        <form class="stack day-add-form" data-date="${iso}">
          <div class="time-row">
            <label>
              התחלה
              <input type="time" name="start_time" required />
            </label>
            <label>
              סיום
              <input type="time" name="end_time" required />
            </label>
          </div>
          <div class="form-actions">
            <button type="submit">הוסף חלון</button>
            <button type="button" class="secondary" data-action="day-off" data-date="${iso}">
              יום חופש
            </button>
          </div>
        </form>
      `;
      daysEl.appendChild(card);
    }
  }

  async function loadWeek({ ensureGenerated = false } = {}) {
    showError("");
    updateWeekLabel();

    if (!getAdminToken()) {
      renderDays([]);
      showError("הזיני קוד ניהול ב״הגדרות״ כדי לטעון זמינות.");
      return;
    }

    try {
      if (ensureGenerated) {
        await apiRequest("/admin/availability/generate", {
          method: "POST",
          body: JSON.stringify({
            weeks: 1,
            from_date: toIsoDate(weekStart),
          }),
        });
      }

      const from = toIsoDate(weekStart);
      const to = toIsoDate(addDays(weekStart, 6));
      const { data } = await apiRequest(
        `/admin/availability?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      );
      renderDays(data);
    } catch (error) {
      renderDays([]);
      showError((error && error.userMessage) || "טעינת הזמינות נכשלה.");
    }
  }

  prevBtn?.addEventListener("click", () => {
    weekStart = addDays(weekStart, -7);
    loadWeek();
  });

  nextBtn?.addEventListener("click", () => {
    weekStart = addDays(weekStart, 7);
    loadWeek();
  });

  generateBtn?.addEventListener("click", () => {
    loadWeek({ ensureGenerated: true });
  });

  confirmBtn?.addEventListener("click", () => {
    showError("");
    apiRequest("/admin/availability/weeks/confirm", {
      method: "POST",
      body: JSON.stringify({ week_start: toIsoDate(weekStart) }),
    })
      .then(() => loadWeek())
      .catch((error) => {
        showError((error && error.userMessage) || "אישור השבוע נכשל.");
      });
  });

  daysEl.addEventListener("submit", (event) => {
    const form = event.target.closest("form.day-add-form");
    if (!form) {
      return;
    }
    event.preventDefault();
    showError("");

    const date = form.dataset.date;
    const start = form.start_time.value;
    const end = form.end_time.value;
    if (!start || !end) {
      showError("יש לבחור שעת התחלה וסיום.");
      return;
    }

    apiRequest("/admin/availability", {
      method: "POST",
      body: JSON.stringify({
        date,
        start_time: toApiTime(start),
        end_time: toApiTime(end),
      }),
    })
      .then(() => loadWeek())
      .catch((error) => {
        showError((error && error.userMessage) || "הוספת החלון נכשלה.");
      });
  });

  daysEl.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) {
      return;
    }
    const action = button.getAttribute("data-action");
    showError("");

    if (action === "remove-window") {
      const windowId = button.getAttribute("data-window-id");
      apiRequest(`/admin/availability/${windowId}`, { method: "DELETE" })
        .then(() => loadWeek())
        .catch((error) => {
          showError((error && error.userMessage) || "הסרת החלון נכשלה.");
        });
      return;
    }

    if (action === "day-off") {
      const date = button.getAttribute("data-date");
      if (!window.confirm("לסמן את היום כיום חופש? כל החלונות יוסרו.")) {
        return;
      }
      apiRequest(`/admin/availability/days/${date}`, {
        method: "PUT",
        body: JSON.stringify({ windows: [] }),
      })
        .then(() => loadWeek())
        .catch((error) => {
          showError((error && error.userMessage) || "סימון יום חופש נכשל.");
        });
    }
  });

  window.addEventListener("admin:panel-shown", (event) => {
    if (event.detail === "availability") {
      loadWeek();
    }
  });

  window.addEventListener("admin:auth-ok", () => {
    if ((location.hash || "").slice(1) === "availability") {
      loadWeek();
    }
  });

  if ((location.hash || "").slice(1) === "availability") {
    loadWeek();
  }
})();
