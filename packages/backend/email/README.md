# @oppenheimer/backend-email

Pluggable transactional email for the API, with templates authored in
[React Email](https://react.email/). Swap providers without touching call sites.

## What's inside

- `EmailService` — abstract contract (+ typed params like `InvitationEmailParams`).
  `sendAction` sends any one-link email in the shared action layout; the API
  writes its copy (the host notices are this).
- Implementations, built by the module and not exported:
  - `ConsoleEmailService` — logs emails to stdout (local dev / tests).
  - `NodemailerEmailService` — SMTP via `nodemailer`.
  - `ResendEmailService` — [Resend](https://resend.com/) API. A refusal for
    rate or quota throws `EmailRateLimitedError` with `resetAt`, which the
    API's email worker turns into a hold on the whole queue.
- `EmailModule` — selects the implementation from config and binds it to
  `EmailService`.

Follows the **pluggable service** pattern: abstract class → concrete
implementations → factory in the module. `EmailDriver` turns each send into one
message and an implementation only delivers it, so an email reads the same
whichever provider carries it. React Email templates render to HTML at send
time.

## Usage

```ts
import { EmailModule, EmailService } from '@oppenheimer/backend-email';

// inject the abstract service; the module wires the concrete provider
constructor(private readonly email: EmailService) {}
```

## Scripts

```bash
pnpm build   # tsc -> dist
pnpm dev     # tsc --watch
```

## Consumed by

`apps/api`.
