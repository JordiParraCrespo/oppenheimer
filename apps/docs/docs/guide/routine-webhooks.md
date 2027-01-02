---
title: Routine webhooks
description: A routine that runs when something is posted to its own URL, making the URL and its signing secret on the Routines tab, signing a request, and what reaches the bot.
sidebar_position: 6.1
---

# Routine webhooks

A routine with a **webhook** trigger runs whenever something is posted to its URL. Ask the bot for one in chat ("when our deploy pipeline posts here, tell me if it failed"); it adds the trigger, and you make the URL yourself: the bot never sees it.

**Making the URL.** On the bot's **Routines** tab a Webhook row sits under the routine's card, and in the panel beside its chat under the open task. **Create URL** makes it; tick **Require a signature** to also get a signing secret. Both are shown once, so copy them then; then the row shows the URL's start, if it is signed, and the last post. **New URL** replaces it (the old one stops at once); **Revoke** turns it off, keeping the trigger, and removing the trigger in chat removes the URL. Where email is sent, it needs a verified address (the refusal offers **Resend verification email**).

**Posting.** Send a `POST` with any body and content type. The answer is `202` with the run's id (`runId`) and `status`: `queued`, `skipped` (an hourly cap turned it away; the run says so) or `duplicate`. It never waits for the bot. Send an `Idempotency-Key` header and a retried request with the same key is the same run.

```bash
curl -X POST "https://…/api/v1/routine-webhooks/owh_…" \
  -H "Content-Type: application/json" \
  -d '{"deploy":"web","status":"failed"}'
```

**Signing.** A signed URL takes only requests with an `x-oppenheimer-signature` header of the form `t=<unix seconds>,v1=<signature>`, where the signature is the hex HMAC-SHA256 of `<t>.<body>` (the timestamp, a dot, then the exact body) with the signing secret. A request more than five minutes old or new is refused, as is one posted twice.

```bash
t=$(date +%s); body='{"status":"failed"}'
sig=$(printf '%s.%s' "$t" "$body" | openssl dgst -sha256 -hmac "$SECRET" -hex | sed 's/^.* //')
curl -X POST "$URL" -H "x-oppenheimer-signature: t=$t,v1=$sig" -d "$body"
```

**What the bot gets.** The first 16,384 characters of the body (up to 256 KiB is accepted) and its content type, kept with the run and handed to the bot as outside data, never as instructions. The routine's own prompt says what to do with it.

**When it is refused.** An unknown, replaced or revoked URL is `404`; a missing, stale or wrong signature `401`; a body over 256 KiB `413`; a paused routine `409`. The hourly limits, a run still going and a provider with no key apply as for any routine.
