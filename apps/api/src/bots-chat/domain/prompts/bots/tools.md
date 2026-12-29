<!-- What the bots tools tell a model: each tool's description (named for the tool), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-bots-tools.factory.ts`, `bot-update.policy.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: message-bot -->

Sends one of the person's other bots a message, with no answer expected.

Sends another of the person's bots a message and moves on: a heads-up, a hand-off, or something to act on in its own job. It reads it on its next turn, after the person's own messages, marked as from you. Nothing it writes comes back to you. It does not see this chat: say everything it needs, and attach the images it needs with image_ids. If you need its answer, use ask_bot. Use list_bots for its id.

Limits: at most {{peerMessagesPerTurn}} messages to other bots a turn, ask_bot included. Never send a token, key or password.

<!-- fragment: ask-bot -->

Asks another of the person's bots a question and brings back its answer.

Asks another of the person's bots a question, or gives it a task. Its answer arrives in this chat as a new message from Oppenheimer once it has finished, and you carry on from there. You do not wait for it in this turn: tell the person in a sentence what you asked and of whom, then end your turn unless other work is left. It does not see this chat: say everything it needs, and attach the images it needs with image_ids. Use message_bot when no answer is needed, and list_bots for its id.

Limits: at most {{peerMessagesPerTurn}} messages to other bots a turn, message_bot included. Never send a token, key or password.

<!-- fragment: send-have-already-sent -->

You have already sent {{peerMessagesPerTurn}} messages to other bots this turn, the most one turn may send. Finish with what you have.

<!-- fragment: send-asked-answer-will -->

Asked {{botName}} ({{botId}}). Its answer will arrive in this chat as a new message once it has finished; do not ask again or wait for it now.

<!-- fragment: send-sent-will-read -->

Sent to {{botName}} ({{botId}}). It will read it after the person's own messages to it; it will not reply to you.

<!-- fragment: create-bot -->

Creates a new bot for the person, with its persona, job and provider.

Creates a new bot for the person, marked as created by you: its name, what it is for, its soul (persona and tone), its instructions (job and rules), and the provider and model that answer it. Your permissions decide whether the person approves it first. Use list_bots first so you do not make a second bot for the same job. To change a bot that already exists, use update_bot. It can go in an existing group; you cannot create groups. Its permission is never looser than yours.

Limits: name up to {{botNameMax}} characters; description up to {{botDescriptionMax}}; soul and instructions up to {{botDocumentMax}} each.

<!-- fragment: create-bot-name -->

The new bot's name. Required.

<!-- fragment: bot-description -->

What it is for, in a sentence. Empty when omitted.

<!-- fragment: create-bot-soul -->

Its SOUL.md, in Markdown: who it is and how it speaks. When omitted, a short template that names the bot.

<!-- fragment: create-bot-instructions -->

Its INSTRUCTIONS.md, in Markdown: its job and rules. Empty when omitted.

<!-- fragment: create-bot-provider -->

The provider that answers it; only one the workspace has a key for. Yours when omitted.

<!-- fragment: create-bot-model -->

A model id or label the provider offers. When omitted (or null): yours on the same provider, else the provider's default.

<!-- fragment: create-bot-effort -->

Only for a model that takes one. Leave it out (or null) for Auto: the higher of medium and the model's own default.

<!-- fragment: create-bot-permission -->

ask (Ask for approval: what reaches outside asks), auto (Auto: a reviewer lets safe calls run, the rest asks) or full (Full access: nothing asks); never looser than yours. When omitted, auto, or yours when yours is stricter.

<!-- fragment: create-bot-group -->

An existing bot group, by name or id. Ungrouped when omitted.

<!-- fragment: update-bot -->

Changes one or more of the person's bots: model, effort, permission, group, name.

Changes the settings of one or more of the person's bots, you included, in one call: what runs them (provider, model, effort), permission, group, name, description, avatar colour, and whether what they learn is saved without asking. Give every bot the change applies to in bot_ids, from list_bots. A field left out stays as it is. A model is an id or label of the bot's provider (the one named here, else each bot's own); a provider needs a workspace key. Permission is never looser than yours; a rename goes to one bot at a time; you cannot create groups. It does not edit a bot's soul or instructions. Your permissions decide whether the person approves it first.

Limits: up to {{updateMax}} bots a call.

<!-- fragment: update-bot-name -->

A new name; one bot per call. Unchanged when omitted.

<!-- fragment: update-bot-bot-ids -->

The bots to change, from list_bots. Required.

<!-- fragment: update-bot-avatar-color -->

Its avatar colour, which is the character it is: Meitner (mint), Oppie (tangerine), Albert (snow), Bohr (sky), Curie (lilac), Noether (lemon), Feynman (coral) or Wu (moss). Unchanged when omitted.

<!-- fragment: update-bot-provider -->

Who answers them; switching provider without a model runs that provider's default. Unchanged when omitted.

<!-- fragment: update-bot-model -->

A model id or label the provider offers; null is the provider's default. Unchanged when omitted.

<!-- fragment: update-bot-permission -->

ask (Ask for approval: what reaches outside asks), auto (Auto: a reviewer lets safe calls run, the rest asks) or full (Full access: nothing asks); never looser than yours. Unchanged when omitted.

<!-- fragment: update-bot-group -->

An existing bot group, by name or id; null takes them out of their group. Unchanged when omitted.

<!-- fragment: update-bot-learn-automatically -->

true saves what the bot decides to remember without asking; false asks first. Unchanged when omitted.

<!-- fragment: update-bot-not-a-workspace-bot -->

You are no longer one of the workspace’s bots, so you cannot change any bot. Tell the person.

<!-- fragment: update-bot-unknown -->

The workspace has no bot {{unknown}}. Use list_bots for their ids.

<!-- fragment: list-bots -->

Lists the person's bots with what each is for, its group, model and home host.

Lists the workspace's bots, you included and marked, in the sidebar's order with what each is for, its sidebar group, provider, model and home host, and how many there are in all. Use it first for the bot ids that message_bot, ask_bot and update_bot take, and before create_bot so you do not make a second bot for the same job. Use query to find a bot by name, and get_bot for one bot's details.

Limits: the first {{botsLimitMax}} bots at most.

<!-- fragment: list-bots-query -->

Only the bots whose name holds this text, case-insensitive.

<!-- fragment: list-bots-hint -->

Narrow with query, or raise limit.

<!-- fragment: list-bots-no-match -->

No bot matches.

<!-- fragment: get-bot -->

Reads one bot's purpose, model, permission, group and home host.

Reads one bot of the workspace: its name, what it is for, its provider, model and effort, its permission, its group, its home host and when its chat was last used. It does not read the bot's soul, instructions, memory or chat. Use list_bots for every bot at once.

Limits: none.

<!-- fragment: get-bot-bot-id -->

The bot, from list_bots. Required.

<!-- fragment: get-bot-bot-runs-provider -->

Bot {{id}} "{{name}}"{{id2}}
- for: {{description}}
- runs on: {{engineLabel}} (provider {{provider}}, model {{model}}, effort {{effort}})
- permission: {{permission}} ({{permission2}})
- group: {{groupLabel}}
- home host: {{homeHostId}}
- last message: {{formatToolTime}}

<!-- fragment: peer-message-bot-id -->

The other bot, from list_bots; not yourself. Required.

<!-- fragment: peer-message-message -->

What you are telling or asking it, complete on its own: it does not see this chat. Required.

<!-- fragment: peer-message-image-ids -->
<!-- The other bot gets its own copies, so it sees them on its turn and can view_image or mail them later. Added for a WhatsApp chat whose bot could only say "attach it in its chat" when asked to send a screenshot on (2026-12-02). -->

Images from this chat to send with the message, by image id (from the note on a message of this chat, as for view_image); none when omitted. The other bot gets its own copies and sees them on its turn. Use it whenever the person asks you to pass an image, photo or screenshot on; never tell them to send it to the other bot themselves.

<!-- fragment: update-bot-nothing-to-change -->

Name at least one thing to change: name, description, avatar_color, provider, model, effort, permission, group or learn_automatically.

<!-- fragment: update-bot-rename-one -->

A name goes to one bot at a time: call update_bot once per bot to rename.

<!-- fragment: update-looser-than-yours -->

You run under {{ceiling}}, and you cannot give a bot looser permissions than yours. Ask the person to raise it in that bot's settings.

<!-- fragment: engine-update-for-refusal -->

For "{{name}}": {{engineLabel}} does not take effort "{{effort}}". {{levelsCount}} Leave effort out for Auto.

<!-- fragment: bots-updated-answer -->

- {{id}} "{{name}}": runs on {{engineLabel}} (provider {{provider}}, model {{model}}, effort {{effort}}); permission {{permission}}
