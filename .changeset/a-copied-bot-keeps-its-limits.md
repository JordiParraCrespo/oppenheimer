---
"@oppenheimer/api": patch
"@oppenheimer/api-client": patch
---

A bot duplicated while its source is deleted is no longer created without the
source's tool decisions and rules: the copy is refused with `BOTS_001` and
nothing is written. Creating a bot with a key whose bot was deleted meanwhile
answers `BOTS_001` instead of a 500. A refused ChatGPT sign-in, Places or weather
read keeps the failure under it on the error. Eight bot routes gained a
description in the API reference.
