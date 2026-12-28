---
"@oppenheimer/design-system-web": minor
"@oppenheimer/backend-i18n": minor
"@oppenheimer/web-showcase": patch
---

Code no app used is gone. The web design system drops `MilestoneCard`, `NumberStepper`, `SessionPaneHeader` and `TemplateGrid` with their parts, which only the showcase drew. `@oppenheimer/backend-i18n` drops `relativeShort`, `relativeLong`, `dayBucket` and `isoDay`; `format` still writes a date or a relative time. The package `@oppenheimer/backend-engine`, a second name for `@oppenheimer/agents-sdk`, is removed. No screen, route or email changes.
