# API Spec: ClaimProof SG V1

All business endpoints require authentication unless noted. Every query must filter by the logged-in user's `userId`.

## Auth

- `POST /auth/register` with email, password, full name, and phone
- `POST /auth/resend-verification`
- `POST /auth/verify-email`
- `POST /auth/login`
- `POST /auth/forgot-password`
- `POST /auth/reset-password`
- `POST /auth/logout`

Registration creates a pending account. A six-digit emailed code activates the account and starts its three-day trial. Resending mints a new code; earlier unexpired verification codes and links remain valid (up to the newest five live tokens) until one succeeds, then all are consumed. Authentication and recovery endpoints are rate-limited in production.

## Profile

- `GET /profile`
- `PUT /profile`

## Companies

- `GET /companies`
- `POST /companies`
- `GET /companies/:id`
- `PUT /companies/:id`
- `DELETE /companies/:id`

## Projects

- `GET /projects`
- `POST /projects`
- `GET /projects/:id`
- `PUT /projects/:id`
- `DELETE /projects/:id`

## Time Entries

- `GET /time-entries`
- `POST /time-entries`
- `GET /time-entries/:id`
- `PUT /time-entries/:id`
- `DELETE /time-entries/:id`
- `POST /time-entries/clock-in`
- `POST /time-entries/:id/clock-out`
- `POST /time-entries/:id/finalize`

Time entry validation:

- Clock-out must be after clock-in.
- Break minutes are inclusive inside the clock-in to clock-out window.
- Break minutes cannot exceed on-site duration.
- Total hours are claimable work hours after subtracting inclusive break minutes.
- Overtime hours are calculated from total claimable work hours.

## Photo Evidence

- `GET /photo-evidence`
- `POST /photo-evidence/upload`
- `GET /photo-evidence/:id`
- `PUT /photo-evidence/:id`
- `DELETE /photo-evidence/:id`

Uploads use local storage in V1. Uploaded files must be linked to the logged-in user.

## Pay Summary

- `GET /pay-summaries`
- `POST /pay-summaries/generate`
- `GET /pay-summaries/:id`
- `DELETE /pay-summaries/:id`

Pay calculations must use shared backend calculation utilities.

## Reports

- `GET /reports`
- `POST /reports/progress-claim`
- `GET /reports/:id`
- `GET /reports/:id/pdf`
- `GET /reports/:id/csv`
- `DELETE /reports/:id`

Progress claim reports must snapshot worker, company, project, entries, and photos when generated.

## Settings

- `GET /settings`
- `PUT /settings`

Settings include standard daily hours, standard weekly hours, overtime multiplier, and default currency.

# Privacy and account deletion

## GET `/privacy`

Returns the public DISPUTE privacy policy as HTML.

## GET `/account-deletion`

Returns the public credential-confirmed account deletion form as HTML.

## POST `/account-deletion`

Accepts URL-encoded `email`, `password`, `confirmation=DELETE`, and a random `requestId`. Permanently deletes the account and associated data after credential verification.

## DELETE `/auth/account`

Requires the authenticated session cookie plus JSON `password`, `confirmation=DELETE`, and `requestId`. Returns the anonymous deletion receipt and clears the session cookie.
