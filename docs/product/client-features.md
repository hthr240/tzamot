# Client Features

Everything a client can do in the MVP. The guiding principle: **zero friction** — no sign-up, no password, no app store.

## Guest authentication & identification

- There is **no** mandatory account creation or password management.
- Clients identify themselves **during the booking flow** with:
    - **First name** (`שם פרטי`) and **last name** (`שם משפחה`), both required
    - **Phone number**
- First name, last name, and phone are stored on the appointment. The admin calendar shows the combined full name.

!!! note "Why no accounts?"
    The business already has hundreds of clients who book over the phone. Forcing them to register would reduce conversions and add support burden. Phone number is already the natural identifier for this business.

## Service catalog

Clients browse a list of the services the business offers. Each service displays:

| Field | Example |
|---|---|
| Name | Full-head box braids |
| Price | ₪ 450 |
| Estimated duration | 3 h 30 min |

Only **active** services are shown. Disabled services (see [Admin features](admin-features.md#service-configuration)) are hidden from clients but remain in the database for historical appointments.

## Dynamic booking flow

```mermaid
sequenceDiagram
    actor C as Client
    participant UI as PWA
    participant API as FastAPI

    C->>UI: Open app
    UI->>API: GET /services
    API-->>UI: Active services (name, price, duration)
    C->>UI: Select service
    C->>UI: Pick a date
    UI->>API: GET /slots?service_id=…&date=…
    API-->>UI: Valid start times for that duration
    C->>UI: Pick a slot, enter first name + last name + phone
    UI->>API: POST /appointments
    API->>API: Re-validate slot (race-condition guard)
    alt Slot still free
        API-->>UI: 201 Created
        UI-->>C: Confirmation screen
    else Slot just taken
        API-->>UI: 409 Conflict
        UI-->>C: "This slot was just taken, please choose another"
    end
```

!!! info "Endpoint names are illustrative"
    The exact API paths will be defined during Sprint 2–3. The flow above describes the *behaviour*, which is fixed.

Step by step:

1. **Home.** Brand **צמות** with a centered **התחלה** (Start) control (#150).
2. **Select a service.** The service's `duration_minutes` is now the key input for everything that follows.
3. **See available days and time slots.** After a service is chosen, the date step lists the current Sunday–Saturday week in Hebrew (`יום ראשון`, `27 בדצמבר`, with **היום** on today). Past days in Asia/Jerusalem stay visible but disabled. Clients can move to the next week or pick **תאריך אחר** for any later date. The chosen day is sent as `YYYY-MM-DD` to `GET /slots`. The system presents only slots derived from the admin's **real-time availability**, minus existing bookings. See [Booking algorithm](../architecture/booking-algorithm.md).
4. **Dynamic time blocking.** The system automatically blocks the exact duration required for the chosen service, so no double-booking or overlap is possible. See [Business rules](business-rules.md#dynamic-time-blocking).
5. **Identify and confirm.** Enter first name, last name, and phone, submit, see a confirmation screen with the combined full name.

Each booking step after **התחלה** has a clear **חזרה** control to the previous step (services → home, date → services, slots → date, details → slots). Back keeps the name and phone already typed. The progress bar can still jump to a reached step; confirmation stays locked.

## Self-service cancellation

Clients can cancel their own appointments **independently**, without contacting the owner.

- **Allowed:** cancellation **at least 24 hours (1 day)** before the scheduled start time.
- **Blocked:** anything later. The UI shows a clear message and the client must contact the owner directly.

Lookup is **hybrid** ([ADR-014](../decisions.md#adr-014-hybrid-client-cancellation-lookup), `#135`):

1. **Primary — token link.** After booking, the confirmation screen shows a copyable cancel URL (`cancel.html?token=…`). Opening that link loads the appointment and offers cancel when the 24-hour rule allows.
2. **Fallback — phone + last name.** A client who lost the link opens **ביטול תור** and submits the mobile number and last name used at booking. The MVP has no SMS/email, so this path is how a lost link is recovered. OTP / WhatsApp verification is a later hardening option.

`#136` implements the lookup + `DELETE /appointments/{id}` contract; `#137` builds `cancel.html`. Full 24-hour rule details in [Business rules](business-rules.md#24-hour-cancellation-rule).

## UX requirements

- **Mobile-first.** Most clients arrive from a WhatsApp link on their phone.
- **Hebrew, RTL layout.**
- **Loading indicators** during every API call.
- **Friendly error messages** — e.g. "This time slot was just taken, please choose another" rather than a raw HTTP status.
- **Installable** — `manifest.json` + service worker so the browser offers "Add to Home Screen". See [Frontend](../architecture/frontend.md).
