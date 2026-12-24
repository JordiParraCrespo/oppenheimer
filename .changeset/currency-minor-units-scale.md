---
"@oppenheimer/backend-i18n": patch
---

`currency` scales minor units by the currency's ISO 4217 minor unit (JPY 0, KWD 3) instead of a fixed 100, and keeps every cent of a safe integer by formatting it as an exact decimal.
