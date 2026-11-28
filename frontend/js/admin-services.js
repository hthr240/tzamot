/**
 * Admin services panel: list, add, edit, disable via the services API.
 * Depends on config.js and api.js.
 */

(function initAdminServices() {
  const listEl = document.getElementById("services-list");
  const emptyEl = document.getElementById("services-empty");
  const errorEl = document.getElementById("services-error");
  const form = document.getElementById("service-form");
  const formTitle = document.getElementById("service-form-title");
  const idInput = document.getElementById("service-id");
  const nameInput = document.getElementById("service-name");
  const durationInput = document.getElementById("service-duration");
  const priceInput = document.getElementById("service-price");
  const submitBtn = document.getElementById("service-submit");
  const cancelBtn = document.getElementById("service-cancel");

  if (!listEl || !form) {
    return;
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function formatPrice(price) {
    const num = Number(price);
    if (Number.isNaN(num)) {
      return String(price);
    }
    return `₪${num.toFixed(2)}`;
  }

  function showError(message) {
    if (!errorEl) {
      return;
    }
    errorEl.hidden = !message;
    errorEl.textContent = message || "";
  }

  function resetForm() {
    idInput.value = "";
    nameInput.value = "";
    durationInput.value = "";
    priceInput.value = "";
    formTitle.textContent = "שירות חדש";
    submitBtn.textContent = "הוספה";
    cancelBtn.hidden = true;
  }

  function fillForm(service) {
    idInput.value = String(service.id);
    nameInput.value = service.name;
    durationInput.value = String(service.duration_minutes);
    priceInput.value = String(service.price);
    formTitle.textContent = "עריכת שירות";
    submitBtn.textContent = "שמירה";
    cancelBtn.hidden = false;
    nameInput.focus();
  }

  function renderServices(services) {
    listEl.replaceChildren();
    const rows = Array.isArray(services) ? services : [];
    if (emptyEl) {
      emptyEl.hidden = rows.length > 0;
    }

    for (const service of rows) {
      const item = document.createElement("article");
      item.className = "service-card";
      item.dataset.serviceId = String(service.id);
      item.dataset.name = service.name;
      item.dataset.duration = String(service.duration_minutes);
      item.dataset.price = String(service.price);
      item.innerHTML = `
        <div class="service-card-body">
          <strong>${escapeHtml(service.name)}</strong>
          <p class="meta">${escapeHtml(String(service.duration_minutes))} דק׳ · ${escapeHtml(formatPrice(service.price))}</p>
        </div>
        <div class="service-card-actions">
          <button type="button" data-action="edit">עריכה</button>
          <button type="button" data-action="disable" class="danger">השבתה</button>
        </div>
      `;
      listEl.appendChild(item);
    }
  }

  async function loadServices() {
    showError("");
    if (!getAdminToken()) {
      renderServices([]);
      showError("הזיני קוד ניהול ב״הגדרות״ כדי לטעון שירותים.");
      return;
    }
    try {
      // Public active list — disabled services disappear after refresh (AC).
      const { data } = await apiRequest("/services");
      renderServices(data);
    } catch (error) {
      renderServices([]);
      showError((error && error.userMessage) || "טעינת השירותים נכשלה.");
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    showError("");

    const payload = {
      name: nameInput.value.trim(),
      duration_minutes: Number(durationInput.value),
      price: priceInput.value.trim(),
    };

    if (!payload.name || !payload.duration_minutes || payload.duration_minutes <= 0) {
      showError("יש למלא שם ומשך זמן חיובי.");
      return;
    }

    const editingId = idInput.value.trim();
    const request = editingId
      ? apiRequest(`/admin/services/${editingId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        })
      : apiRequest("/admin/services", {
          method: "POST",
          body: JSON.stringify(payload),
        });

    request
      .then(() => {
        resetForm();
        return loadServices();
      })
      .catch((error) => {
        showError((error && error.userMessage) || "שמירת השירות נכשלה.");
      });
  });

  cancelBtn.addEventListener("click", () => {
    resetForm();
    showError("");
  });

  listEl.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) {
      return;
    }
    const card = button.closest(".service-card");
    if (!card) {
      return;
    }
    const serviceId = card.dataset.serviceId;
    const action = button.getAttribute("data-action");

    if (action === "edit") {
      fillForm({
        id: Number(serviceId),
        name: card.dataset.name || "",
        duration_minutes: Number(card.dataset.duration || 0),
        price: card.dataset.price || "0",
      });
      return;
    }

    if (action === "disable") {
      if (!window.confirm("להשבית את השירות? הוא יוסתר מלקוחות.")) {
        return;
      }
      showError("");
      apiRequest(`/admin/services/${serviceId}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: false }),
      })
        .then(() => loadServices())
        .catch((error) => {
          showError((error && error.userMessage) || "ההשבתה נכשלה.");
        });
    }
  });

  window.addEventListener("admin:panel-shown", (event) => {
    if (event.detail === "services") {
      loadServices();
    }
  });

  window.addEventListener("admin:auth-ok", () => {
    if ((location.hash || "#services").slice(1) === "services") {
      loadServices();
    }
  });

  // Initial load when shell opens on services.
  if ((location.hash || "#services").slice(1) === "services") {
    loadServices();
  }

  window.loadAdminServices = loadServices;
})();
