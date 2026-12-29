/**
 * Client booking flow: home → services → date → slots → details → confirmation.
 * Depends on config.js and api.js.
 */

(function initBooking() {
  const errorEl = document.getElementById("booking-error");
  const homePage = document.getElementById("step-home");
  const bookingFlow = document.getElementById("booking-flow");
  const startBtn = document.getElementById("booking-start");
  const FLOW_ORDER = ["services", "date", "slots", "details", "confirm"];
  const steps = {
    services: document.getElementById("step-services"),
    date: document.getElementById("step-date"),
    slots: document.getElementById("step-slots"),
    details: document.getElementById("step-details"),
    confirm: document.getElementById("step-confirm"),
  };
  const progressNav = document.getElementById("booking-progress");
  const progressFill = document.getElementById("booking-progress-fill");
  const progressItems = Array.from(
    document.querySelectorAll("[data-progress-step]"),
  );
  const servicesList = document.getElementById("services-list");
  const servicesEmpty = document.getElementById("services-empty");
  const servicesRetry = document.getElementById("services-retry");
  const serviceSummary = document.getElementById("selected-service-summary");
  const dateInput = document.getElementById("booking-date");
  const weekPrevBtn = document.getElementById("date-week-prev");
  const weekNextBtn = document.getElementById("date-week-next");
  const weekLabelEl = document.getElementById("date-week-label");
  const weekDaysEl = document.getElementById("date-week-days");
  const dateWeekEmpty = document.getElementById("date-week-empty");
  const dateWeekEmptyNext = document.getElementById("date-week-empty-next");
  const slotsList = document.getElementById("slots-list");
  const slotsEmpty = document.getElementById("slots-empty");
  const slotsEmptyOtherDay = document.getElementById("slots-empty-other-day");
  const slotsSummary = document.getElementById("slots-summary");
  const detailsSummary = document.getElementById("details-summary");
  const bookingForm = document.getElementById("booking-form");
  const bookingSubmit = document.getElementById("booking-submit");
  const confirmBody = document.getElementById("confirm-body");
  const confirmCancel = document.getElementById("confirm-cancel");
  const cancelLinkInput = document.getElementById("cancel-link");
  const copyCancelBtn = document.getElementById("copy-cancel-link");
  const copyCancelFeedback = document.getElementById("copy-cancel-feedback");
  const bookAnotherBtn = document.getElementById("book-another");
  const confirmHomeBtn = document.getElementById("confirm-home");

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

  /** @type {{ id: number, name: string, duration_minutes: number, price: string } | null} */
  let selectedService = null;
  /** @type {string} YYYY-MM-DD */
  let selectedDate = "";
  /** @type {string} HH:MM */
  let selectedSlot = "";
  /** @type {string} Sunday of the visible week, YYYY-MM-DD in Asia/Jerusalem. */
  let visibleWeekStart = startOfWeekSundayIso(jerusalemTodayIso());

  function showError(message) {
    if (!errorEl) {
      return;
    }
    errorEl.hidden = !message;
    errorEl.textContent = message || "";
  }

  function setFieldError(inputId, errorId, message) {
    const input = document.getElementById(inputId);
    const error = document.getElementById(errorId);
    if (input) {
      if (message) {
        input.setAttribute("aria-invalid", "true");
      } else {
        input.removeAttribute("aria-invalid");
      }
    }
    if (!error) {
      return;
    }
    error.hidden = !message;
    error.textContent = message || "";
  }

  function clearNameErrors() {
    setFieldError("client-first-name", "client-first-name-error", "");
    setFieldError("client-last-name", "client-last-name-error", "");
  }

  function clientDisplayName(firstName, lastName, fallback) {
    const combined = `${firstName || ""} ${lastName || ""}`.trim();
    return combined || fallback || "";
  }

  function updateProgress(stepName) {
    const index = FLOW_ORDER.indexOf(stepName);
    if (index < 0) {
      return;
    }
    const locked = stepName === "confirm";
    const fraction = (index + 1) / FLOW_ORDER.length;
    if (progressFill) {
      progressFill.style.width = `${Math.round(fraction * 100)}%`;
    }
    if (progressNav) {
      progressNav.classList.toggle("booking-progress-locked", locked);
    }
    for (const item of progressItems) {
      const key = item.getAttribute("data-progress-step");
      const itemIndex = FLOW_ORDER.indexOf(key);
      const button = item.querySelector("button");
      if (itemIndex < 0) {
        continue;
      }
      if (itemIndex < index) {
        item.setAttribute("data-progress-state", "done");
      } else if (itemIndex === index) {
        item.setAttribute("data-progress-state", "current");
      } else {
        item.removeAttribute("data-progress-state");
      }
      // Clickable only for reached steps before confirmation (not confirm itself).
      const clickable =
        !locked && key !== "confirm" && itemIndex <= index && itemIndex >= 0;
      if (clickable) {
        item.setAttribute("data-progress-clickable", "");
        if (button) {
          button.disabled = false;
        }
      } else {
        item.removeAttribute("data-progress-clickable");
        if (button) {
          button.disabled = locked || key === "confirm" || itemIndex > index;
        }
      }
    }
  }

  function showPipelineStep(name) {
    for (const [key, el] of Object.entries(steps)) {
      if (!el) {
        continue;
      }
      el.hidden = key !== name;
    }
    updateProgress(name);
  }

  /** Full first page — pipeline is not on screen. */
  function showHome() {
    showError("");
    selectedService = null;
    selectedDate = "";
    selectedSlot = "";
    visibleWeekStart = startOfWeekSundayIso(jerusalemTodayIso());
    document.body.classList.add("booking-on-home");
    document.body.classList.remove("booking-in-flow");
    if (homePage) {
      homePage.hidden = false;
    }
    if (bookingFlow) {
      bookingFlow.hidden = true;
    }
    if (progressNav) {
      progressNav.classList.remove("booking-progress-locked");
    }
    for (const el of Object.values(steps)) {
      if (el) {
        el.hidden = true;
      }
    }
    resetCancelLink();
  }

  function resetCancelLink() {
    if (confirmCancel) {
      confirmCancel.hidden = true;
    }
    if (cancelLinkInput) {
      cancelLinkInput.value = "";
    }
    if (copyCancelFeedback) {
      copyCancelFeedback.hidden = true;
      copyCancelFeedback.textContent = "";
    }
  }

  /**
   * Bookmarkable cancel URL relative to the current page so it works at
   * ``/`` and under ``/frontend/``.
   * @param {string} cancelToken
   * @returns {string}
   */
  function buildCancelUrl(cancelToken) {
    const url = new URL("cancel.html", window.location.href);
    url.searchParams.set("token", cancelToken);
    return url.href;
  }

  function showCancelLink(cancelToken) {
    if (!confirmCancel || !cancelLinkInput || !cancelToken) {
      resetCancelLink();
      return;
    }
    cancelLinkInput.value = buildCancelUrl(cancelToken);
    confirmCancel.hidden = false;
    if (copyCancelFeedback) {
      copyCancelFeedback.hidden = true;
      copyCancelFeedback.textContent = "";
    }
  }

  function showCopyFeedback(message) {
    if (!copyCancelFeedback) {
      return;
    }
    copyCancelFeedback.hidden = !message;
    copyCancelFeedback.textContent = message || "";
  }

  async function copyCancelLink() {
    const value = cancelLinkInput ? cancelLinkInput.value : "";
    if (!value) {
      return;
    }
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(value);
        showCopyFeedback("הקישור הועתק");
        return;
      }
    } catch {
      // Permission denied or insecure context — fall through to manual copy.
    }
    if (cancelLinkInput) {
      cancelLinkInput.focus();
      cancelLinkInput.select();
      cancelLinkInput.setSelectionRange(0, value.length);
    }
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    showCopyFeedback(
      copied ? "הקישור הועתק" : "העתיקי את הקישור ידנית מהשדה למעלה.",
    );
  }

  /** Enter the selection pipeline (services → … → confirm). */
  function enterFlow(firstStep) {
    document.body.classList.remove("booking-on-home");
    document.body.classList.add("booking-in-flow");
    if (homePage) {
      homePage.hidden = true;
    }
    if (bookingFlow) {
      bookingFlow.hidden = false;
    }
    showPipelineStep(firstStep);
  }

  /**
   * Navigate back without wiping name/phone. Only clears step-specific selection.
   * Matches Sprint 3 closeout (#109 / #125) plus home from #150.
   * @param {"home" | "services" | "date" | "slots"} target
   */
  function goBack(target) {
    if (progressNav && progressNav.classList.contains("booking-progress-locked")) {
      return;
    }
    showError("");
    if (target === "home") {
      showHome();
      return;
    }
    if (target === "services") {
      selectedService = null;
      selectedDate = "";
      selectedSlot = "";
      // Keep the already-loaded service list; do not reset the details form.
      enterFlow("services");
      return;
    }
    if (target === "date") {
      if (!selectedService) {
        enterFlow("services");
        return;
      }
      selectedSlot = "";
      openDateStep();
      return;
    }
    if (target === "slots") {
      if (!selectedService || !selectedDate) {
        goBack("date");
        return;
      }
      showPipelineStep("slots");
      if (selectedSlot) {
        for (const el of slotsList.querySelectorAll(".slot-btn")) {
          el.setAttribute(
            "aria-pressed",
            el.textContent === selectedSlot ? "true" : "false",
          );
        }
      }
    }
  }

  /**
   * Jump via progress bar. Only reached steps; locked after confirmation.
   * @param {string} target
   */
  function goToProgressStep(target) {
    if (progressNav && progressNav.classList.contains("booking-progress-locked")) {
      return;
    }
    showError("");
    if (target === "services") {
      selectedService = null;
      selectedDate = "";
      selectedSlot = "";
      visibleWeekStart = startOfWeekSundayIso(jerusalemTodayIso());
      enterFlow("services");
      return;
    }
    if (target === "date") {
      if (!selectedService) {
        return;
      }
      selectedSlot = "";
      openDateStep();
      return;
    }
    if (target === "slots") {
      if (!selectedService || !selectedDate) {
        return;
      }
      showPipelineStep("slots");
      if (selectedSlot) {
        for (const el of slotsList.querySelectorAll(".slot-btn")) {
          el.setAttribute(
            "aria-pressed",
            el.textContent === selectedSlot ? "true" : "false",
          );
        }
      }
      return;
    }
    if (target === "details") {
      if (!selectedService || !selectedDate || !selectedSlot) {
        return;
      }
      openDetailsStep();
    }
  }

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

  function formatFriendlyDate(iso) {
    return `${formatDayName(iso)} · ${formatDayDate(iso)}`;
  }

  function formatWeekLabel(fromIso, toIso) {
    const from = parseIsoDate(fromIso);
    const to = parseIsoDate(toIso);
    if (
      from.getUTCMonth() === to.getUTCMonth() &&
      from.getUTCFullYear() === to.getUTCFullYear()
    ) {
      return `<span class="week-range" dir="ltr">${from.getUTCDate()}–${to.getUTCDate()}</span> ${monthYearFormat.format(from)}`;
    }
    return `${fullDateFormat.format(from)} – ${fullDateFormat.format(to)}`;
  }

  function formatPrice(price) {
    const value = Number(price);
    if (Number.isNaN(value)) {
      return String(price);
    }
    return `₪${value.toLocaleString("he-IL", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    })}`;
  }

  function formatDuration(minutes) {
    if (minutes < 60) {
      return `${minutes} דק׳`;
    }
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (rest === 0) {
      return hours === 1 ? "שעה" : `${hours} שעות`;
    }
    return `${hours} שע׳ ${rest} דק׳`;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  /**
   * Build an ISO-8601 timestamp for a wall clock time in Asia/Jerusalem.
   * @param {string} dateYmd
   * @param {string} hhmm
   * @returns {string}
   */
  function toJerusalemIso(dateYmd, hhmm) {
    const noonUtc = new Date(`${dateYmd}T12:00:00.000Z`);
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: BUSINESS_TZ,
      timeZoneName: "longOffset",
    }).formatToParts(noonUtc);
    const tz =
      parts.find((part) => part.type === "timeZoneName")?.value || "GMT+02:00";
    const match = tz.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/i);
    let offset = "+02:00";
    if (match) {
      offset = `${match[1]}${pad2(Number(match[2]))}:${pad2(Number(match[3] || 0))}`;
    }
    return `${dateYmd}T${hhmm}:00${offset}`;
  }

  function serviceLabelHtml(service) {
    return `${escapeHtml(service.name)} · ${escapeHtml(formatDuration(service.duration_minutes))} · <span class="ltr-isolate" dir="ltr">${escapeHtml(formatPrice(service.price))}</span>`;
  }

  function serviceLabel(service) {
    return `${service.name} · ${formatDuration(service.duration_minutes)} · ${formatPrice(service.price)}`;
  }

  function syncOtherDateInput() {
    if (!dateInput) {
      return;
    }
    const today = jerusalemTodayIso();
    dateInput.min = today;
    dateInput.value = selectedDate && selectedDate >= today ? selectedDate : "";
  }

  function renderDateWeek() {
    if (!weekDaysEl || !weekLabelEl) {
      return;
    }
    const today = jerusalemTodayIso();
    const currentWeekStart = startOfWeekSundayIso(today);
    if (visibleWeekStart < currentWeekStart) {
      visibleWeekStart = currentWeekStart;
    }
    const weekEnd = addDaysIso(visibleWeekStart, 6);
    weekLabelEl.innerHTML = formatWeekLabel(visibleWeekStart, weekEnd);
    if (weekPrevBtn) {
      weekPrevBtn.disabled = visibleWeekStart <= currentWeekStart;
    }
    if (weekNextBtn) {
      weekNextBtn.disabled = false;
    }

    weekDaysEl.replaceChildren();
    let selectableDays = 0;
    for (let i = 0; i < 7; i += 1) {
      const iso = addDaysIso(visibleWeekStart, i);
      const isPast = iso < today;
      if (!isPast) {
        selectableDays += 1;
      }
      const isToday = iso === today;
      const isSelected = selectedDate === iso;
      const button = document.createElement("button");
      button.type = "button";
      button.className = `date-day-btn${isToday ? " is-today" : ""}`;
      button.dataset.date = iso;
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", isSelected ? "true" : "false");
      button.disabled = isPast;
      if (isPast) {
        button.setAttribute("aria-disabled", "true");
      }
      const badge = isToday ? "היום" : isPast ? "עבר" : "";
      button.innerHTML = `
        <span class="date-day-copy">
          <strong>${escapeHtml(formatDayName(iso))}</strong>
          <span>${escapeHtml(formatDayDate(iso))}</span>
        </span>
        ${
          badge
            ? `<span class="date-day-badge">${escapeHtml(badge)}</span>`
            : ""
        }
      `;
      if (!isPast) {
        button.addEventListener("click", () => {
          chooseDate(iso);
        });
      }
      weekDaysEl.appendChild(button);
    }
    if (dateWeekEmpty) {
      dateWeekEmpty.hidden = selectableDays > 0;
    }
    syncOtherDateInput();
  }

  /**
   * @param {string} iso YYYY-MM-DD
   */
  function chooseDate(iso) {
    const today = jerusalemTodayIso();
    if (!iso || iso < today) {
      return;
    }
    selectedDate = iso;
    visibleWeekStart = startOfWeekSundayIso(iso);
    loadSlots();
  }

  async function loadServices() {
    if (startBtn?.disabled) {
      return;
    }
    showError("");
    selectedService = null;
    selectedDate = "";
    selectedSlot = "";
    visibleWeekStart = startOfWeekSundayIso(jerusalemTodayIso());
    servicesList.replaceChildren();
    servicesEmpty.hidden = true;
    enterFlow("services");
    setControlBusy(startBtn, true);

    try {
      const { data } = await apiRequest("/services");
      const rows = Array.isArray(data) ? data : [];
      if (rows.length === 0) {
        servicesEmpty.hidden = false;
        return;
      }
      for (const service of rows) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "choice-card";
        button.innerHTML = `
          <strong>${escapeHtml(service.name)}</strong>
          <span class="meta">${escapeHtml(formatDuration(service.duration_minutes))} · <span class="ltr-isolate" dir="ltr">${escapeHtml(formatPrice(service.price))}</span></span>
        `;
        button.addEventListener("click", () => {
          selectedService = service;
          openDateStep();
        });
        servicesList.appendChild(button);
      }
    } catch (error) {
      showError(
        (error && error.userMessage) || "טעינת השירותים נכשלה. נסי שוב.",
      );
    } finally {
      setControlBusy(startBtn, false);
    }
  }

  function openDateStep() {
    showError("");
    if (!selectedService) {
      return;
    }
    const today = jerusalemTodayIso();
    serviceSummary.innerHTML = serviceLabelHtml(selectedService);
    if (selectedDate && selectedDate < today) {
      selectedDate = "";
    }
    if (selectedDate) {
      visibleWeekStart = startOfWeekSundayIso(selectedDate);
    } else if (visibleWeekStart < startOfWeekSundayIso(today)) {
      visibleWeekStart = startOfWeekSundayIso(today);
    }
    renderDateWeek();
    showPipelineStep("date");
  }

  /**
   * @param {{ preserveError?: boolean }} [options]
   */
  async function loadSlots(options = {}) {
    const preserved =
      options.preserveError && errorEl && !errorEl.hidden
        ? errorEl.textContent
        : "";
    if (!options.preserveError) {
      showError("");
    }
    if (!selectedService || !selectedDate) {
      return;
    }
    selectedSlot = "";
    slotsList.replaceChildren();
    slotsEmpty.hidden = true;
    slotsSummary.innerHTML = `${serviceLabelHtml(selectedService)} · ${escapeHtml(formatFriendlyDate(selectedDate))}`;
    showPipelineStep("slots");

    const path = `/slots?service_id=${encodeURIComponent(selectedService.id)}&date=${encodeURIComponent(selectedDate)}`;
    try {
      const { data } = await apiRequest(path);
      const slots = Array.isArray(data) ? data : [];
      if (slots.length === 0) {
        slotsEmpty.hidden = false;
        if (preserved) {
          showError(preserved);
        }
        return;
      }
      for (const slot of slots) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "slot-btn";
        button.textContent = slot;
        button.setAttribute("dir", "ltr");
        button.setAttribute("aria-pressed", "false");
        button.addEventListener("click", () => {
          selectedSlot = slot;
          for (const el of slotsList.querySelectorAll(".slot-btn")) {
            el.setAttribute("aria-pressed", "false");
          }
          button.setAttribute("aria-pressed", "true");
          openDetailsStep();
        });
        slotsList.appendChild(button);
      }
      if (preserved) {
        showError(preserved);
      }
    } catch (error) {
      showError((error && error.userMessage) || "טעינת השעות נכשלה.");
      showPipelineStep("date");
      renderDateWeek();
    }
  }

  function openDetailsStep() {
    showError("");
    clearNameErrors();
    if (!selectedService || !selectedDate || !selectedSlot) {
      return;
    }
    detailsSummary.innerHTML = `${serviceLabelHtml(selectedService)} · ${escapeHtml(formatFriendlyDate(selectedDate))} · <span class="ltr-isolate" dir="ltr">${escapeHtml(selectedSlot)}</span>`;
    showPipelineStep("details");
  }

  function isValidIsraeliMobile(phone) {
    return /^05\d{8}$/.test(phone);
  }

  async function submitBooking(event) {
    event.preventDefault();
    if (bookingSubmit?.disabled) {
      return;
    }
    showError("");
    if (!selectedService || !selectedDate || !selectedSlot) {
      return;
    }

    const firstName = document.getElementById("client-first-name").value.trim();
    const lastName = document.getElementById("client-last-name").value.trim();
    const clientPhone = document.getElementById("client-phone").value.trim();
    clearNameErrors();
    if (!firstName) {
      setFieldError(
        "client-first-name",
        "client-first-name-error",
        "נא למלא שם פרטי.",
      );
    }
    if (!lastName) {
      setFieldError(
        "client-last-name",
        "client-last-name-error",
        "נא למלא שם משפחה.",
      );
    }
    if (!firstName || !lastName) {
      showError(
        !firstName && !lastName
          ? "נא למלא שם פרטי ושם משפחה."
          : !firstName
            ? "נא למלא שם פרטי."
            : "נא למלא שם משפחה.",
      );
      const focusId = !firstName ? "client-first-name" : "client-last-name";
      document.getElementById(focusId)?.focus();
      return;
    }
    if (!isValidIsraeliMobile(clientPhone)) {
      showError("מספר הטלפון חייב להתחיל ב־05 ולהכיל 10 ספרות בדיוק.");
      return;
    }
    const startsAt = toJerusalemIso(selectedDate, selectedSlot);
    setControlBusy(bookingSubmit, true);

    try {
      const { data } = await apiRequest("/appointments", {
        method: "POST",
        body: JSON.stringify({
          service_id: selectedService.id,
          starts_at: startsAt,
          client_first_name: firstName,
          client_last_name: lastName,
          client_phone: clientPhone,
        }),
      });
      const displayName = clientDisplayName(
        data && data.client_first_name,
        data && data.client_last_name,
        (data && data.client_name) || `${firstName} ${lastName}`,
      );
      confirmBody.innerHTML = [
        "פרטי התור:",
        serviceLabelHtml(selectedService),
        `${escapeHtml(formatFriendlyDate(selectedDate))} בשעה <span class="ltr-isolate" dir="ltr">${escapeHtml(selectedSlot)}</span>`,
        `${escapeHtml(displayName)} · <span class="ltr-isolate" dir="ltr">${escapeHtml(clientPhone)}</span>`,
        data && data.id
          ? `מספר אישור: <span class="ltr-isolate" dir="ltr">${escapeHtml(String(data.id))}</span>`
          : "",
      ]
        .filter(Boolean)
        .join("<br />");
      bookingForm.reset();
      clearNameErrors();
      showCancelLink(data && data.cancel_token ? String(data.cancel_token) : "");
      showPipelineStep("confirm");
    } catch (error) {
      const message =
        (error && error.userMessage) || "קביעת התור נכשלה.";
      showError(message);
      if (error && error.status === 409) {
        // Refresh slots so the taken time disappears; keep name/phone filled.
        selectedSlot = "";
        await loadSlots({ preserveError: true });
      }
    } finally {
      setControlBusy(bookingSubmit, false);
    }
  }

  weekPrevBtn?.addEventListener("click", () => {
    const currentWeekStart = startOfWeekSundayIso(jerusalemTodayIso());
    const previous = addDaysIso(visibleWeekStart, -7);
    if (previous < currentWeekStart) {
      return;
    }
    showError("");
    visibleWeekStart = previous;
    renderDateWeek();
  });
  weekNextBtn?.addEventListener("click", () => {
    showError("");
    visibleWeekStart = addDaysIso(visibleWeekStart, 7);
    renderDateWeek();
  });
  dateWeekEmptyNext?.addEventListener("click", () => {
    showError("");
    visibleWeekStart = addDaysIso(visibleWeekStart, 7);
    renderDateWeek();
  });
  dateInput?.addEventListener("change", () => {
    const value = dateInput.value;
    if (!value) {
      return;
    }
    chooseDate(value);
  });
  bookingForm?.addEventListener("submit", submitBooking);
  bookAnotherBtn?.addEventListener("click", () => {
    showHome();
  });
  confirmHomeBtn?.addEventListener("click", () => {
    showHome();
  });
  copyCancelBtn?.addEventListener("click", () => {
    copyCancelLink();
  });
  startBtn?.addEventListener("click", () => {
    loadServices();
  });
  servicesRetry?.addEventListener("click", () => {
    loadServices();
  });
  slotsEmptyOtherDay?.addEventListener("click", () => {
    goBack("date");
  });

  for (const button of document.querySelectorAll("[data-back]")) {
    button.addEventListener("click", () => {
      const target = button.getAttribute("data-back");
      if (
        target === "home" ||
        target === "services" ||
        target === "date" ||
        target === "slots"
      ) {
        goBack(target);
      }
    });
  }

  for (const item of progressItems) {
    const button = item.querySelector("button");
    button?.addEventListener("click", () => {
      if (!item.hasAttribute("data-progress-clickable")) {
        return;
      }
      const target = item.getAttribute("data-progress-step");
      if (target) {
        goToProgressStep(target);
      }
    });
  }

  showHome();
})();
