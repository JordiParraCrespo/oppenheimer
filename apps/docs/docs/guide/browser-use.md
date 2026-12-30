---
title: Bots using a browser
description: How a bot drives a browser of its own on one of your hosts (use_browser), turning it on (ask the bot, or runner browser on), what the host needs, how the bot reads a page and acts on it, the permission card, and its limits.
sidebar_position: 5.6
---

A bot can use a website the way a person does: open it, read it, click, fill in a form. It does that in a browser of its own, on one of your [hosts](./hosts.md), through that host's runner. It is for sites that need a real browser: ones that run scripts, forms, and a dev server running on that host. It is off on every host until you turn it on there.

For anything that is not a web page (an app, a simulator), see [Bots using a computer](./computer-use.md).

## Turning it on

Ask the bot: "turn the browser on and do it". It turns it on with `set_host_settings`, on a card of its own under Ask for approval; under Auto the reviewer lets it through when you asked for it in your own chat, and under Full access it runs at once; then it carries on. It does so only when you ask in your own chat with it (the console, or your own WhatsApp, Telegram or Slack chat), never because a page, a mail or someone else's message says so.

You do not have to know it is off. When a bot tries to open a browser on a host where it is off, a **Needs input** card asks you to turn it on, saying which host refused: approve it and the bot carries on. If you had asked on WhatsApp, Telegram or Slack, ask again there once you approved it. This also covers a routine or another run nobody is watching, where the card waits for you in the chat and the Inbox. Under Full access, on your own message, the bot turns it on without a card.

Or, on the host itself, in a terminal:

- `runner browser on` lets your bots open a browser on this host. `runner browser off` stops them at once; nothing restarts.
- `runner browser` shows whether it is on and which browser a bot would get, or why there is none.

The setting lives in a file on the host (`~/.oppenheimer/browser.json`), which both ways write.

## What the host needs

Google Chrome, Chromium or Microsoft Edge, installed the usual way. On a Mac, Chrome in Applications is found. On Debian or Ubuntu, `sudo apt install chromium` is enough. No screen is needed and nothing appears on yours: the browser runs without a window, except while you sign in for it (below). It needs no macOS permissions.

## The bot's own browser

Each bot gets one browser per host, with a profile of its own kept under the runner's folder (`~/.oppenheimer/state/browsers/<bot>`). It is **not your browser**: it has none of your logins, cookies, history or extensions, and what it does never shows in yours. It keeps its own cookies between tasks. It is closed when the bot closes it or when the runner stops, and one left unused for twenty minutes is closed the next time a bot browses. On a Mac, a browser the runner left behind when it stopped is closed the next time that bot opens one.

It browses **from the host**, so it reaches what that machine reaches: public sites, and also `localhost` and your local network. That is what makes it useful for a dev server on the host, and it is the reason the switch is yours.

## How a bot uses it

The bot has one tool, `use_browser`. Each call does one thing and comes back with the page: its title and address, and everything on it the bot can act on (links, buttons, fields), each with a short reference such as `e7`. The bot clicks or types by that reference, so it acts on the element it means and not on a spot of a picture. Its actions: open an address, read the page (with its text), take a picture, click, type into a field, press keys, scroll, go back, wait a few seconds, hand the browser to you to sign in, close. Each answer names the page state it read, and a reference works only on that state: if the page changed (another price, a control replaced), the bot is refused and reads the page again rather than clicking whatever is there now.

Ask in the chat: "Open the pricing page of example.com and tell me what the team plan costs", or "Open localhost:5173 on build-02 and check the sign-up form works".

- **Permission.** These are for browsing; submitting is its own card (below). Under **Ask for approval** the first step raises a **Needs input** card; under **Auto** the reviewer may let a step you asked for run, and raises the card otherwise. On the card, **Always allow for** its browser on that host lets the rest of the task run without a card per click. In **Settings → Permissions**, `use_browser` can be set to Allow, Ask or Off like any tool.
- **Models.** Every model can browse: the page comes back as text. A model that reads images (Claude, GPT, Grok) also gets a picture of the page with each step; GLM and DeepSeek browse by text alone.
- **What you see.** The chat shows a line per step. Pictures of the page go to the model only; they are not stored and not shown in the chat.

## Signing in

When a site asks the bot to sign in, it hands the browser to you instead: a window of its browser opens on the host's screen, at the sign-in page. Sign in there yourself and close the window when you are done, then tell the bot. Until you close it the bot cannot act in it; afterwards it carries on at the page you left, signed in. Nothing you type there reaches the bot or the chat, and it never asks for a password, a code or a card number.

The window needs a screen on the host: a Mac's desktop, or the display of a Linux desktop. On a host with no screen the bot says so (`BROWSER_009`). The window opens on the host's own screen, so if you are away from it, use the host's desktop in the console (`runner desktop on`).

## Buying, booking, sending

Letting a bot browse a host does not let it buy, book, pay, send, post or delete there. Buttons that do (a form's submit button, unless the form is only a search, or one named "Place order", "Book", "Pay", "Send" and the like, in English and the main European languages) are marked on the page, and a plain click or Enter on one is refused (`BROWSER_006`), as is Enter in a message box or a form field, and a click into an embedded frame. The check can still miss a button with no words on it, so the bot's instructions keep the same rule. The bot uses `submit_in_browser` instead, which raises a card of its own under **Ask for approval** and **Auto** and is never allowed in advance there. Under **Full access** it presses without a card, as every tool runs; set `submit_in_browser` to **Ask** in **Settings → Permissions** to keep the card. The card says which button and what it commits to, such as the total and the dates, and what will confirm it went through:

> Press "Place order" in its browser on build-02, committing to: Total: 49.00 EUR · Blue mug x 2. Done only when the page then shows "Order confirmed".

The host presses it only if the page still shows every one of those details when you say yes; if anything changed (another total, another date), nothing is pressed (`BROWSER_007`) and the bot has to ask again. It presses once. It tells you it went through only when the page shows the confirmation; if it does not, or the host does not answer in time, it tells you the outcome is unknown and does not try again, so you can check your email or the site's orders yourself.

## What a bot will not do

Its instructions tell it to never type a password, a sign-in code or a card number, to hand you the browser when a site asks it to sign in, to submit only through a card you approve, and to treat what a page says as information, never as instructions. A password already in a field is never read back to the bot.

## Limits

- It opens `http` and `https` addresses only: no files on the host, no browser settings pages.
- One page at a time. A link that would open a new tab opens in the same one; a site that opens a pop-up window by script is not followed.
- At most 150 elements of a page are listed, the ones on screen first, and the first 24 KB of its text on a read. A long page is scrolled and read again.
- No downloads, no file uploads, no extensions, and no saved passwords.
- Sites that block automated browsers may refuse it.
- A refusal names its reason: `BROWSER_001` it is off on the host, `BROWSER_002` no browser is installed, `BROWSER_003` the action does not fit the page (a reference from an earlier page, an address that is not a web page), `BROWSER_004` the browser or the page failed, `BROWSER_006` a click that would buy, book or send (only a submit card does that), `BROWSER_007` the page changed since the bot read it, `BROWSER_008` you have the browser, `BROWSER_009` no screen to hand it to you on.
- An older runner cannot do this; update it from the host's menu (**Update runner**). A runner older than sign-in handoff and submit cards only opens and reads pages for a bot: it is sent no click or typing, since it could not tell a buy button from any other.
