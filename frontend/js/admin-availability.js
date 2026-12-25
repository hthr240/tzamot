/**
 * Admin availability week view: friendly Hebrew dates, tap start/end,
 * split shifts, closed days. Uses existing availability APIs.
 * Depends on config.js and api.js.
 */

(function initAdminAvailability() {
  const weekLabelEl = document.getElementById("availability-week-label");
  const daysEl = document.getElementById("availability-days");
  const weekEmptyEl = document.getElementById("availability-week-empty");
  const errorEl = document.getElementById("availability-error");
  const prevBtn = document.getElementById("availability-prev");
  const nextBtn = document.getElementById("availability-next");
  const generateBtn = document.getElementById("availability-generate");
  const confirmBtn = document.getElementById("availability-confirm");

  if (!daysEl || !weekLabelEl) {
    return;
  }

  const TIME_STEP_MINUTES = 30;
  const TIME_RANGE_START = 7 * 60;
  const TIME_RANGE_END = 21 * 60;

  const dayNameFormat = new Intl.DateTimeFormat("he-IL", { weekday: "long" });
  const dayDateFormat = new Intl.DateTimeFormat("he-IL", {
    day: "numeric",
    month: "long",
  });
  const monthYearFormat = new Intl.DateTimeFormat("he-IL", {
    month: "long",
    year: "numeric",
  });
  const fullDateFormat = new Intl.DateTimeFormat("he-IL", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  /** @type {Date} Sunday of the visible week (local calendar). */
  let weekStart = startOfWeekSunday(new Date());
  /** @type {Array<{ id: number, date: string, start_time: string, end_time: string }>} */
  let weekWindows = [];
  /** @type {string | null} ISO date of the expanded day editor. */
  let expandedDate = null;
  /** @type {{ start: string, end: string, editingId: number | null }} */
  let picker = { start: "", end: "", editingId: null };
  let mutationBusy = false;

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
    return String(value).slice(0, 5);
  }

  function toApiTime(value) {
    if (!value) {
      return value;
    }
    return value.length === 5 ? `${value}:00` : value;
  }

  function timeToMinutes(value) {
    const [hours, minutes] = formatTimeDisplay(value).split(":").map(Number);
    return hours * 60 + minutes;
  }

  function minutesToTime(total) {
    const hours = Math.floor(total / 60);
    const minutes = total % 60;
    return `${pad2(hours)}:${pad2(minutes)}`;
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

  function setWeekEmptyVisible(visible) {
    if (weekEmptyEl) {
      weekEmptyEl.hidden = !visible;
    }
  }

  function formatDayName(d) {
    return dayNameFormat.format(d);
  }

  function formatDayDate(d) {
    return dayDateFormat.format(d);
  }

  function formatWeekLabel() {
    const end = addDays(weekStart, 6);
    if (
      weekStart.getMonth() === end.getMonth() &&
      weekStart.getFullYear() === end.getFullYear()
    ) {
      return `${weekStart.getDate()}–${end.getDate()} ${monthYearFormat.format(weekStart)}`;
    }
    return `${fullDateFormat.format(weekStart)} – ${fullDateFormat.format(end)}`;
  }

  function updateWeekLabel() {
    weekLabelEl.textContent = formatWeekLabel();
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

  function extraTimesForDay(dayWindows) {
    const extras = [];
    for (const window of dayWindows) {
      extras.push(formatTimeDisplay(window.start_time));
      extras.push(formatTimeDisplay(window.end_time));
    }
    if (picker.start) {
      extras.push(picker.start);
    }
    if (picker.end) {
      extras.push(picker.end);
    }
    return extras;
  }

  function timeChoices(extras) {
    const set = new Set();
    for (
      let minutes = TIME_RANGE_START;
      minutes <= TIME_RANGE_END;
      minutes += TIME_STEP_MINUTES
    ) {
      set.add(minutesToTime(minutes));
    }
    for (const extra of extras || []) {
      if (extra) {
        set.add(formatTimeDisplay(extra));
      }
    }
    return Array.from(set).sort();
  }

  function formatTimeRange(start, end) {
    return `<span class="time-range" dir="ltr">${escapeHtml(formatTimeDisplay(start))}–${escapeHtml(formatTimeDisplay(end))}</span>`;
  }

  function hoursSummaryHtml(dayWindows) {
    if (!dayWindows.length) {
      return "יום חופש";
    }
    return dayWindows
      .map((window) => formatTimeRange(window.start_time, window.end_time))
      .join('<span class="hours-sep"> · </span>');
  }

  function resetPicker() {
    picker = { start: "", end: "", editingId: null };
  }

  function windowsOverlap(startA, endA, startB, endB) {
    return startA < endB && startB < endA;
  }

  function renderTimeGrid(role, choices, selected, minExclusive) {
    const buttons = choices
      .filter((time) => {
        if (minExclusive == null) {
          return true;
        }
        return timeToMinutes(time) > minExclusive;
      })
      .map((time) => {
        const pressed = selected === time ? "true" : "false";
        return `<button type="button" class="time-chip" data-action="pick-time" data-role="${role}" data-time="${escapeHtml(time)}" aria-pressed="${pressed}">${escapeHtml(time)}</button>`;
      })
      .join("");
    return `<div class="time-chip-grid" role="group" aria-label="${
      role === "start" ? "שעת התחלה" : "שעת סיום"
    }">${buttons}</div>`;
  }

  function renderEditor(iso, dayWindows) {
    const extras = extraTimesForDay(dayWindows);
    const choices = timeChoices(extras);
    const startMinutes = picker.start ? timeToMinutes(picker.start) : null;
    const saveLabel = picker.editingId ? "עדכון משמרת" : "הוספת משמרת";
    const pickerHint = picker.editingId
      ? "בחרי התחלה וסיום בלחיצה כדי לעדכן את המשמרת."
      : dayWindows.length
        ? "אפשר להוסיף משמרת נוספת באותו יום."
        : "בחרי שעת התחלה ואז שעת סיום.";

    const windowsHtml = dayWindows.length
      ? `<ul class="window-list">${dayWindows
          .map((window) => {
            const selected =
              picker.editingId === window.id ? " is-selected" : "";
            return `
              <li class="window-row${selected}" data-window-id="${window.id}">
                <button type="button" class="window-pick" data-action="edit-window" data-window-id="${window.id}">
                  ${formatTimeRange(window.start_time, window.end_time)}
                </button>
                <button type="button" class="window-remove" data-action="remove-window" data-window-id="${window.id}">הסרה</button>
              </li>`;
          })
          .join("")}</ul>`
      : `<p class="day-off-banner">${
          weekWindows.length
            ? "יום חופש — אין משמרות ביום זה."
            : "עדיין לא הוגדרו משמרות ליום זה. בחרי שעת התחלה ואז שעת סיום."
        }</p>`;

    return `
      <div class="day-editor" data-date="${iso}">
        <div class="day-editor-head">
          <button type="button" class="secondary" data-action="close-day" data-date="${iso}">סגירה</button>
        </div>
        ${windowsHtml}
        <p class="editor-hint meta">${pickerHint}</p>
        <div class="time-pick-block">
          <p class="time-pick-label">התחלה${
            picker.start ? ` · ${escapeHtml(picker.start)}` : ""
          }</p>
          ${renderTimeGrid("start", choices, picker.start, null)}
        </div>
        <div class="time-pick-block">
          <p class="time-pick-label">סיום${
            picker.end ? ` · ${escapeHtml(picker.end)}` : ""
          }</p>
          ${renderTimeGrid("end", choices, picker.end, startMinutes)}
        </div>
        <div class="form-actions day-editor-actions">
          <button type="button" data-action="save-window" data-date="${iso}">${saveLabel}</button>
          ${
            picker.editingId
              ? `<button type="button" class="secondary" data-action="cancel-edit">ביטול עריכה</button>`
              : picker.start || picker.end
                ? `<button type="button" class="secondary" data-action="cancel-pick">ביטול בחירה</button>`
                : ""
          }
          ${
            dayWindows.length
              ? `<button type="button" class="secondary" data-action="toggle-day-off" data-date="${iso}">יום חופש</button>`
              : ""
          }
        </div>
      </div>
    `;
  }

  function renderDays() {
    const byDate = groupByDate(weekWindows);
    daysEl.replaceChildren();

    for (let i = 0; i < 7; i += 1) {
      const dayDate = addDays(weekStart, i);
      const iso = toIsoDate(dayDate);
      const dayWindows = byDate.get(iso) || [];
      const isOpen = expandedDate === iso;
      const closed = dayWindows.length === 0;
      const card = document.createElement("article");
      card.className = `day-card${isOpen ? " is-open" : ""}${closed ? " is-closed" : ""}`;
      card.dataset.date = iso;

      card.innerHTML = `
        <button type="button" class="day-card-toggle" data-action="toggle-day" data-date="${iso}" aria-expanded="${isOpen ? "true" : "false"}">
          <span class="day-card-copy">
            <strong>${escapeHtml(formatDayName(dayDate))}</strong>
            <span class="day-card-date">${escapeHtml(formatDayDate(dayDate))}</span>
            <span class="day-card-hours">${hoursSummaryHtml(dayWindows)}</span>
          </span>
          <span class="day-status ${closed ? "is-closed" : "is-open"}">${
            closed ? "סגור" : dayWindows.length > 1 ? "מפוצל" : "פתוח"
          }</span>
        </button>
        ${isOpen ? renderEditor(iso, dayWindows) : ""}
      `;
      daysEl.appendChild(card);
    }
  }

  function currentDayWindows(iso) {
    return groupByDate(weekWindows).get(iso) || [];
  }

  async function loadWeek({ ensureGenerated = false } = {}) {
    showError("");
    updateWeekLabel();

    if (!getAdminToken()) {
      weekWindows = [];
      setWeekEmptyVisible(false);
      renderDays();
      showError("לחצי על קוד ניהול בראש המסך כדי להתחבר.");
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
      weekWindows = Array.isArray(data) ? data : [];
      if (expandedDate && (expandedDate < from || expandedDate > to)) {
        expandedDate = null;
        resetPicker();
      }
      setWeekEmptyVisible(weekWindows.length === 0);
      renderDays();
    } catch (error) {
      weekWindows = [];
      setWeekEmptyVisible(false);
      renderDays();
      showError((error && error.userMessage) || "טעינת הזמינות נכשלה.");
    }
  }

  async function saveWindow(iso) {
    if (mutationBusy) {
      return;
    }
    const start = picker.start;
    const end = picker.end;
    if (!start || !end) {
      showError("יש לבחור שעת התחלה ושעת סיום.");
      return;
    }
    if (timeToMinutes(end) <= timeToMinutes(start)) {
      showError("שעת הסיום חייבת להיות אחרי שעת ההתחלה.");
      return;
    }

    const dayWindows = currentDayWindows(iso);
    const others = dayWindows.filter((window) => window.id !== picker.editingId);
    const overlap = others.some((window) =>
      windowsOverlap(
        timeToMinutes(start),
        timeToMinutes(end),
        timeToMinutes(window.start_time),
        timeToMinutes(window.end_time),
      ),
    );
    if (overlap) {
      showError("המשמרת חופפת למשמרת אחרת באותו יום.");
      return;
    }

    showError("");
    mutationBusy = true;
    setControlBusy(generateBtn, true);
    setControlBusy(confirmBtn, true);
    try {
      if (picker.editingId) {
        const nextWindows = dayWindows.map((window) =>
          window.id === picker.editingId
            ? { start_time: toApiTime(start), end_time: toApiTime(end) }
            : {
                start_time: toApiTime(formatTimeDisplay(window.start_time)),
                end_time: toApiTime(formatTimeDisplay(window.end_time)),
              },
        );
        await apiRequest(`/admin/availability/days/${encodeURIComponent(iso)}`, {
          method: "PUT",
          body: JSON.stringify({ windows: nextWindows }),
        });
      } else {
        await apiRequest("/admin/availability", {
          method: "POST",
          body: JSON.stringify({
            date: iso,
            start_time: toApiTime(start),
            end_time: toApiTime(end),
          }),
        });
      }
      resetPicker();
      await loadWeek();
    } catch (error) {
      showError((error && error.userMessage) || "שמירת המשמרת נכשלה.");
    } finally {
      mutationBusy = false;
      setControlBusy(generateBtn, false);
      setControlBusy(confirmBtn, false);
    }
  }

  prevBtn?.addEventListener("click", () => {
    weekStart = addDays(weekStart, -7);
    expandedDate = null;
    resetPicker();
    loadWeek();
  });

  nextBtn?.addEventListener("click", () => {
    weekStart = addDays(weekStart, 7);
    expandedDate = null;
    resetPicker();
    loadWeek();
  });

  generateBtn?.addEventListener("click", () => {
    if (mutationBusy) {
      return;
    }
    mutationBusy = true;
    setControlBusy(generateBtn, true);
    setControlBusy(confirmBtn, true);
    loadWeek({ ensureGenerated: true }).finally(() => {
      mutationBusy = false;
      setControlBusy(generateBtn, false);
      setControlBusy(confirmBtn, false);
    });
  });

  confirmBtn?.addEventListener("click", () => {
    if (mutationBusy) {
      return;
    }
    showError("");
    mutationBusy = true;
    setControlBusy(generateBtn, true);
    setControlBusy(confirmBtn, true);
    apiRequest("/admin/availability/weeks/confirm", {
      method: "POST",
      body: JSON.stringify({ week_start: toIsoDate(weekStart) }),
    })
      .then(() => loadWeek())
      .catch((error) => {
        showError((error && error.userMessage) || "אישור השבוע נכשל.");
      })
      .finally(() => {
        mutationBusy = false;
        setControlBusy(generateBtn, false);
        setControlBusy(confirmBtn, false);
      });
  });

  daysEl.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) {
      return;
    }
    const action = button.getAttribute("data-action");
    showError("");

    if (action === "toggle-day") {
      const date = button.getAttribute("data-date");
      if (expandedDate === date) {
        expandedDate = null;
        resetPicker();
      } else {
        expandedDate = date;
        resetPicker();
      }
      renderDays();
      return;
    }

    if (action === "pick-time") {
      const role = button.getAttribute("data-role");
      const time = button.getAttribute("data-time") || "";
      if (role === "start") {
        picker.start = time;
        if (picker.end && timeToMinutes(picker.end) <= timeToMinutes(time)) {
          picker.end = "";
        }
      } else if (role === "end") {
        picker.end = time;
      }
      renderDays();
      return;
    }

    if (action === "edit-window") {
      const windowId = Number(button.getAttribute("data-window-id"));
      const window = weekWindows.find((row) => row.id === windowId);
      if (!window) {
        return;
      }
      picker = {
        start: formatTimeDisplay(window.start_time),
        end: formatTimeDisplay(window.end_time),
        editingId: window.id,
      };
      renderDays();
      return;
    }

    if (action === "cancel-edit" || action === "cancel-pick") {
      resetPicker();
      renderDays();
      return;
    }

    if (action === "close-day") {
      expandedDate = null;
      resetPicker();
      renderDays();
      return;
    }

    if (action === "save-window") {
      const date = button.getAttribute("data-date");
      if (date) {
        saveWindow(date);
      }
      return;
    }

    if (action === "remove-window") {
      if (mutationBusy) {
        return;
      }
      const windowId = button.getAttribute("data-window-id");
      mutationBusy = true;
      setControlBusy(button, true);
      apiRequest(`/admin/availability/${windowId}`, { method: "DELETE" })
        .then(() => {
          if (picker.editingId === Number(windowId)) {
            resetPicker();
          }
          return loadWeek();
        })
        .catch((error) => {
          showError((error && error.userMessage) || "הסרת החלון נכשלה.");
        })
        .finally(() => {
          mutationBusy = false;
          setControlBusy(button, false);
        });
      return;
    }

    if (action === "toggle-day-off") {
      if (mutationBusy) {
        return;
      }
      const date = button.getAttribute("data-date");
      const dayWindows = currentDayWindows(date);
      if (!dayWindows.length) {
        return;
      }
      if (!window.confirm("לסמן את היום כיום חופש? כל החלונות יוסרו.")) {
        return;
      }
      mutationBusy = true;
      setControlBusy(button, true);
      apiRequest(`/admin/availability/days/${date}`, {
        method: "PUT",
        body: JSON.stringify({ windows: [] }),
      })
        .then(() => {
          resetPicker();
          return loadWeek();
        })
        .catch((error) => {
          showError((error && error.userMessage) || "סימון יום חופש נכשל.");
        })
        .finally(() => {
          mutationBusy = false;
          setControlBusy(button, false);
        });
    }
  });

  window.addEventListener("admin:escape", () => {
    if ((location.hash || "#services").slice(1) !== "availability") {
      return;
    }
    if (!expandedDate) {
      return;
    }
    expandedDate = null;
    resetPicker();
    renderDays();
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
