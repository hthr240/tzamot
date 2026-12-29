/**
 * Admin schedule views (day / week): availability windows minus booked
 * appointments, rendered as a free vs occupied slot grid in Asia/Jerusalem.
 * Depends on config.js and api.js.
 */

(function initAdminSchedule() {
  const rangeLabelEl = document.getElementById("schedule-range-label");
  const listEl = document.getElementById("schedule-list");
  const emptyEl = document.getElementById("schedule-empty");
  const emptyTitleEl = document.getElementById("schedule-empty-title");
  const emptyHintEl = document.getElementById("schedule-empty-hint");
  const openAvailabilityBtn = document.getElementById(
    "schedule-open-availability",
  );
  const errorEl = document.getElementById("schedule-error");
  const legendEl = document.getElementById("schedule-legend");
  const prevBtn = document.getElementById("schedule-prev");
  const nextBtn = document.getElementById("schedule-next");
  const modeButtons = Array.from(
    document.querySelectorAll("[data-schedule-mode]"),
  );

  if (!listEl || !rangeLabelEl) {
    return;
  }

  const BUSINESS_TZ = "Asia/Jerusalem";

  const dayNameFormat = new Intl.DateTimeFormat("he-IL", {
    weekday: "long",
    timeZone: "UTC",
  });
  const dayDateFormat = new Intl.DateTimeFormat("he-IL", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  const monthYearFormat = new Intl.DateTimeFormat("he-IL", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const fullDateFormat = new Intl.DateTimeFormat("he-IL", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  /** @type {"day" | "week"} */
  let mode = "day";
  /** @type {string} ISO calendar date in Asia/Jerusalem. */
  let anchorIso = jerusalemTodayIso();

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function jerusalemTodayIso() {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: BUSINESS_TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }

  function parseIsoDate(iso) {
    const [year, month, day] = String(iso).split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day, 12));
  }

  function addDaysIso(iso, n) {
    const date = parseIsoDate(iso);
    date.setUTCDate(date.getUTCDate() + n);
    return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
  }

  function weekdayOfIso(iso) {
    return parseIsoDate(iso).getUTCDay();
  }

  function startOfWeekSundayIso(iso) {
    return addDaysIso(iso, -weekdayOfIso(iso));
  }

  function formatDayName(iso) {
    return dayNameFormat.format(parseIsoDate(iso));
  }

  function formatDayDate(iso) {
    return dayDateFormat.format(parseIsoDate(iso));
  }

  function formatWeekLabel(fromIso, toIso) {
    const from = parseIsoDate(fromIso);
    const to = parseIsoDate(toIso);
    if (
      from.getUTCMonth() === to.getUTCMonth() &&
      from.getUTCFullYear() === to.getUTCFullYear()
    ) {
      return `${from.getUTCDate()}–${to.getUTCDate()} ${monthYearFormat.format(from)}`;
    }
    return `${fullDateFormat.format(from)} – ${fullDateFormat.format(to)}`;
  }

  function formatTimeDisplay(value) {
    return String(value).slice(0, 5);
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

  function formatTimeRange(start, end) {
    const startLabel =
      typeof start === "number" ? minutesToTime(start) : formatTimeDisplay(start);
    const endLabel =
      typeof end === "number" ? minutesToTime(end) : formatTimeDisplay(end);
    return `<span class="time-range" dir="ltr">${escapeHtml(startLabel)}–${escapeHtml(endLabel)}</span>`;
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

  function setLegendVisible(visible) {
    if (legendEl) {
      legendEl.hidden = !visible;
    }
  }

  /**
   * Convert an API timestamptz into Asia/Jerusalem calendar date + minutes.
   * @param {string} iso
   * @returns {{ date: string, minutes: number } | null}
   */
  function jerusalemClock(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) {
      return null;
    }
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: BUSINESS_TZ,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
        .formatToParts(date)
        .map((part) => [part.type, part.value]),
    );
    const hour = Number(parts.hour);
    const minute = Number(parts.minute);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
      return null;
    }
    return {
      date: `${parts.year}-${parts.month}-${parts.day}`,
      minutes: hour * 60 + minute,
    };
  }

  /**
   * Clip a booked appointment onto one local calendar day.
   * @param {object} row
   * @param {string} dayIso
   * @returns {{ id: number|string, start: number, end: number, service: string, client: string, phone: string } | null}
   */
  function appointmentOnDay(row, dayIso) {
    const startClock = jerusalemClock(row.starts_at || "");
    const endClock = jerusalemClock(row.ends_at || "");
    if (!startClock || !endClock) {
      return null;
    }

    let start = startClock.date < dayIso ? 0 : startClock.minutes;
    let end = endClock.date > dayIso ? 24 * 60 : endClock.minutes;
    if (startClock.date > dayIso || endClock.date < dayIso) {
      return null;
    }
    if (endClock.date === dayIso && endClock.minutes === 0 && startClock.date < dayIso) {
      end = 24 * 60;
    }
    if (end <= start) {
      return null;
    }
    return {
      id: row.id,
      start,
      end,
      service: row.service_name || "שירות",
      client:
        (row.client_name && String(row.client_name).trim()) ||
        `${row.client_first_name || ""} ${row.client_last_name || ""}`.trim() ||
        "לקוחה",
      phone: row.client_phone || "",
    };
  }

  function currentRange() {
    if (mode === "week") {
      const from = startOfWeekSundayIso(anchorIso);
      return { from, to: addDaysIso(from, 6) };
    }
    return { from: anchorIso, to: anchorIso };
  }

  function updateRangeLabel() {
    const { from, to } = currentRange();
    if (mode === "day") {
      rangeLabelEl.textContent = `${formatDayName(from)} · ${formatDayDate(from)}`;
      return;
    }
    rangeLabelEl.textContent = formatWeekLabel(from, to);
  }

  function updateModeButtons() {
    for (const button of modeButtons) {
      const value = button.getAttribute("data-schedule-mode");
      button.setAttribute("aria-pressed", value === mode ? "true" : "false");
    }
  }

  function setMode(nextMode, { reload = true } = {}) {
    mode = nextMode === "week" ? "week" : "day";
    if (mode === "week") {
      anchorIso = startOfWeekSundayIso(anchorIso);
    }
    updateModeButtons();
    if (reload) {
      loadSchedule();
    } else {
      updateRangeLabel();
    }
  }

  function dayBackWeekHtml() {
    if (mode !== "day") {
      return "";
    }
    return `<button type="button" class="secondary schedule-back-week" data-back-week>חזרה לשבוע</button>`;
  }

  function showEmpty(message) {
    listEl.innerHTML = dayBackWeekHtml();
    bindDayBackButton();
    setLegendVisible(false);
    if (emptyEl) {
      emptyEl.hidden = !message;
    }
    if (emptyTitleEl) {
      emptyTitleEl.textContent = message || "";
    }
    if (emptyHintEl) {
      emptyHintEl.hidden = !message;
    }
    if (openAvailabilityBtn) {
      openAvailabilityBtn.hidden = !message;
    }
  }

  function groupWindowsByDate(windows, fromIso, toIso) {
    const map = new Map();
    let cursor = fromIso;
    while (cursor <= toIso) {
      map.set(cursor, []);
      cursor = addDaysIso(cursor, 1);
    }
    for (const row of windows || []) {
      const date = String(row.date || "");
      if (!map.has(date)) {
        map.set(date, []);
      }
      map.get(date).push(row);
    }
    for (const list of map.values()) {
      list.sort((a, b) =>
        String(a.start_time).localeCompare(String(b.start_time)),
      );
    }
    return map;
  }

  /**
   * Build chronological free/occupied blocks for one day.
   * Free gaps come from availability windows minus booked intervals, so leftover
   * tail time stays visible even when no service duration can start there.
   *
   * @param {Array<{ start_time: string, end_time: string }>} windows
   * @param {Array<object>} appointments
   * @param {string} dayIso
   */
  function buildDayBlocks(windows, appointments, dayIso) {
    const busy = (appointments || [])
      .map((row) => appointmentOnDay(row, dayIso))
      .filter(Boolean)
      .sort((a, b) => a.start - b.start || a.end - b.end);

    const blocks = [];
    const coveredIds = new Set();
    const sortedWindows = [...(windows || [])].sort(
      (a, b) => timeToMinutes(a.start_time) - timeToMinutes(b.start_time),
    );

    let previousWindowEnd = null;
    for (const window of sortedWindows) {
      const windowStart = timeToMinutes(window.start_time);
      const windowEnd = timeToMinutes(window.end_time);
      if (windowEnd <= windowStart) {
        continue;
      }
      if (previousWindowEnd != null && windowStart > previousWindowEnd) {
        blocks.push({
          type: "closed",
          start: previousWindowEnd,
          end: windowStart,
        });
      }

      let cursor = windowStart;
      const overlapping = busy.filter(
        (appt) => appt.start < windowEnd && appt.end > windowStart,
      );
      for (const appt of overlapping) {
        const occStart = Math.max(appt.start, cursor, windowStart);
        const occEnd = Math.min(appt.end, windowEnd);
        if (occStart > cursor) {
          blocks.push({ type: "free", start: cursor, end: occStart });
        }
        if (occEnd > occStart) {
          blocks.push({
            type: "occupied",
            start: occStart,
            end: occEnd,
            appointment: appt,
          });
          coveredIds.add(String(appt.id));
        }
        cursor = Math.max(cursor, occEnd);
      }
      if (cursor < windowEnd) {
        blocks.push({ type: "free", start: cursor, end: windowEnd });
      }
      previousWindowEnd = windowEnd;
    }

    for (const appt of busy) {
      if (!coveredIds.has(String(appt.id))) {
        blocks.push({
          type: "occupied",
          start: appt.start,
          end: appt.end,
          appointment: appt,
          outsideHours: true,
        });
      }
    }

    blocks.sort((a, b) => a.start - b.start || a.end - b.end);
    return blocks;
  }

  function daySummary(windows, appointments, dayIso) {
    const blocks = buildDayBlocks(windows, appointments, dayIso);
    const occupied = blocks.filter((block) => block.type === "occupied");
    const freeMinutes = blocks
      .filter((block) => block.type === "free")
      .reduce((sum, block) => sum + (block.end - block.start), 0);
    return {
      closed: !(windows || []).length,
      occupiedCount: occupied.length,
      freeMinutes,
      blocks,
    };
  }

  function renderOccupiedBlock(block) {
    const appt = block.appointment;
    const phone = appt.phone
      ? ` · <span class="ltr-isolate" dir="ltr">${escapeHtml(String(appt.phone))}</span>`
      : "";
    const outside = block.outsideHours
      ? `<p class="meta slot-outside">מחוץ לשעות הזמינות</p>`
      : "";
    return `
      <article class="slot-block is-occupied" data-appointment-id="${escapeHtml(String(appt.id))}">
        <div class="slot-block-head">
          <span class="slot-status is-occupied">תפוס</span>
          ${formatTimeRange(block.start, block.end)}
        </div>
        <p class="slot-client"><strong>${escapeHtml(String(appt.client))}</strong></p>
        <p class="meta">${escapeHtml(String(appt.service))}${phone}</p>
        ${outside}
        <div class="schedule-card-actions">
          <button type="button" class="secondary schedule-cancel" data-id="${escapeHtml(String(appt.id))}" data-client="${escapeHtml(String(appt.client))}">
            ביטול תור
          </button>
        </div>
      </article>
    `;
  }

  function renderFreeBlock(block) {
    return `
      <article class="slot-block is-free">
        <div class="slot-block-head">
          <span class="slot-status is-free">פנוי</span>
          ${formatTimeRange(block.start, block.end)}
        </div>
        <p class="meta">אפשר לקבוע תור בחלון הזה.</p>
      </article>
    `;
  }

  function renderClosedGap(block) {
    return `
      <article class="slot-block is-gap">
        <div class="slot-block-head">
          <span class="slot-status is-gap">הפסקה</span>
          ${formatTimeRange(block.start, block.end)}
        </div>
      </article>
    `;
  }

  function renderDayGrid(dayIso, windows, appointments) {
    const summary = daySummary(windows, appointments, dayIso);
    if (summary.closed && summary.occupiedCount === 0) {
      const saturday = weekdayOfIso(dayIso) === 6;
      showEmpty(
        saturday
          ? "יום שבת — אין זמינות ביום זה."
          : "אין זמינות ביום זה. אפשר להגדיר משמרות במסך זמינות.",
      );
      return;
    }

    setLegendVisible(true);
    if (emptyEl) {
      emptyEl.hidden = true;
    }

    const html = summary.blocks
      .map((block) => {
        if (block.type === "occupied") {
          return renderOccupiedBlock(block);
        }
        if (block.type === "free") {
          return renderFreeBlock(block);
        }
        return renderClosedGap(block);
      })
      .join("");

    listEl.innerHTML = `
      ${dayBackWeekHtml()}
      <div class="slot-grid" role="list">${html}</div>
    `;
    bindDayBackButton();
    bindCancelButtons();
  }

  function weekDayStatus(summary) {
    if (summary.closed && summary.occupiedCount === 0) {
      return { className: "is-closed", label: "סגור" };
    }
    if (summary.occupiedCount > 0 && summary.freeMinutes > 0) {
      return { className: "is-mixed", label: "תפוס ופנוי" };
    }
    if (summary.occupiedCount > 0) {
      return { className: "is-busy", label: "תפוס" };
    }
    return { className: "is-open", label: "פנוי" };
  }

  function renderWeekOverview(fromIso, windowsByDate, appointments) {
    setLegendVisible(false);
    if (emptyEl) {
      emptyEl.hidden = true;
    }

    const cards = [];
    for (let i = 0; i < 7; i += 1) {
      const dayIso = addDaysIso(fromIso, i);
      const windows = windowsByDate.get(dayIso) || [];
      const summary = daySummary(windows, appointments, dayIso);
      const status = weekDayStatus(summary);
      const hours = windows.length
        ? windows
            .map((window) => formatTimeRange(window.start_time, window.end_time))
            .join('<span class="hours-sep"> · </span>')
        : "אין משמרות";
      const bookingsLabel =
        summary.occupiedCount === 0
          ? "אין תורים"
          : summary.occupiedCount === 1
            ? "תור אחד"
            : `${summary.occupiedCount} תורים`;

      cards.push(`
        <button type="button" class="schedule-day-card${summary.closed ? " is-closed" : ""}" data-open-day="${escapeHtml(dayIso)}">
          <span class="day-card-copy">
            <strong>${escapeHtml(formatDayName(dayIso))}</strong>
            <span class="day-card-date">${escapeHtml(formatDayDate(dayIso))}</span>
            <span class="day-card-hours">${hours}</span>
            <span class="day-card-hours">${escapeHtml(bookingsLabel)}</span>
          </span>
          <span class="day-status ${status.className}">${status.label}</span>
        </button>
      `);
    }

    listEl.innerHTML = `<div class="schedule-week-list">${cards.join("")}</div>`;
    for (const button of listEl.querySelectorAll("[data-open-day]")) {
      button.addEventListener("click", () => {
        anchorIso = button.getAttribute("data-open-day") || anchorIso;
        setMode("day");
      });
    }
  }

  function bindDayBackButton() {
    const button = listEl.querySelector("[data-back-week]");
    button?.addEventListener("click", () => {
      setMode("week");
    });
  }

  function bindCancelButtons() {
    for (const button of listEl.querySelectorAll(".schedule-cancel")) {
      button.addEventListener("click", () => {
        cancelAppointment(
          button.getAttribute("data-id"),
          button.getAttribute("data-client") || "",
          button,
        );
      });
    }
  }

  /**
   * @param {number|string} id
   * @param {string} clientName
   */
  async function cancelAppointment(id, clientName, button) {
    if (button?.disabled) {
      return;
    }
    showError("");
    const label = clientName ? ` של ${clientName}` : "";
    if (!window.confirm(`לבטל את התור${label}?`)) {
      return;
    }
    setControlBusy(button, true);
    try {
      await apiRequest(`/admin/appointments/${encodeURIComponent(String(id))}`, {
        method: "DELETE",
      });
      await loadSchedule();
    } catch (error) {
      showError((error && error.userMessage) || "ביטול התור נכשל.");
    } finally {
      setControlBusy(button, false);
    }
  }

  async function loadSchedule() {
    showError("");
    updateRangeLabel();

    if (!getAdminToken()) {
      showEmpty("לחצי על קוד ניהול בראש המסך כדי להתחבר.");
      return;
    }

    const { from, to } = currentRange();
    const appointmentsPath = `/admin/appointments?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    const availabilityPath = `/admin/availability?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;

    try {
      const [appointmentsResult, availabilityResult] = await Promise.all([
        apiRequest(appointmentsPath),
        apiRequest(availabilityPath),
      ]);
      const appointments = Array.isArray(appointmentsResult.data)
        ? appointmentsResult.data
        : [];
      const windows = Array.isArray(availabilityResult.data)
        ? availabilityResult.data
        : [];
      const windowsByDate = groupWindowsByDate(windows, from, to);

      if (mode === "week") {
        renderWeekOverview(from, windowsByDate, appointments);
        return;
      }

      renderDayGrid(from, windowsByDate.get(from) || [], appointments);
    } catch (error) {
      showEmpty("");
      if (emptyEl) {
        emptyEl.hidden = true;
      }
      setLegendVisible(false);
      showError((error && error.userMessage) || "טעינת היומן נכשלה.");
    }
  }

  prevBtn?.addEventListener("click", () => {
    anchorIso = addDaysIso(anchorIso, mode === "week" ? -7 : -1);
    loadSchedule();
  });

  nextBtn?.addEventListener("click", () => {
    anchorIso = addDaysIso(anchorIso, mode === "week" ? 7 : 1);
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

  openAvailabilityBtn?.addEventListener("click", () => {
    location.hash = "#availability";
  });

  setMode("day", { reload: false });
  if ((location.hash || "").slice(1) === "schedule") {
    loadSchedule();
  }
})();
