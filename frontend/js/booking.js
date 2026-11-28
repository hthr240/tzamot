/**
 * Client booking flow: home → services → date → slots → details → confirmation.
 * Depends on config.js and api.js.
 */

(function initBooking() {
  const errorEl = document.getElementById("booking-error");
  const bookingHeader = document.getElementById("booking-header");
  const startBtn = document.getElementById("booking-start");
  const steps = {
    home: document.getElementById("step-home"),
    services: document.getElementById("step-services"),
    date: document.getElementById("step-date"),
    slots: document.getElementById("step-slots"),
    details: document.getElementById("step-details"),
    confirm: document.getElementById("step-confirm"),
  };
  const servicesList = document.getElementById("services-list");
  const servicesEmpty = document.getElementById("services-empty");
  const serviceSummary = document.getElementById("selected-service-summary");
  const dateInput = document.getElementById("booking-date");
  const loadSlotsBtn = document.getElementById("load-slots");
  const slotsList = document.getElementById("slots-list");
  const slotsEmpty = document.getElementById("slots-empty");
  const slotsSummary = document.getElementById("slots-summary");
  const detailsSummary = document.getElementById("details-summary");
  const bookingForm = document.getElementById("booking-form");
  const confirmBody = document.getElementById("confirm-body");
  const bookAnotherBtn = document.getElementById("book-another");

  /** @type {{ id: number, name: string, duration_minutes: number, price: string } | null} */
  let selectedService = null;
  /** @type {string} YYYY-MM-DD */
  let selectedDate = "";
  /** @type {string} HH:MM */
  let selectedSlot = "";

  function showError(message) {
    if (!errorEl) {
      return;
    }
    errorEl.hidden = !message;
    errorEl.textContent = message || "";
  }

  function showStep(name) {
    for (const [key, el] of Object.entries(steps)) {
      if (!el) {
        continue;
      }
      el.hidden = key !== name;
    }
    if (bookingHeader) {
      bookingHeader.hidden = name === "home";
    }
  }

  function showHome() {
    showError("");
    selectedService = null;
    selectedDate = "";
    selectedSlot = "";
    showStep("home");
  }

  /**
   * Navigate back without wiping name/phone. Only clears step-specific selection.
   * @param {"home" | "services" | "date" | "slots"} target
   */
  function goBack(target) {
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
      showStep("services");
      return;
    }
    if (target === "date") {
      selectedSlot = "";
      openDateStep();
      return;
    }
    if (target === "slots") {
      showStep("slots");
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

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function todayIsoLocal() {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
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
      timeZone: "Asia/Jerusalem",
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

  function serviceLabel(service) {
    return `${service.name} · ${formatDuration(service.duration_minutes)} · ${formatPrice(service.price)}`;
  }

  async function loadServices() {
    showError("");
    showStep("services");
    selectedService = null;
    selectedDate = "";
    selectedSlot = "";
    servicesList.replaceChildren();
    servicesEmpty.hidden = true;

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
          <span class="meta">${escapeHtml(formatDuration(service.duration_minutes))} · ${escapeHtml(formatPrice(service.price))}</span>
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
    }
  }

  function openDateStep() {
    showError("");
    if (!selectedService) {
      return;
    }
    serviceSummary.textContent = serviceLabel(selectedService);
    dateInput.min = todayIsoLocal();
    if (!dateInput.value || dateInput.value < dateInput.min) {
      dateInput.value = dateInput.min;
    }
    loadSlotsBtn.disabled = !dateInput.value;
    showStep("date");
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
    if (!selectedService || !dateInput.value) {
      return;
    }
    selectedDate = dateInput.value;
    selectedSlot = "";
    slotsList.replaceChildren();
    slotsEmpty.hidden = true;
    slotsSummary.textContent = `${serviceLabel(selectedService)} · ${selectedDate}`;
    showStep("slots");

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
      showStep("date");
    }
  }

  function openDetailsStep() {
    showError("");
    if (!selectedService || !selectedDate || !selectedSlot) {
      return;
    }
    detailsSummary.textContent = `${serviceLabel(selectedService)} · ${selectedDate} · ${selectedSlot}`;
    showStep("details");
  }

  function isValidIsraeliMobile(phone) {
    return /^05\d{8}$/.test(phone);
  }

  async function submitBooking(event) {
    event.preventDefault();
    showError("");
    if (!selectedService || !selectedDate || !selectedSlot) {
      return;
    }

    const clientName = document.getElementById("client-name").value.trim();
    const clientPhone = document.getElementById("client-phone").value.trim();
    if (!isValidIsraeliMobile(clientPhone)) {
      showError("מספר הטלפון חייב להתחיל ב־05 ולהכיל 10 ספרות בדיוק.");
      return;
    }
    const startsAt = toJerusalemIso(selectedDate, selectedSlot);

    try {
      const { data } = await apiRequest("/appointments", {
        method: "POST",
        body: JSON.stringify({
          service_id: selectedService.id,
          starts_at: startsAt,
          client_name: clientName,
          client_phone: clientPhone,
        }),
      });
      confirmBody.textContent = [
        "פרטי התור:",
        serviceLabel(selectedService),
        `${selectedDate} בשעה ${selectedSlot}`,
        `${clientName} · ${clientPhone}`,
        data && data.id ? `מספר אישור: ${data.id}` : "",
      ]
        .filter(Boolean)
        .join("\n");
      bookingForm.reset();
      showStep("confirm");
    } catch (error) {
      const message =
        (error && error.userMessage) || "קביעת התור נכשלה.";
      showError(message);
      if (error && error.status === 409) {
        // Refresh slots so the taken time disappears; keep name/phone filled.
        selectedSlot = "";
        await loadSlots({ preserveError: true });
      }
    }
  }

  dateInput?.addEventListener("input", () => {
    loadSlotsBtn.disabled = !dateInput.value;
  });
  loadSlotsBtn?.addEventListener("click", () => {
    loadSlots();
  });
  bookingForm?.addEventListener("submit", submitBooking);
  bookAnotherBtn?.addEventListener("click", () => {
    showHome();
  });
  startBtn?.addEventListener("click", () => {
    loadServices();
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

  showHome();
})();
