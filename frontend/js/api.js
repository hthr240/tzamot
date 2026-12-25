/**
 * Shared fetch wrapper: base URL, JSON, loading hook, Hebrew errors, admin auth.
 *
 * Depends on ``API_BASE`` from ``config.js``.
 */

const ADMIN_TOKEN_STORAGE_KEY = "tzamot_admin_token";

/** In-flight default-hook requests. The bar stays up until this hits 0. */
let pendingCount = 0;

const HEBREW_HTTP_ERRORS = {
  401: "אין הרשאה. בדקי את קוד הניהול ונסי שוב.",
  403: "אין לך הרשאה לבצע את הפעולה הזו.",
  404: "הפריט לא נמצא.",
  409: "השעה הזו נתפסה הרגע, אנא בחרי שעה אחרת.",
  422: "הנתונים שהוזנו לא תקינים. בדקי וניסי שוב.",
  429: "יותר מדי ניסיונות. נסי שוב בעוד כמה דקות.",
  500: "אירעה שגיאה בשרת. נסי שוב בעוד רגע.",
};

/**
 * Read a stable API ``code`` from a JSON error payload when present.
 * @param {unknown} data
 * @returns {string}
 */
function apiErrorCode(data) {
  if (typeof data === "object" && data && typeof data.code === "string") {
    return data.code;
  }
  return "";
}

/**
 * @returns {string}
 */
function getAdminToken() {
  try {
    return sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

/**
 * @param {string} token
 */
function setAdminToken(token) {
  const value = (token || "").trim();
  try {
    if (value) {
      sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, value);
    } else {
      sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Private mode / blocked storage — callers still send via explicit header.
  }
}

/**
 * @param {number | undefined} status
 * @param {unknown} data
 * @returns {string}
 */
function hebrewErrorMessage(status, data) {
  if (status && HEBREW_HTTP_ERRORS[status]) {
    return HEBREW_HTTP_ERRORS[status];
  }
  if (typeof data === "object" && data && typeof data.detail === "string") {
    return data.detail;
  }
  if (status) {
    return `שגיאת שרת (${status}).`;
  }
  return "לא ניתן להתחבר לשרת. בדקי את החיבור ונסי שוב.";
}

/**
 * Show or hide the shared loading bar from the current pending count.
 */
function syncDefaultLoading() {
  const loading = pendingCount > 0;
  document.body.classList.toggle("api-loading", loading);
  const el = document.getElementById("api-loading");
  if (!el) {
    return;
  }
  el.hidden = !loading;
  el.setAttribute("aria-busy", loading ? "true" : "false");
}

/**
 * Default loading hook: counts overlapping requests so the bar stays
 * visible until the last in-flight call finishes, including errors.
 * @param {boolean} loading
 */
function defaultOnLoading(loading) {
  if (loading) {
    pendingCount += 1;
  } else {
    pendingCount = Math.max(0, pendingCount - 1);
  }
  syncDefaultLoading();
}

/**
 * Disable a control while its request is in flight and restore it after.
 * @param {HTMLButtonElement | HTMLInputElement | null | undefined} el
 * @param {boolean} busy
 */
function setControlBusy(el, busy) {
  if (!el) {
    return;
  }
  el.disabled = Boolean(busy);
  if (busy) {
    el.setAttribute("aria-busy", "true");
  } else {
    el.removeAttribute("aria-busy");
  }
}

/**
 * @param {string} path
 * @returns {boolean}
 */
function isAdminPath(path) {
  return path === "/admin" || path.startsWith("/admin/");
}

/**
 * Call the API and parse JSON.
 *
 * @param {string} path Absolute API path, for example "/health".
 * @param {RequestInit} [options] Standard fetch options. Custom headers
 *   (for example ``X-Cancel-Token``) and a JSON ``body`` on ``DELETE`` are
 *   forwarded as-is so cancel callers can send either proof.
 * @param {{
 *   onLoading?: (loading: boolean) => void,
 *   admin?: boolean,
 * }} [hooks]
 * @returns {Promise<{ ok: boolean, status: number, data: unknown }>}
 */
async function apiRequest(path, options = {}, hooks = {}) {
  const onLoading =
    hooks.onLoading === undefined ? defaultOnLoading : hooks.onLoading;
  const needsAdmin = hooks.admin === true || isAdminPath(path);

  onLoading?.(true);

  try {
    const headers = {
      Accept: "application/json",
      ...(options.headers || {}),
    };

    if (
      options.body &&
      typeof options.body === "string" &&
      !headers["Content-Type"] &&
      !headers["content-type"]
    ) {
      headers["Content-Type"] = "application/json";
    }

    if (needsAdmin) {
      const hasAuth = Object.keys(headers).some(
        (key) => key.toLowerCase() === "authorization",
      );
      if (!hasAuth) {
        const token = getAdminToken();
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
      }
    }

    let response;
    try {
      response = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
      });
    } catch (networkError) {
      const error = new Error("Network error");
      error.status = 0;
      error.data = null;
      error.code = "";
      error.userMessage = hebrewErrorMessage(0, null);
      error.cause = networkError;
      throw error;
    }

    const contentType = response.headers.get("content-type") || "";
    let data = null;

    if (response.status === 204 || response.status === 205) {
      data = null;
    } else if (contentType.includes("application/json")) {
      const text = await response.text();
      data = text ? JSON.parse(text) : null;
    } else {
      const text = await response.text();
      data = text || null;
    }

    if (!response.ok) {
      const error = new Error(`API ${response.status} for ${path}`);
      error.status = response.status;
      error.data = data;
      error.code = apiErrorCode(data);
      error.userMessage = hebrewErrorMessage(response.status, data);
      throw error;
    }

    return { ok: true, status: response.status, data };
  } finally {
    onLoading?.(false);
  }
}
