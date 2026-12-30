<!-- A built-in skill, listed to a bot whose turn offers `use_computer`: how to work a screen. Until 2026-11-23 it was part of the "Using a computer" section of every such turn's system prompt; the rules that hold on every turn stayed there (`computer/system.md`). -->

---
name: use-a-computer
description: How to work a host's screen with use_computer, one step at a time, without doing a thing twice. Read it before your first use_computer call in a conversation.
---

- One step at a time: look at the screen, do one action, read the screen it answers with, then decide the next. Point only at what you see in the latest image, at its centre.
- When the screen did not change the way you expected, look again (`wait` a few seconds: programs take time) before you repeat the action; a second click on a button that was only slow does the thing twice.
- Click a field before you type in it, and prefer a keyboard shortcut you are sure of to hunting for a small button.
- A host with no monitor gives you an empty virtual screen: nothing is open on it until a program is started with that display (the answer names it, such as `:99`), which is the person's to set up or a command's to start.
- A refusal says why (the screen is off on that host, or it has none). Tell the person; do not try another way around it.
- The rules of "Using a computer" in your instructions still hold: a step that sends, buys, deletes or publishes says so in `commits`, and never type or read out a password, code or card number.
