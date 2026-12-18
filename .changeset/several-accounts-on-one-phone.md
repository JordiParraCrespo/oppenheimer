---
"@oppenheimer/mobile": minor
"@oppenheimer/frontend-mobile": minor
"@oppenheimer/frontend-core": minor
"@oppenheimer/translations": minor
---

Several accounts can be signed in on the phone, as in Gmail's app. Each keeps
its own session cookie in the secure store and one is active for the whole
app, the kernel's account; Account lists them to switch between, adds
another, and signs one or all of them out, each with its own cookie. A
platform can now hand the kernel its own source of the device's accounts
(`deviceAccounts` in `OppenheimerApp.create`), as the phone does.
