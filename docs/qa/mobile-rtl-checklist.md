# Mobile RTL checklist (#140)

Launch QA for the Hebrew, mobile-first booking PWA. This page records the
emulated pass and leaves the remaining real-device cells for the owner.

Parent story: [#130](https://github.com/hthr240/tzamot/issues/130).
Task: [#140](https://github.com/hthr240/tzamot/issues/140).

**Status:** emulated pass done; real-device pass pending.

The only physical-device result so far is the owner's Android install on
29 Dec 2026 (Xiaomi POCO F5 Pro, Chrome): install and open looked good.
No other real-device rows are filled.

## How to run the real-device pass

Use a production, preview, or temporary HTTPS URL. `http://localhost` is
enough for a local check; a plain HTTP LAN address is not a secure context
for install.

1. Open the client home on the phone. Confirm Hebrew RTL, no sideways
   scroll, and that **התחלה** and **ביטול תור** are easy to tap.
2. Book a service: pick a day, a slot, enter first name, last name, and a
   `05XXXXXXXX` phone. Confirm the success screen and copy the cancel link.
3. Ask someone (or use a second browser) to take a slot, then try the same
   slot in the UI. The message must be exactly
   `השעה הזו נתפסה הרגע, אנא בחרי שעה אחרת.` and the slot grid must reload
   without that time.
4. Cancel from the token link when the appointment is at least 24 hours
   away. Repeat with phone + last name. Try a booking inside 24 hours and
   confirm the refusal copy.
5. Open `admin.html`. Enter a wrong token, then the real token. Walk
   שירותים (search, add, edit, disable), זמינות (week, day editor, generate
   from template), and יומן (day, week, cancel an appointment).
6. On each screen, rotate or scroll and check: no horizontal overflow,
   tap targets feel large enough, the focused field stays visible above
   the keyboard, and sticky bars do not hide the content you need.
7. Install from Chrome (Android) or Safari Share → Add to Home Screen
   (iOS). Open **צמות** from the home-screen icon.
8. Fill the Android / iOS columns below with PASS or FAIL. Do not mark a
   row PASS unless that device actually ran it.

Emulated results below used headless Chrome with touch, an Android user
agent, and widths 360×800, 390×844, 412×915, plus a 320×640 stress check.
Local stack: Postgres 16, Alembic head `d136c4a7e8f9`, seed, availability
generated for 29 Dec 2026 – 11 Jan 2027, API on `:8000`, frontend on
`:5500`. Cache after the #140 shell fixes: `tzamot-shell-v5`.

## Client booking

| Check | Emulated (360/390/412) | Android real device (POCO F5 Pro) | iOS real device |
|---|---|---|---|
| Home: brand, **התחלה**, **ביטול תור**, `dir=rtl` | PASS | to do | to do |
| Service list loads active services | PASS | to do | to do |
| Week / day picker, including **תאריך אחר** | PASS | to do | to do |
| Slot grid for a future open day | PASS | to do | to do |
| Empty slots for a day with no remaining times | PASS — today after the last slot showed `אין שעות פנויות ביום הזה.` | to do | to do |
| Details: first name, last name, phone | PASS | to do | to do |
| Empty name copy `נא למלא שם פרטי ושם משפחה.` | PASS | to do | to do |
| Phone validation `מספר הטלפון חייב להתחיל ב־05 ולהכיל 10 ספרות בדיוק.` | PASS | to do | to do |
| Confirm + success screen with copyable cancel link | PASS | to do | to do |
| 320 px stress: home, services, date, slots, details | PASS — no horizontal overflow | to do | to do |

## Conflict

| Check | Emulated (360/390/412) | Android real device (POCO F5 Pro) | iOS real device |
|---|---|---|---|
| Book a slot through the API, then submit the same slot in the UI | PASS | to do | to do |
| Exact 409 copy `השעה הזו נתפסה הרגע, אנא בחרי שעה אחרת.` | PASS | to do | to do |
| Slot grid reloads and the taken time is gone | PASS | to do | to do |

## Cancel

| Check | Emulated (360/390/412) | Android real device (POCO F5 Pro) | iOS real device |
|---|---|---|---|
| Token link opens the appointment summary | PASS | to do | to do |
| Phone + last name lookup (ADR-014) | PASS | to do | to do |
| ≥ 24 h cancel success `התור בוטל` | PASS — token path and phone path | to do | to do |
| < 24 h refusal `לא ניתן לבטל פחות מ־24 שעות לפני התור. אנא צרי קשר עם הסלון.` | PASS — confirm button hidden | to do | to do |
| **חזרה** returns to client home | PASS | to do | to do |

## Admin

| Check | Emulated (360/390/412) | Android real device (POCO F5 Pro) | iOS real device |
|---|---|---|---|
| Token chip opens; shell stays blurred until `/admin/ping` succeeds | PASS | to do | to do |
| Wrong token: `אין הרשאה. בדקי את קוד הניהול ונסי שוב.` | PASS | to do | to do |
| Correct token unlocks שירותים / זמינות / יומן | PASS | to do | to do |
| Sign out from the token chip | FAIL — no dedicated sign-out control; empty submit is blocked by `required` | to do | to do |
| Services: list, search, no-match empty state, add, edit, disable | PASS | to do | to do |
| Availability: week list, day editor, generate from template | PASS | to do | to do |
| יומן day and week views | PASS | to do | to do |
| Cancel an appointment from יומן | PASS | to do | to do |

## Cross-cutting

| Check | Emulated (360/390/412) | Android real device (POCO F5 Pro) | iOS real device |
|---|---|---|---|
| No horizontal overflow (`scrollWidth <= clientWidth`) on audited screens | PASS — also PASS at 320 px | to do | to do |
| `dir=rtl` and `lang=he` on client, cancel, and admin | PASS | to do | to do |
| LTR isolation for phone numbers, times, and prices | PASS after #140 fixes (`dir=ltr` / `.ltr-isolate`) | to do | to do |
| Tap targets at least 44×44 CSS px | PASS after #140 — cancel **חזרה** was 36.6×44, now 47.8×44 | to do | to do |
| Focus visible | PASS after #140 — `:focus-visible` ring `2px` accent | to do | to do |
| Sticky headers / bars do not cover content | PASS — 320 px יומן scroll kept the title below the header and above the nav | to do | to do |
| On-screen keyboard does not hide the active field | PASS — shortened viewport focused the phone field and it stayed in view (`scrollY` adjusted) | to do | to do |
| Loading bar | PASS — `טוען…` while `GET /services` was delayed | to do | to do |
| Error and empty states | PASS — phone error, slot conflict, empty slots, cancel refusal, admin search miss | to do | to do |
| 320 px admin week label | PASS after #140 — label sits on its own row instead of breaking mid-date | to do | to do |

## PWA install

| Check | Emulated (360/390/412) | Android real device (POCO F5 Pro) | iOS real device |
|---|---|---|---|
| Install and open from the home-screen icon | PASS — local `127.0.0.1:5500`: service worker active, cache `tzamot-shell-v5`, manifest `dir: rtl`, `display: standalone` | PASS (install + open, 29 Dec 2026) | to do |
| Manifest `lang: he` | PASS | to do | to do |

## Fixes landed in this pass

| Issue | Before | After |
|---|---|---|
| Cancel **חזרה** tap target | 36.6×44 CSS px | 47.8×44 CSS px (`min-width: 2.75rem`) |
| Focus rings removed with `outline: none` | no visible keyboard focus | `2px` solid `--accent` outline |
| Phone fields lacked explicit LTR | computed LTR in Chrome, no `dir` | `dir="ltr"` on booking and cancel phone inputs |
| Prices / phones / times in mixed Hebrew lines | no isolate on several summaries | `.ltr-isolate` / `dir="ltr"` |
| Admin week label at 320 px | date range crushed between week buttons | label on its own full-width row |

## Still open

- Real-device pass on Android (beyond the 29 Dec 2026 install/open) and on iOS.
- Admin has no **התנתקות** / sign-out control.
- Booking details summary can wrap the isolated slot time onto a second line at 390 px. Readable; no overflow.
