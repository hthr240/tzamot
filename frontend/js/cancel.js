/**
 * Client cancel flow: token landing or phone + last name lookup, then confirm.
 * Depends on config.js and api.js. Lookup and DELETE stay on the live API.
 */

(function initCancel() {
  const BUSINESS_TZ = "Asia/Jerusalem";
  const COPY = {
    success: "התור בוטל",
    tooLate:
      "לא ניתן לבטל פחות מ־24 שעות לפני התור. אנא צרי קשר עם הסלון.",
    notFound: "לא מצאנו תור מתאים. בדקי את הפרטים או פני לסלון.",
    rateLimited: "יותר מדי ניסיונות. נסי שוב בעוד כמה דקות.",
    alreadyCancelled: "התור כבר בוטל.",
    validation:
      "נא למלא שם משפחה ומספר נייד בפורמט 05XXXXXXXX (05 ואז עוד 8 ספרות).",
    phoneInvalid: "מספר הטלפון חייב להתחיל ב־05 ולהכיל 10 ספרות בדיוק.",
    lastNameRequired: "נא למלא שם משפחה.",
  };

  const errorEl = document.getElementById("cancel-error");
  const emptyNextEl = document.getElementById("cancel-empty-next");
  const lookupSection = document.getElementById("cancel-lookup");
  const tokenMissSection = document.getElementById("cancel-token-miss");
  const listSection = document.getElementById("cancel-list");
  const confirmSection = document.getElementById("cancel-confirm");
  const successSection = document.getElementById("cancel-success");
  const lookupForm = document.getElementById("cancel-lookup-form");
  const lookupSubmit = document.getElementById("cancel-lookup-submit");
  const phoneInput = document.getElementById("cancel-phone");
  const lastNameInput = document.getElementById("cancel-last-name");
  const appointmentsEl = document.getElementById("cancel-appointments");
  const summaryEl = document.getElementById("cancel-summary");
  const statusMessageEl = document.getElementById("cancel-status-message");
  const startCancelBtn = document.getElementById("cancel-start");
  const askBox = document.getElementById("cancel-ask");
  const confirmYesBtn = document.getElementById("cancel-confirm-yes");
  const confirmNoBtn = document.getElementById("cancel-confirm-no");
  const usePhoneBtn = document.getElementById("cancel-use-phone");
  const listBackBtn = document.getElementById("cancel-list-back");
  const confirmBackBtn = document.getElementById("cancel-confirm-back");
  const homeBackLink = document.getElementById("cancel-home-back");

  const dayNameFormat = new Intl.DateTimeFormat("he-IL", {
    weekday: "long",
    timeZone: BUSINESS_TZ,
  });
  const dayDateFormat = new Intl.DateTimeFormat("he-IL", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: BUSINESS_TZ,
  });
  const timeFormat = new Intl.DateTimeFormat("he-IL", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: BUSINESS_TZ,
  });

  /** @type {"token" | "phone"} */
  let proofPath = "phone";
  /** @type {string} */
  let cancelToken = "";
  /** @type {string} */
  let clientPhone = "";
  /** @type {string} */
  let clientLastName = "";
  /** @type {Array<Record<string, unknown>>} */
  let matches = [];
  /** @type {Record<string, unknown> | null} */
  let selected = null;
  /** @type {"lookup" | "list" | "confirm" | "token-miss" | "success"} */
  let currentStep = "lookup";

  function showError(message) {
    if (errorEl) {
      errorEl.hidden = !message;
      errorEl.textContent = message || "";
    }
    if (emptyNextEl) {
      emptyNextEl.hidden = message !== COPY.notFound;
    }
  }

  function setFieldError(input, errorId, message) {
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

  function hideAllSteps() {
    for (const el of [
      lookupSection,
      tokenMissSection,
      listSection,
      confirmSection,
      successSection,
    ]) {
      if (el) {
        el.hidden = true;
      }
    }
  }

  function showStep(step) {
    currentStep = step;
    hideAllSteps();
    const map = {
      lookup: lookupSection,
      "token-miss": tokenMissSection,
      list: listSection,
      confirm: confirmSection,
      success: successSection,
    };
    const el = map[step];
    if (el) {
      el.hidden = false;
    }
    if (homeBackLink) {
      homeBackLink.hidden = step === "success";
    }
  }

  function isValidIsraeliMobile(phone) {
    return /^05\d{8}$/.test(phone);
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
   * @param {string} iso
   * @returns {Date | null}
   */
  function parseInstant(iso) {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  /**
   * Local Asia/Jerusalem date + time, aligned with booking confirmation copy.
   * @param {Record<string, unknown>} appointment
   * @returns {string}
   */
  function formatAppointmentWhen(appointment) {
    const start = parseInstant(String(appointment.starts_at || ""));
    if (!start) {
      return "";
    }
    const day = `${dayNameFormat.format(start)} · ${dayDateFormat.format(start)}`;
    const time = timeFormat.format(start);
    return `${day} בשעה ${time}`;
  }

  function appointmentSummaryText(appointment) {
    const service = String(appointment.service_name || "תור");
    const when = formatAppointmentWhen(appointment);
    return [service, when].filter(Boolean).join("\n");
  }

  function isCancellable(appointment) {
    return (
      appointment &&
      appointment.status === "booked" &&
      appointment.cancellable === true
    );
  }

  function mapApiError(error) {
    const code =
      (error && error.code) ||
      (error && error.data && error.data.code) ||
      "";
    if (code === "cancellation_too_late") {
      return COPY.tooLate;
    }
    if (code === "not_found") {
      return COPY.notFound;
    }
    if (code === "rate_limited" || (error && error.status === 429)) {
      return COPY.rateLimited;
    }
    if (error && error.status === 422) {
      return COPY.validation;
    }
    return (error && error.userMessage) || COPY.notFound;
  }

  function resetAsk() {
    if (startCancelBtn) {
      startCancelBtn.hidden = false;
    }
    if (askBox) {
      askBox.hidden = true;
    }
  }

  function renderConfirm(appointment) {
    selected = appointment;
    showError("");
    resetAsk();
    if (summaryEl) {
      summaryEl.textContent = appointmentSummaryText(appointment);
    }
    const cancelled = appointment.status === "cancelled";
    const canCancel = isCancellable(appointment);
    if (statusMessageEl) {
      if (cancelled) {
        statusMessageEl.hidden = false;
        statusMessageEl.dataset.kind = "cancelled";
        statusMessageEl.textContent = COPY.alreadyCancelled;
      } else if (!canCancel) {
        statusMessageEl.hidden = false;
        statusMessageEl.dataset.kind = "too-late";
        statusMessageEl.textContent = COPY.tooLate;
      } else {
        statusMessageEl.hidden = true;
        statusMessageEl.dataset.kind = "";
        statusMessageEl.textContent = "";
      }
    }
    if (startCancelBtn) {
      startCancelBtn.hidden = !canCancel;
      startCancelBtn.disabled = !canCancel;
    }
    if (confirmBackBtn) {
      const fromList = proofPath === "phone" && matches.length > 1;
      // Token landing already has the page-level חזרה to home.
      confirmBackBtn.hidden = proofPath === "token";
      confirmBackBtn.textContent = fromList ? "חזרה לרשימה" : "חזרה";
    }
    showStep("confirm");
  }

  function renderList(rows) {
    matches = rows;
    if (!appointmentsEl) {
      return;
    }
    appointmentsEl.replaceChildren();
    for (const appointment of rows) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "choice-card";
      const canCancel = isCancellable(appointment);
      button.innerHTML = `
        <strong>${escapeHtml(appointment.service_name || "תור")}</strong>
        <span class="cancel-choice-meta">${escapeHtml(formatAppointmentWhen(appointment))}</span>
        <span class="cancel-choice-state" data-cancellable="${canCancel ? "true" : "false"}">
          ${canCancel ? "ניתן לביטול" : "לא ניתן לביטול אונליין"}
        </span>
      `;
      button.addEventListener("click", () => {
        renderConfirm(appointment);
      });
      appointmentsEl.appendChild(button);
    }
    showStep("list");
  }

  function clearTokenFromUrl() {
    const url = new URL(window.location.href);
    url.searchParams.delete("token");
    window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  }

  function switchToPhoneLookup() {
    proofPath = "phone";
    cancelToken = "";
    selected = null;
    matches = [];
    clearTokenFromUrl();
    showError("");
    showStep("lookup");
    phoneInput?.focus();
  }

  async function lookupByToken(token) {
    proofPath = "token";
    cancelToken = token;
    showError("");
    hideAllSteps();
    try {
      const { data } = await apiRequest(
        `/appointments/lookup?token=${encodeURIComponent(token)}`,
      );
      if (!data || typeof data !== "object") {
        showStep("token-miss");
        return;
      }
      matches = [data];
      renderConfirm(data);
    } catch (error) {
      showError("");
      if (tokenMissSection) {
        const copy = document.getElementById("cancel-token-miss-copy");
        if (copy) {
          copy.textContent = mapApiError(error);
        }
      }
      showStep("token-miss");
    }
  }

  async function submitLookup(event) {
    event.preventDefault();
    if (lookupSubmit?.disabled) {
      return;
    }
    showError("");
    const phone = (phoneInput?.value || "").trim();
    const lastName = (lastNameInput?.value || "").trim();
    setFieldError(phoneInput, "cancel-phone-error", "");
    setFieldError(lastNameInput, "cancel-last-name-error", "");

    let invalid = false;
    if (!isValidIsraeliMobile(phone)) {
      setFieldError(phoneInput, "cancel-phone-error", COPY.phoneInvalid);
      invalid = true;
    }
    if (!lastName) {
      setFieldError(lastNameInput, "cancel-last-name-error", COPY.lastNameRequired);
      invalid = true;
    }
    if (invalid) {
      showError(COPY.validation);
      (!isValidIsraeliMobile(phone) ? phoneInput : lastNameInput)?.focus();
      return;
    }

    proofPath = "phone";
    cancelToken = "";
    clientPhone = phone;
    clientLastName = lastName;
    setControlBusy(lookupSubmit, true);

    try {
      const { data } = await apiRequest("/appointments/lookup", {
        method: "POST",
        body: JSON.stringify({
          client_phone: phone,
          client_last_name: lastName,
        }),
      });
      const rows =
        data && typeof data === "object" && Array.isArray(data.appointments)
          ? data.appointments
          : [];
      if (rows.length === 0) {
        showError(COPY.notFound);
        return;
      }
      matches = rows;
      if (rows.length === 1) {
        renderConfirm(rows[0]);
        return;
      }
      renderList(rows);
    } catch (error) {
      showError(mapApiError(error));
    } finally {
      setControlBusy(lookupSubmit, false);
    }
  }

  async function performCancel() {
    if (!selected || !isCancellable(selected) || confirmYesBtn?.disabled) {
      return;
    }
    showError("");
    const id = encodeURIComponent(String(selected.id));
    /** @type {RequestInit} */
    const options = { method: "DELETE" };
    if (proofPath === "token") {
      options.headers = { "X-Cancel-Token": cancelToken };
    } else {
      options.body = JSON.stringify({
        client_phone: clientPhone,
        client_last_name: clientLastName,
      });
    }

    setControlBusy(confirmYesBtn, true);
    setControlBusy(confirmNoBtn, true);
    try {
      await apiRequest(`/appointments/${id}`, options);
      showStep("success");
    } catch (error) {
      const code =
        (error && error.code) ||
        (error && error.data && error.data.code) ||
        "";
      if (code === "cancellation_too_late") {
        selected = { ...selected, cancellable: false };
        renderConfirm(selected);
        showError(COPY.tooLate);
        return;
      }
      resetAsk();
      showError(mapApiError(error));
    } finally {
      setControlBusy(confirmYesBtn, false);
      setControlBusy(confirmNoBtn, false);
    }
  }

  lookupForm?.addEventListener("submit", submitLookup);
  usePhoneBtn?.addEventListener("click", () => {
    switchToPhoneLookup();
  });
  listBackBtn?.addEventListener("click", () => {
    showError("");
    showStep("lookup");
  });
  confirmBackBtn?.addEventListener("click", () => {
    showError("");
    resetAsk();
    if (proofPath === "phone" && matches.length > 1) {
      renderList(matches);
      return;
    }
    if (proofPath === "phone") {
      showStep("lookup");
      return;
    }
    window.location.href = "./index.html";
  });
  startCancelBtn?.addEventListener("click", () => {
    if (!selected || !isCancellable(selected)) {
      return;
    }
    if (startCancelBtn) {
      startCancelBtn.hidden = true;
    }
    if (askBox) {
      askBox.hidden = false;
    }
  });
  confirmNoBtn?.addEventListener("click", () => {
    resetAsk();
  });
  confirmYesBtn?.addEventListener("click", () => {
    performCancel();
  });

  const token = new URLSearchParams(window.location.search).get("token");
  if (token && token.trim()) {
    lookupByToken(token.trim());
  } else {
    showStep("lookup");
  }
})();
