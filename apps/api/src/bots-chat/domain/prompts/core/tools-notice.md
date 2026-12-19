<!-- What the tools tell a model about notice: answers, refusals and the wording of descriptions, from `bot-notice.policy.ts`, `bot-routine.policy.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: notice-sent -->

Sent: your line is in the person's Inbox, in place of any earlier notice of yours. Do not repeat it in this turn.

<!-- fragment: notice-sent-urgent -->

Sent: your line is in the person's Inbox, in place of any earlier notice of yours, and in their own chat on {{channel}}. Do not repeat it in this turn.

<!-- fragment: notice-sent-urgent-nowhere -->

Sent: your line is in the person's Inbox, in place of any earlier notice of yours. It went nowhere else: {{why}} Do not repeat it in this turn.

<!-- fragment: urgent-off -->

your settings send urgent notices to the Inbox alone.

<!-- fragment: urgent-unreachable -->

you do not answer them on {{channel}} now, or it is not connected.

<!-- fragment: notify-urgent -->

True only when they must see it soon: something broke, a deadline is close, or you are blocked on them. It also goes to their own chat on the channel your settings chose (Telegram, WhatsApp or Slack), if any. Leave it out (false) for everything else.

<!-- fragment: notices-spent -->

Not sent: you have already sent {{noticesPerTurn}} notices this turn, the most one turn may send. Your last one stands.

<!-- fragment: quiet-turn-answer -->

Noted: nothing to report. End your turn now without writing anything: what you write after this is not kept.

<!-- fragment: nothing-to-report-checked -->

What you looked at, in a few words (open PRs, new mail): the one line the chat shows.

<!-- fragment: notify-text -->

One line for the person: what is done, or what you need from them; not a report.

<!-- fragment: notify -->

Puts one line in the person's Inbox, for news that needs them outside this chat.

Puts one line in the person's Inbox, where they see it whether or not they are in this chat. Use it when they may not be in your chat (a routine's run, a wake, a long task). {{worthSaying}} Follow what they told you about when and what to hear. The Inbox keeps one line per bot, so a new notice replaces your last one. Not for what you are already saying to them in the chat.

Limits: {{noticeTextMax}} characters a line; {{noticesPerTurn}} notices a turn.

<!-- fragment: quiet-tool -->

Ends a turn nobody waits on quietly, when nothing needs the person.

Ends a turn nobody is waiting on (a routine such as your heartbeat, a wake, a goal) quietly: the chat shows only the line you give in `checked`, and nothing goes to the Inbox. Use it when you checked and nothing needs you or the person. When you did something, or found something they should know, do not use it: say that briefly in the chat, or use notify. Write nothing after it: what you write after it is not kept.

Limits: `checked` is at most {{checkedMax}} characters.
