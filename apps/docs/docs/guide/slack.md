---
title: Asking a bot from Slack
description: A bot's own Slack app (Gateways → Slack), linking your Slack user, asking with a mention or a DM, answers in the thread, and routines that run on new messages in chosen channels.
sidebar_position: 5.7
---

# Asking a bot from Slack

Each bot can have a Slack app of its own, with its name and face. In the bot's settings, **Gateways**, under **Slack**: **Create in Slack** opens Slack's "Create an app" with the bot's name, the permissions it needs and where its events go already filled in; pick your workspace and create it, then **Install to Workspace** in the app's settings, and paste its **Bot User OAuth Token** (`xoxb-…`, under OAuth & Permissions) and **Signing secret** (under Basic Information). Both are kept encrypted and never shown again. Then **Link my Slack user**: send the app the `link …` message it shows, in the app's direct messages, within ten minutes, and **Check**.

Mention the bot in a channel it is in (`@Juno what failed last night?`), or write to it in its direct messages. It answers in the thread under your message, and a reply in that thread continues the same conversation; a new message starts a new one. Write `stop` in a thread to stop what it is doing there. It answers only you: anyone else who mentions it is ignored. In a channel everyone there reads the thread, so it keeps private things (mail, memory, other people's details) out unless you ask there. A card that needs your approval stays in Oppenheimer and the Inbox, and the thread gets a link to it. One Slack app is one bot; **Disconnect** forgets the app's token, and the app stays in Slack until you delete it there. The server needs `SLACK_TOKEN_KEY` set to keep Slack apps.

## Routines on Slack channels

A routine with a **Slack** trigger runs on each new message in the channels you choose, in the workspace the bot's Slack app is installed in. Ask the bot in chat ("when someone posts in #alerts, check whether it needs me"), with the channel's id (Slack shows it at the bottom of the channel's details) and, if you like, one person whose messages count. Replies in a thread count only if you ask for them.

- The app must be in each channel (`/invite` it there) and made from the current manifest, which asks to read channels. The save is refused, naming each channel and the fix, when it cannot read one; an app made before reads as needing a reinstall from the manifest on the bot's Gateways page.
- If you disconnect the app, uninstall it or revoke its token in Slack, or the app is removed from a channel the routine watches (or the channel is archived or deleted), the routine is paused, and its card on the Routines tab and the bot's chat say why. Fix it (reconnect the app on the bot's Gateways page, or invite it back to the channel), then turn the routine back on: that checks the channels again and moves the routine to the app as it is now, or says which channel it still cannot read and leaves it paused.
- Each run also checks the channel again as it starts; a run whose channel the app can no longer read is skipped, and the routine is paused with the same explanation.
- Left out: DMs, edits, deletions, reactions, the bot's own messages, and a message that mentions the bot, which is a question its chat answers. Another integration's post counts.
- One run per message, even when Slack sends it again. Only messages in watched channels are kept.
- The message reaches the bot as outside data. The run posts nothing to Slack: with nothing to say it ends quietly and you get no message.
