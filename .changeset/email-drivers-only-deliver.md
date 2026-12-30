---
"@oppenheimer/backend-email": patch
---

An email is turned into its HTML in one place and a provider only delivers it, so SMTP and Resend send the same mail. Resend no longer has a default sender of its own; both use the one the API's config sets.
