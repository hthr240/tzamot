# Frontend (PWA)

The frontend is a **static, mobile-first Progressive Web App** written in plain HTML, CSS, and Vanilla JavaScript. No framework, no build step.

## Why static + vanilla?

- **Zero build pipeline** — push to `main`, Cloudflare Pages serves it seconds later.
- **Zero backend load** — HTML/CSS/JS come from Cloudflare's edge, not the VPS.
- **Resilient** — the UI stays online even while the API restarts.
- **Small surface** — ~4 screens; both developers can read the whole thing in an afternoon.

## Pages

| Page | Audience | Purpose |
|---|---|---|
| `index.html` | Client | Booking flow: **home + התחלה** (#150) → services → date → slots → first name / last name / phone → confirmation (`js/booking.js`). Each pipeline step has **חזרה** to the previous step (#120 / Sprint 3 #109). Sticky **progress bar** (#151): step labels jump to reached steps; locked (not clickable) after confirmation. |
| `cancel.html` | Client | Look up and cancel (`js/cancel.js`, `#137`). Token from `?token=` on load; otherwise phone + last name fallback. Confirmation on `index.html` shows the copyable cancel link. Home has a quiet **ביטול תור** link ([ADR-014](../decisions.md#adr-014-hybrid-client-cancellation-lookup)). |
| `admin.html` | Admin | **Hidden / unlisted** (`noindex`, no link from `index.html`). Mobile shell with services / availability / **יומן**. Auth is via the header **קוד ניהול** chip (#149): until a valid token pings `/admin/ping`, main + nav stay blurred. Default hash is `#services`; `#settings` opens the token popover. Nested editors close with **ביטול** / **סגירה** / **חזרה לשבוע**, and the token popover has **סגירה** plus Escape (#120). |

```mermaid
stateDiagram-v2
    [*] --> Home: open app
    Home --> Services: התחלה
    Services --> Home: Back
    Services --> PickDate: select service
    PickDate --> Services: Back
    PickDate --> Slots: select date (fetch /slots)
    Slots --> PickDate: Back
    Slots --> Details: select slot
    Details --> Slots: Back
    Details --> Confirm: submit first + last name + phone (POST)
    Details --> Slots: 409 slot taken
    Confirm --> Home: book another
```

## PWA requirements (Sprint 4)

| Piece | Purpose |
|---|---|
| `manifest.json` | App name, Hebrew `dir: rtl`, `lang: he`, theme colours, home-screen icons, `display: standalone` |
| Service worker | Minimum: register so browsers offer **"Add to Home Screen"**. Cache the app shell for instant loads. **Never cache API responses** — slots must always be live. |
| `<meta name="viewport">` + `theme-color` | Native-feeling chrome on iOS/Android |

### Web app manifest (#132)

The installable client app is described by `frontend/manifest.json`. `index.html`, `cancel.html`, and the unlisted `admin.html` link that same file, plus favicon and iOS home-screen tags. Admin stays `noindex`; installing from any of these pages opens the client start URL.

Relative `start_url`, `scope`, and icon paths keep the manifest valid when Cloudflare Pages serves `frontend/` at the site root (`https://tzamot.co.il/`) and when a local static server hosts the same files at `/` (`http://127.0.0.1:5500/`) or under a subpath.

| Field | Value |
|---|---|
| `name` / `short_name` | `צמות` |
| `lang` / `dir` | `he` / `rtl` |
| `display` | `standalone` |
| `start_url` | `./index.html` |
| `scope` | `./` |
| `theme_color` | `#a24b8a` — CSS `--accent` |
| `background_color` | `#fbf5f8` — CSS `--bg` |

`<meta name="theme-color">` on the client and admin HTML pages uses the same `#a24b8a` token. iOS tags: `apple-touch-icon` (`icons/apple-touch-icon.png`, 180×180), `apple-mobile-web-app-capable`, `apple-mobile-web-app-title` (`צמות`), and `apple-mobile-web-app-status-bar-style` (`default`, matching the light splash background).

Icons in `frontend/icons/` are **clean branded placeholders** (purple/pink wash + Hebrew `צ`) ready to swap for final business artwork:

| File | Size | Role |
|---|---|---|
| `icons/icon-192.png` | 192×192 | Manifest `any` |
| `icons/icon-512.png` | 512×512 | Manifest `any` |
| `icons/icon-512-maskable.png` | 512×512 | Manifest `maskable` (mark inside the inner 80% safe zone) |
| `icons/apple-touch-icon.png` | 180×180 | iOS home screen |
| `icons/favicon-32.png` and `favicon.ico` | 32×32 | Browser tab; stops `/favicon.ico` 404s |

To replace placeholders: overwrite those files at the same paths and pixel sizes, keep the maskable mark inside the centre safe zone, and leave `manifest.json` unchanged unless a filename changes.

### Service worker (#133)

`frontend/sw.js` is the app-shell worker. `index.html`, `cancel.html`, and `admin.html` load `js/sw-register.js` (`defer`), which calls `navigator.serviceWorker.register("./sw.js")` after `window` `load` when `"serviceWorker" in navigator`. Registration is skipped with a quiet `.catch()` on unsupported contexts (`file://`, blocked workers). Relative `./sw.js` keeps the worker valid at the Cloudflare Pages root (`https://tzamot.co.il/`), at a local static server root (`http://127.0.0.1:5500/` or `http://localhost:5500/` — localhost is a secure context), and under a `/frontend/` subpath.

The cache name lives in one constant at the top of `sw.js`:

```js
const CACHE_VERSION = "tzamot-shell-v5";
```

**Precache (install).** The worker opens `CACHE_VERSION` and `cache.addAll`s every current same-origin shell file: `index.html`, `admin.html`, `cancel.html`, `manifest.json`, `favicon.ico`, the CSS files (`base.css`, `booking.css`, `cancel.css`, `admin.css`), every `js/*.js` file including `cancel.js` and `sw-register.js`, and every icon. `addAll` is atomic — a missing path fails install. `sw.js` itself is not precached; the browser updates the worker script on its own. After a successful precache the worker calls `self.skipWaiting()`.

**Activate.** Any CacheStorage key that is not the current `CACHE_VERSION` is deleted, then `self.clients.claim()` so open pages are controlled without a second reload.

**Fetch strategy.**

| Request | Behaviour |
|---|---|
| Non-GET (`POST`, `PATCH`, `DELETE`, …) | Pass through to the network. No `respondWith`. |
| Different origin (`https://api.tzamot.co.il`, `http://localhost:8000`, `http://127.0.0.1:8000`, CDNs) | Pass through. Cross-origin API calls never enter CacheStorage. |
| Request with an `Authorization` header | Pass through, even if the URL looks static. |
| Same-origin path `/api` or `/api/…` | Pass through (covers a future reverse-proxy mount). |
| Same-origin path `/appointments` or `/appointments/…` | Pass through. Lookup and client cancel stay live even if the API is ever mounted on this origin. |
| Same-origin GET for a precached HTML file, or a navigation to `/` / scope root | **Network-first**, cache fallback. Fresh deploys show up quickly; offline still renders the last good HTML. |
| Same-origin GET for any other allow-listed shell file (CSS, JS, manifest, favicon, icons) | **Cache-first**. On a miss, fetch the network and store only a successful `basic` response. |
| Anything else (unknown paths, `/admin/ping` if proxied, JSON `Accept` to a non-shell URL) | Pass through. The allow-list is the shell file list, so `/admin.html` stays cached and `/admin/…` API paths are not treated as shell. |

Failed (`4xx` / `5xx`) and opaque cross-origin responses are never written to the cache. Slot lists, bookings, and admin data always hit the live API.

**Why the API is never cached.** Availability changes while a client is booking. A cached `GET /slots` or `GET /services` could show a taken hour or a disabled service. Admin reads send `Authorization` and must stay live. Locally the API is a different origin (`:8000`); in production it is `https://api.tzamot.co.il`. Both are outside the worker's origin, and the bypass rules above still apply if that ever changes.

**Update behaviour.** `skipWaiting` + `clients.claim` activate a new worker as soon as the browser fetches an updated `sw.js`. HTML navigations are network-first, so markup updates on the next online load. CSS, JS, icons, and the manifest stay cache-first until `CACHE_VERSION` changes. After shipping static file changes, bump the version so `activate` drops the previous cache.

**How to bump the cache version**

1. Edit any shell file, or add a new HTML / CSS / JS / icon / manifest file under `frontend/`.
2. If you added a file, append its `./…` path to `SHELL_FILES` in `frontend/sw.js`. Confirm the path exists so `cache.addAll` still succeeds.
3. Change `CACHE_VERSION` to the next name, for example `"tzamot-shell-v3"` → `"tzamot-shell-v4"`.
4. Deploy. On the next visit the new worker installs, precaches the new list, deletes `tzamot-shell-v3` (and any other old key), and claims clients.
5. Hard-refresh once if a tab was already open during the deploy; later visits use the new cache automatically.

`#137` added `cancel.html`, `js/cancel.js`, and `css/cancel.css` to `SHELL_FILES`, listed `cancel.html` in `HTML_FILES`, and bumped `CACHE_VERSION` to `tzamot-shell-v2`. Lookup and `DELETE` API calls stay on the network (cross-origin / non-GET bypass, plus an explicit same-origin `/appointments` bypass). See [ADR-014](../decisions.md#adr-014-hybrid-client-cancellation-lookup).

`#138` re-checked the shared loading bar after the purple/pink theme and bumped `CACHE_VERSION` to `tzamot-shell-v3` so returning PWA clients pick up the loading, contrast, and busy-state fixes.

`#139` filled friendly Hebrew error gaps and calm empty states, then bumped `CACHE_VERSION` to `tzamot-shell-v4` so returning PWA clients pick up the shell changes.

`#140` tightened mobile RTL tap targets, focus rings, LTR isolation for prices/phones/times, and the 320 px admin week label, then bumped `CACHE_VERSION` to `tzamot-shell-v5` so returning PWA clients pick up the shell changes.

### Install and verification (#134)

Install needs a **secure context**. Serve the app over **HTTPS** (production, a preview URL, or a temporary HTTPS tunnel). `http://localhost` is also a secure context for local checks. A plain HTTP address on a LAN IP is not.

**Android Chrome**

1. Open the HTTPS URL in Chrome.
2. Use the browser menu: **Add to Home screen** or **Install app**.
3. Confirm, then open **צמות** from the home-screen icon.

**iOS Safari**

1. Open the HTTPS URL in Safari.
2. Tap **Share**, then **Add to Home Screen**. Safari does not show an in-page install prompt.
3. Confirm the name **צמות**, add it, then open the icon from the home screen.

iOS home-screen icons use `apple-touch-icon` and the `apple-mobile-web-app-*` tags. Safari does not use the manifest icon list for that icon. `index.html`, `cancel.html`, and `admin.html` already link `icons/apple-touch-icon.png` (180×180) and set `apple-mobile-web-app-capable`, `apple-mobile-web-app-title` (`צמות`), and `apple-mobile-web-app-status-bar-style` (`default`). A standalone launch hides Safari's browser chrome. Safari may evict service-worker storage, so a later launch can recache the shell.

**Verification (29 Dec 2026)**

Build: `main` @ `645126b`, service worker cache `tzamot-shell-v4`. Frontend and API were served on one origin over public HTTPS through a temporary tunnel.

| Platform | Device | Result | Date |
|---|---|---|---|
| Android Chrome | Xiaomi POCO F5 Pro (real device) | **PASS** — the project owner installed from Chrome, opened the app from the home-screen icon, and reported that the install worked and the app looked good | 29 Dec 2026 |
| Chrome (headless, Android UA, 390×844) | Same HTTPS URL | **PASS** — `Page.getInstallabilityErrors` returned no errors; manifest parsed (`display: standalone`, `dir: rtl`); service worker activated and controlling with `tzamot-shell-v4`; a real booking completed (`POST /appointments` 201, confirmation shown); no horizontal overflow | 29 Dec 2026 |
| iOS Safari | Real device | **Pending / not verified** | — |

## Talking to the API

- All data access goes through `js/api.js` (`apiRequest`), which wraps `fetch()` to the API base URL.
- The base URL differs per environment (`http://localhost:8000` locally, `https://api.tzamot.co.il` in production). `js/config.js` picks it by hostname.
- While a request is in flight, `apiRequest` increments a shared pending-request count, sets `body.api-loading`, and shows `#api-loading` on `index.html`, `cancel.html`, and `admin.html` unless the caller passes a custom `onLoading` hook. The bar stays visible until the last overlapping request finishes, including after errors. Mutation buttons set `aria-busy` and disable for the duration of their request.
- Failed responses set `error.userMessage` with a **friendly Hebrew** string for 401, 403, 404, 409, 422, 429, and any 5xx (including 500 / 502 / 503 / 504), plus a network-failure fallback. Example: `409` → "השעה הזו נתפסה הרגע, אנא בחרי שעה אחרת". JSON error payloads also expose `error.code` (`slot_taken`, `not_found`, `cancellation_too_late`, `rate_limited`) so `cancel.js` can show the ADR-014 cancel copy. Custom headers such as `X-Cancel-Token` and a JSON body on `DELETE` pass through unchanged.
- `apiRequest` reads the body as text and parses JSON safely. A proxy HTML page (`502` / `504` / `500`) or a corrupt `200` body never throws a raw `SyntaxError`: the caller still gets `error.userMessage` (status-specific Hebrew for `4xx` / `5xx`, or the generic server-error string when a successful response is not valid JSON). English `detail` strings from the API are not shown in the UI.
- Empty lists show a calm Hebrew next step instead of a blank screen: no client services, no remaining days in the week, no slots for the selected day, empty cancel lookup (ADR-014 copy plus a retry hint), admin services (none yet vs no search match with **ניקוי חיפוש**), an ungenerated availability week, and an empty יומן day.
- On booking **409**, `booking.js` keeps that message, re-fetches `GET /slots`, and returns the client to the slot grid so they can pick another time without reloading the page.
- Admin calls under `/admin/*` automatically send `Authorization: Bearer <token>` from `sessionStorage` (`tzamot_admin_token`) via `getAdminToken` / `setAdminToken`. The token matches `ADMIN_TOKEN` in `backend/.env` locally (`dev-token` in `.env.example`) and must **never** be committed. The owner enters it on `admin.html`. See [ADR-011](../decisions.md#adr-011-static-admin_token-bearer-auth).

## UI conventions

- **Hebrew, RTL**: `<html lang="he" dir="rtl">`.
- **Mobile-first CSS**: design for ~360 px wide, enhance upward.
- **Big tap targets** — the admin uses this one-handed while working.
- **No client-side rule enforcement as the only line of defence** — hide what's not allowed for UX, but trust the API's answer.
- **Brand theme (#113):** shared CSS variables in `css/base.css` — `--brand`, `--accent`, `--accent-pink`, `--accent-soft`, `--on-accent`, plus `--text` / `--muted` / `--bg` / `--surface` / `--border` / `--ok` / `--error`. Client + admin both load `base.css`. The booking header keeps **צמות** as the hero signal (large `--brand` title). Prefer these tokens over hard-coded greys so later polish stays on-brand.

## Hosting

Cloudflare Pages connected to the GitHub repository. Production deploys on push to `main`; pull requests get **preview URLs** automatically — a natural candidate for the staging story. See [Deployment](deployment.md#frontend-cloudflare-pages).
