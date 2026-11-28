# Integration API

Reonic's CRM already has the customer, the address and the appointment when it sends an installer. With this API the CRM pushes the appointment in, the installer finds the visit ready on their phone, and the filled checklist goes back to the CRM. It works for any CRM, not only Reonic's.

Making a visit by hand in the app, with the address picker, still works. It is the fallback for a visit the CRM does not know.

- Short page for developers, served by the app: `/api/integration/v1/docs`
- OpenAPI 3.1 file: `/api/integration/v1/openapi.json`
- Code: `packages/server/src/integrations/`, shapes in `packages/shared/integrationApi.ts`

## Set it up

1. Open **Admin** in the app. Under **CRM integrations**, type the CRM's name and choose **Add integration**.
2. Copy the API key and give it to the CRM. It is shown once. Only its SHA-256 is stored, so nobody can read it later. If it gets lost, choose **New key**; the old key then stops working.
3. Optional: enter the webhook address, pick the events, and copy the signing secret for the CRM.
4. Optional: switch on the two automatic steps (below).

## Push an appointment

```
PUT /api/integration/v1/visits/{externalId}
Authorization: Bearer <key>
```

```json
{
  "customer": { "name": "Familie Schneider", "phone": "+49 170 1234567", "email": "schneider@example.com", "language": "de" },
  "address": { "street": "Lindenweg", "houseNumber": "4", "postalCode": "21244", "city": "Buchholz in der Nordheide", "countryCode": "DE", "latitude": 53.3264, "longitude": 9.8722 },
  "appointmentAt": "2026-12-03T09:00:00+01:00",
  "installer": { "phone": "+49 151 2345678", "email": "max@installer.example", "name": "Max Weber" },
  "checklist": { "…": "a template in Reonic's checklist format, optional" }
}
```

`externalId` is the CRM's own id of the appointment. The first call creates the visit (201), every later call changes it (200).

**Safe to repeat.** The visit id is worked out from the integration and the external id. The same appointment therefore always lands on the same visit, also when two calls arrive at the same moment or a call is sent again after a timeout. A call that changes nothing writes nothing.

**Send the whole appointment each time.** A field that is left out is cleared. The exception is the checklist, which is kept. It can be replaced until the visit has its first photo or answer; after that the call answers `409 checklist_locked`.

| Field | Notes |
| --- | --- |
| `customer.name` | Needed. Shown as the visit's name unless `title` is sent. |
| `customer.phone` | The number the assistant writes to before the visit. |
| `customer.language` | Two letters. The first message to the homeowner goes out in this language. |
| `address` | Germany, Austria and Switzerland. Without `latitude` and `longitude` the address is looked up. If it cannot be found the visit is still saved, with the warning `address_not_located` and the address in its title. |
| `appointmentAt` | With a time zone. Shown in the visit list, and used to time the pre-visit questions. |
| `installer` | Phone or email. See below. |
| `checklist` | Left out: the standard checklist. |

The reply is the visit as the CRM sees it: `visitId`, `url` (the visit in the app), `status` (`scheduled`, `in_progress`, `completed`), `progress`, and `warnings`. A warning never stops the visit from being saved.

`GET /api/integration/v1/visits/{externalId}` reads the visit back. `GET …/export` gives the filled checklist, the same JSON as the app's own export. An integration only sees its own visits.

## The installer

The CRM names the installer by phone, by email or both. The app looks for a user with that phone number first, then for one with that email address. The visit list then shows "Assigned to you" to that person.

Users sign in with their phone, so the phone number is what makes a person. An email address is learned from the CRM: the first time it sends phone and email together, the address is kept with the user, and from then on the email alone is enough.

When nobody matches, the visit is saved without an installer and the reply carries `installer_not_found`. With **Add installers the CRM names as users** switched on, an unknown installer with a phone number is added as a user instead, as an installer or a consultant. A CRM can never make an admin.

## Pre-visit questions by the appointment date

With **Send the pre-visit questions to the homeowner by itself** switched on, the assistant writes to the customer without anyone tapping a button:

- **Days before the appointment** empty: as soon as the appointment comes in.
- **Days before the appointment** set, for example 3: three days before the appointment, or at once when it is nearer than that. An appointment without a date waits for one.
- Between 8:00 and 20:00 German time only. What comes due at night goes out in the morning.
- Once per visit. A moved appointment moves the questions while they have not gone out, and does not send them a second time afterwards.
- Not for an appointment that is over, a visit that is done, or a customer without a phone number (warning `previsit_needs_customer_phone`).

The reply to the PUT says what happened: `previsitPrep` is `started`, `scheduled` or `off`.

Questions that wait for their day are picked up by a look over the coming appointments every ten minutes. That look needs the server to be awake. On Cloud Run a copy sleeps while no request comes in, so questions that came due in a quiet hour go out with the next request. To make the timing exact, keep one copy awake (`--min-instances 1 --no-cpu-throttling`).

## Webhooks

Each webhook is a POST with a JSON body:

```json
{ "id": "whd_…", "type": "visit.completed", "createdAt": "2026-12-03T10:42:00.000Z", "integrationId": "int_…", "data": { "visit": { "…": "the visit, as in a GET" } } }
```

| Event | When | `data` |
| --- | --- | --- |
| `visit.completed` | The consultant marked the visit done on the final check. | `visit`, `completedAt`, `overrideReason`, `openGaps` |
| `visit.checklist_exported` | Right after it. | `visit`, `checklist`: the whole filled checklist |
| `visit.items_changed` | Answers changed: a run finished, or somebody corrected an item. Changes of a few seconds come together. | `visit`, `items`: the changed items as they are now, keyed by item id |
| `visit.reopened` | "Done" was taken back. | `visit` |
| `ping` | **Send a test webhook** on the Admin page. | `message` |

Headers: `X-OnSite-Event`, `X-OnSite-Delivery` (the same as `id`) and `X-OnSite-Signature: t=<unix seconds>,v1=<hex>`. `v1` is the HMAC-SHA256 of `<t>.<raw body>` with the signing secret. The receiver should check it, and refuse a `t` older than five minutes.

Any 2xx within ten seconds counts as received. Otherwise the webhook is tried again after 2 and after 10 seconds, with the same id, and then given up. An answer in the 400s is taken as "not wanted" and not tried again. The Admin page shows the last five webhooks of each integration with their result.

Webhooks are sent from memory. One that was waiting when a server copy stopped is lost, so a CRM that must not miss anything should also read `GET /visits/{externalId}` now and then. Only visits that came in through the API send webhooks.

The webhook address must be `https`. A name that points into a private network is refused, and redirects are not followed, because the request leaves from inside our own network.

## Errors and limits

Errors are JSON: `{ "error": "<fixed word>", "message": "<a sentence>" }`.

| Status | Meaning |
| --- | --- |
| 400 | `bad_external_id`: 1 to 128 characters, letters, digits and `. _ ~ : -` |
| 401 | `invalid_api_key` |
| 404 | `not_found` |
| 409 | `checklist_locked` |
| 422 | `invalid_visit` or `invalid_checklist`. `details` lists the fields. |
| 429 | More than 600 calls a minute from one address. `Retry-After` says how long to wait. |

## What is stored

| Table | What |
| --- | --- |
| `integrations` | Name, hash of the key, webhook address and secret, events, the two switches. Rows are only added. |
| `webhook_deliveries` | The result of each webhook, kept for 30 days. |
| `visits` | New columns: `external_id`, `integration_id`, `customer_json`, `appointment_at`, `assignee_json`, `updated_at`. A changed appointment is a new row. |
| `users` | New column: `email`. |

The server adds the tables and columns itself when it starts. The same statements are in `packages/server/db/schema.sql`.
