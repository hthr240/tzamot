/**
 * Admin services panel: list, expandable add/edit, search filter.
 * Depends on config.js and api.js.
 */

(function initAdminServices() {
  const listEl = document.getElementById("services-list");
  const emptyEl = document.getElementById("services-empty");
  const noMatchEl = document.getElementById("services-no-match");
  const errorEl = document.getElementById("services-error");
  const form = document.getElementById("service-form");
  const formTitle = document.getElementById("service-form-title");
  const idInput = document.getElementById("service-id");
  const nameInput = document.getElementById("service-name");
  const durationInput = document.getElementById("service-duration");
  const priceInput = document.getElementById("service-price");
  const submitBtn = document.getElementById("service-submit");
  const cancelBtn = document.getElementById("service-cancel");
  const addToggle = document.getElementById("services-add-toggle");
  const searchInput = document.getElementById("services-search");
  const clearSearchBtn = document.getElementById("services-clear-search");

  if (!listEl || !form) {
    return;
  }

  /** @type {Array<{ id: number, name: string, duration_minutes: number, price: string }>} */
  let allServices = [];
  let mutationBusy = false;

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

  function setFormOpen(open) {
    form.hidden = !open;
    if (addToggle) {
      addToggle.setAttribute("aria-expanded", open ? "true" : "false");
      addToggle.classList.toggle("is-open", open);
    }
  }

  function resetForm() {
    idInput.value = "";
    nameInput.value = "";
    durationInput.value = "";
    priceInput.value = "";
    formTitle.textContent = "שירות חדש";
    submitBtn.textContent = "הוספה";
  }

  function closeForm() {
    resetForm();
    setFormOpen(false);
  }

  function openCreateForm() {
    resetForm();
    setFormOpen(true);
    nameInput.focus();
  }

  function fillForm(service) {
    idInput.value = String(service.id);
    nameInput.value = service.name;
    durationInput.value = String(service.duration_minutes);
    priceInput.value = String(service.price);
    formTitle.textContent = "עריכת שירות";
    submitBtn.textContent = "שמירה";
    setFormOpen(true);
    nameInput.focus();
  }

  function filteredServices() {
    const query = (searchInput?.value || "").trim().toLowerCase();
    if (!query) {
      return allServices;
    }
    return allServices.filter((service) =>
      String(service.name).toLowerCase().includes(query),
    );
  }

  function renderServices() {
    listEl.replaceChildren();
    const rows = filteredServices();
    const hasAny = allServices.length > 0;
    const hasMatches = rows.length > 0;

    if (emptyEl) {
      emptyEl.hidden = hasAny;
    }
    if (noMatchEl) {
      noMatchEl.hidden = !hasAny || hasMatches;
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
          <p class="meta">${escapeHtml(String(service.duration_minutes))} דק׳ · <span class="ltr-isolate" dir="ltr">${escapeHtml(formatPrice(service.price))}</span></p>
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
      allServices = [];
      renderServices();
      if (emptyEl) {
        emptyEl.hidden = true;
      }
      if (noMatchEl) {
        noMatchEl.hidden = true;
      }
      showError("לחצי על קוד ניהול בראש המסך כדי להתחבר.");
      return;
    }
    try {
      // Public active list — disabled services disappear after refresh (AC).
      const { data } = await apiRequest("/services");
      allServices = Array.isArray(data) ? data : [];
      renderServices();
    } catch (error) {
      allServices = [];
      renderServices();
      if (emptyEl) {
        emptyEl.hidden = true;
      }
      if (noMatchEl) {
        noMatchEl.hidden = true;
      }
      showError((error && error.userMessage) || "טעינת השירותים נכשלה.");
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (mutationBusy) {
      return;
    }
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
    mutationBusy = true;
    setControlBusy(submitBtn, true);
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
        closeForm();
        return loadServices();
      })
      .catch((error) => {
        showError((error && error.userMessage) || "שמירת השירות נכשלה.");
      })
      .finally(() => {
        mutationBusy = false;
        setControlBusy(submitBtn, false);
      });
  });

  cancelBtn?.addEventListener("click", () => {
    closeForm();
    showError("");
  });

  window.addEventListener("admin:escape", () => {
    if ((location.hash || "#services").slice(1) !== "services") {
      return;
    }
    if (form.hidden) {
      return;
    }
    closeForm();
    showError("");
  });

  addToggle?.addEventListener("click", () => {
    if (!form.hidden && !idInput.value) {
      closeForm();
      return;
    }
    openCreateForm();
  });

  searchInput?.addEventListener("input", () => {
    renderServices();
  });

  clearSearchBtn?.addEventListener("click", () => {
    if (searchInput) {
      searchInput.value = "";
    }
    renderServices();
    searchInput?.focus();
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
      if (mutationBusy || button.disabled) {
        return;
      }
      if (!window.confirm("להשבית את השירות? הוא יוסתר מלקוחות.")) {
        return;
      }
      showError("");
      mutationBusy = true;
      setControlBusy(button, true);
      apiRequest(`/admin/services/${serviceId}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: false }),
      })
        .then(() => {
          closeForm();
          return loadServices();
        })
        .catch((error) => {
          showError((error && error.userMessage) || "ההשבתה נכשלה.");
        })
        .finally(() => {
          mutationBusy = false;
          setControlBusy(button, false);
        });
    }
  });

  window.addEventListener("admin:panel-shown", (event) => {
    if (event.detail === "services") {
      loadServices();
    }
  });

  window.addEventListener("admin:auth-ok", () => {
    if (location.hash.slice(1) === "services") {
      loadServices();
    }
  });

  // Initial load only when the hash already points at services.
  if (location.hash.slice(1) === "services") {
    loadServices();
  }

  window.loadAdminServices = loadServices;
})();
