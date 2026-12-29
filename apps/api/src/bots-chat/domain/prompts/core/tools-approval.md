<!-- What the tools tell a model about approval: answers, refusals and the wording of descriptions, from `bot-approval.policy.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: asked-for-approval -->

Not done yet: this needs the person's approval, so it waits on an approval card in Oppenheimer ("{{summary}}"). Nothing has run. End your turn now: say in one sentence what you asked for and that you will carry on once they answer. Do not try to do it another way meanwhile.

<!-- fragment: asked-for-fix -->
<!-- Follows a host's refusal when a switch the person can turn on would let the call through: the card for it is already up, whatever the refusal says to call. -->

The person is already being asked to fix this, on an approval card in Oppenheimer ("{{summary}}"): do not make or ask for that change yourself. End your turn now: say in one sentence what is in the way and that you will carry on once they approve the card. Do not try to do it another way meanwhile.

<!-- fragment: asked-for-fix-in-channel -->
<!-- The same on WhatsApp, Telegram or Slack: the turn a yes gives the bot runs in the console's chat, without this one's messages, so it cannot carry on here. -->

The person is already being asked to fix this, on an approval card in Oppenheimer ("{{summary}}"): do not make or ask for that change yourself. End your turn now: say in one or two sentences what is in the way, that the card is in Oppenheimer, and that once they approve it they should ask you again here. Do not promise to carry on by yourself, and do not try to do it another way meanwhile.

<!-- fragment: waiting-for-approval -->

Not done: an earlier request of yours is still waiting for the person's approval ("{{pendingSummary}}"), and only one can wait at a time. End your turn now and say you are waiting for their answer.
