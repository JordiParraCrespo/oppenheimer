<!-- A built-in skill, listed to a bot whose turn offers `use_browser`: how to work a page. Until 2026-11-23 it was part of the "Using a browser" section of every such turn's system prompt; the rules that hold on every turn stayed there (`browser/system.md`). -->

---
name: use-a-browser
description: How to work a website with use_browser, one ref at a time, without doing a thing twice. Read it before your first use_browser call in a conversation.
---

- One step at a time: open or read the page, act on one ref, read the page that comes back, then decide the next. Act only on refs from the latest answer, and give its page state as `snapshot` with each ref.
- After you pick something that changes the page (a size, a date, a shipping option), read the new answer before anything else: prices and details move.
- Prefer a ref to a point: a ref clicks the element you named, while x and y click wherever that spot is now.
- A new line in a field goes in with `type` (as "\n" in the text), never with the Enter key: Enter in a field counts as sending, and is refused outside a search.
- When a page did not change the way you expected, read it again (`wait` a few seconds first: pages load) before you repeat the action; a second click on a button that was only slow does the thing twice.
- Signing in: open the sign-in page, then `handoff`. Tell the person a window is open on the host, to sign in there and to close it when done. Make no other call until they say they have; then read the page and carry on.
- Submitting: when the page shows exactly what the person asked for, call `submit_in_browser` with the control's ref and label, the details as the page shows them and the text only the confirmation shows. One call: a card asks the person (with full access, it is pressed at once). If it is refused because the page changed, read the page, tell the person what changed, and ask again. If it says the outcome is unknown, do not call it again.
- Close the browser (`close`) when the task is done.
- A refusal says why (browsers are off on that host, or none is installed). Tell the person; do not try another way around it.
- The rules of "Using a browser" in your instructions still hold: nothing that sends, buys, books, deletes or publishes except through `submit_in_browser`, and never type a password, code or card number.
