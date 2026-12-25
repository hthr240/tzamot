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
| `cancel.html` *(or a section of index)* | Client | Look up and cancel an appointment (24 h rule enforced by the API) |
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

The installable client app is described by `frontend/manifest.json`. Both `index.html` and the unlisted `admin.html` link that same file, plus favicon and iOS home-screen tags. Admin stays `noindex`; installing from either page opens the client start URL.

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

`<meta name="theme-color">` on both HTML pages uses the same `#a24b8a` token. iOS tags: `apple-touch-icon` (`icons/apple-touch-icon.png`, 180×180), `apple-mobile-web-app-capable`, `apple-mobile-web-app-title` (`צמות`), and `apple-mobile-web-app-status-bar-style` (`default`, matching the light splash background).

Icons in `frontend/icons/` are **clean branded placeholders** (purple/pink wash + Hebrew `צ`) ready to swap for final business artwork:

| File | Size | Role |
|---|---|---|
| `icons/icon-192.png` | 192×192 | Manifest `any` |
| `icons/icon-512.png` | 512×512 | Manifest `any` |
| `icons/icon-512-maskable.png` | 512×512 | Manifest `maskable` (mark inside the inner 80% safe zone) |
| `icons/apple-touch-icon.png` | 180×180 | iOS home screen |
| `icons/favicon-32.png` and `favicon.ico` | 32×32 | Browser tab; stops `/favicon.ico` 404s |

To replace placeholders: overwrite those files at the same paths and pixel sizes, keep the maskable mark inside the centre safe zone, and leave `manifest.json` unchanged unless a filename changes.

## Talking to the API

- All data access goes through `js/api.js` (`apiRequest`), which wraps `fetch()` to the API base URL.
- The base URL differs per environment (`http://localhost:8000` locally, `https://api.tzamot.co.il` in production). `js/config.js` picks it by hostname.
- While a request is in flight, `apiRequest` toggles `body.api-loading` and shows `#api-loading` unless the caller passes a custom `onLoading` hook.
- Failed responses set `error.userMessage` with a **friendly Hebrew** string — at least for 401, 409, 422, and 500 (plus a network-failure fallback). Example: `409` → "השעה הזו נתפסה הרגע, אנא בחרי שעה אחרת".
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
