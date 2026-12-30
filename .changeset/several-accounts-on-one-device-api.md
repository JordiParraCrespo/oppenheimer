---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/auth": minor
"@oppenheimer/api-client": minor
"@oppenheimer/translations": minor
---

Several accounts can be signed in on one device. A request names the account
it acts as with `X-Oppenheimer-Account` (or `?account=` on a stream), chosen
among the session cookies the browser holds, and is refused (`AUTH_003`,
`AUTH_004`, `AUTH_005`) rather than served as another account.
`GET /v1/auth/device-accounts`, `POST /v1/auth/device-accounts/sign-out` and
`POST /v1/auth/device-accounts/sign-out-all` list the device's accounts and
sign one or all of them out. GitHub sign-in shows its account chooser.
