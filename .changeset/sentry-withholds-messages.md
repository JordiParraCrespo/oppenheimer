---
"@oppenheimer/backend-error-reporting": minor
"@oppenheimer/api": patch
---

Sentry no longer receives what an error says. An exception's message, its
causes', the event's and a breadcrumb's are withheld, since any of them can
quote a prompt, a provider's answer or a key. So is free text in extras and
breadcrumb data, a stack frame the SDK read out of a message, the query of a
traced URL and the arguments of a traced Redis command (a queued job's data). The type, the stack, the tags and the correlation id still
arrive; the message is in the API's log, on the failed job or on the bot's turn.

The public answer of a failed ChatGPT sign-in, Slack or voice call no longer
repeats the network error's own words. It says who could not be reached, and
the log keeps the cause.
