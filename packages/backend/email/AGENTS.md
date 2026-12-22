# @oppenheimer/backend-email — Agent Instructions

Pluggable email delivery plus React Email templates.

> Read the root [`CLAUDE.md`](../../../CLAUDE.md) and
> [`.agents/rules/backend-packages.md`](../../../.agents/rules/backend-packages.md)
> (see the email-template setup notes there).

## Layout

```
src/
├── email.module.ts            # NestJS module + factory
├── email.service.ts           # abstract EmailService (the port)
├── console-email.service.ts   # dev: logs to console
├── nodemailer-email.service.ts# SMTP via nodemailer
├── resend-email.service.ts    # Resend provider
├── resend-email.log.ts        # what a Resend send logs: the kind of mail, never whom or what
├── render.ts                  # React Email -> HTML rendering
├── templates/                 # React Email templates
└── index.ts
```

## Conventions

- **Pluggable service pattern**: abstract `EmailService` → concrete providers
  (console / nodemailer / resend) → selected by the factory in `EmailModule`.
  Add a provider as another concrete class; do not branch inside callers.
- Templates are **React Email** components rendered via `render.ts`. The
  package holds the layout and the account emails (reset, verification,
  welcome, invitation); a product notice is a `sendAction` call with copy the
  API's `queue/email-job.mapper.ts` writes, not a template here.
- Ships **CommonJS**.

## Commands

```bash
pnpm --filter @oppenheimer/backend-email build
pnpm --filter @oppenheimer/backend-email dev
```
