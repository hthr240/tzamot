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
  502: "השרת לא זמין כרגע. נסי שוב בעוד רגע.",
  503: "השירות אינו זמין כרגע. נסי שוב בעוד רגע.",
  504: "השרת לא הגיב בזמן. נסי שוב בעוד רגע.",
};

const HEBREW_NETWORK_ERROR =
  "לא ניתן להתחבר לשרת. בדקי את החיבור ונסי שוב.";
const HEBREW_GENERIC_CLIENT_ERROR = "הבקשה נכשלה. נסי שוב.";
const HEBREW_GENERIC_SERVER_ERROR = "אירעה שגיאה בשרת. נסי שוב בעוד רגע.";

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
  void data;
  if (!status) {
    return HEBREW_NETWORK_ERROR;
  }
  if (HEBREW_HTTP_ERRORS[status]) {
    return HEBREW_HTTP_ERRORS[status];
  }
  if (status >= 500) {
    return HEBREW_GENERIC_SERVER_ERROR;
  }
  if (status >= 400) {
    return HEBREW_GENERIC_CLIENT_ERROR;
  }
  return HEBREW_GENERIC_SERVER_ERROR;
}

/**
 * Build an Error that always carries a Hebrew ``userMessage``.
 * @param {string} message
 * @param {{ status?: number, data?: unknown, code?: string, cause?: unknown }} [fields]
 * @returns {Error}
 */
function apiError(message, fields = {}) {
  const error = new Error(message);
  error.status = fields.status ?? 0;
  error.data = fields.data ?? null;
  error.code = fields.code || "";
  error.userMessage = hebrewErrorMessage(error.status, error.data);
  if (fields.cause !== undefined) {
    error.cause = fields.cause;
  }
  return error;
}

/**
 * Read the response body without throwing a raw ``SyntaxError``.
 * Invalid JSON, HTML proxy pages, and empty unexpected bodies are flagged
 * so callers always receive a friendly Hebrew ``userMessage``.
 *
 * @param {Response} response
 * @returns {Promise<{ data: unknown, invalidJson: boolean }>}
 */
async function readApiBody(response) {
  if (response.status === 204 || response.status === 205) {
    return { data: null, invalidJson: false };
  }

  let text = "";
  try {
    text = await response.text();
  } catch {
    return { data: null, invalidJson: true };
  }

  if (!text) {
    return { data: null, invalidJson: false };
  }

  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  const trimmed = text.trim();
  const jsonType =
    contentType.includes("application/json") || contentType.includes("+json");
  const looksLikeJson =
    trimmed.startsWith("{") ||
    trimmed.startsWith("[") ||
    trimmed === "null" ||
    trimmed === "true" ||
    trimmed === "false";

  if (jsonType || looksLikeJson) {
    try {
      return { data: JSON.parse(text), invalidJson: false };
    } catch {
      return { data: null, invalidJson: true };
    }
  }

  return { data: null, invalidJson: true };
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
      throw apiError("Network error", { status: 0, cause: networkError });
    }

    const { data, invalidJson } = await readApiBody(response);

    if (invalidJson) {
      throw apiError(`Invalid JSON for ${path}`, {
        status: response.ok ? 500 : response.status || 500,
        data: null,
      });
    }

    if (!response.ok) {
      const error = apiError(`API ${response.status} for ${path}`, {
        status: response.status,
        data,
        code: apiErrorCode(data),
      });
      throw error;
    }

    return { ok: true, status: response.status, data };
  } catch (error) {
    if (error && typeof error.userMessage === "string" && error.userMessage) {
      throw error;
    }
    throw apiError("API request failed", {
      status: (error && error.status) || 0,
      cause: error,
    });
  } finally {
    onLoading?.(false);
  }
}
