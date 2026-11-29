---
'@oppenheimer/shared': minor
'@oppenheimer/runner': minor
'@oppenheimer/api': minor
---

A bot's browser hands sign-ins to the person and submits only what was
approved. `use_browser` gains `handoff`: the runner opens the same profile,
at the same page, in a window on the host's screen and refuses the bot until
the person closes it, then carries on there. Every page names its state, and
a ref from another state or whose control changed is refused. A control that
buys, books or sends cannot be clicked; the new `submit_in_browser` tool
presses it on a card of its own, only while the page still shows the
approved details, and reports success only when the confirmation shows.

On the link: the `browser.verified` capability, `snapshot`, `label`,
`details` and `confirm` on `browser.act`, `snapshot`, `handedOff`,
`submitted` and `consequential` on `browser.page`, and `BROWSER_006`–`009`.
