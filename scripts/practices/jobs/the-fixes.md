# Read what was changed after the review

A change was reviewed, and its author then fixed what the reviewers had found. Those fixes are the part nobody else has read: written last, each with one finding in mind. You look for what they brought in, and for what they left.

{{change}}

## What was found, and what the author did

{{found}}

## What changed since the review

{{since}}

Read all of it. The rest of the change is what it has to fit.

## How to look

1. For each finding the author fixed, open the code and say whether it is gone: in the state the finding names, and in the ones beside it (a moment earlier and later, the other side offline or late, twice, two at once, a release that still runs the old code). A fix that moves the fault to another moment has not fixed it.
2. Write down what is there now that the reviewers never saw: a table, a column, a step, an event, a job, a field, a state on the screen, a rule that moved, a sentence. Ask of each:
   - **Is it still what was asked?** Lay it beside the ticket, word by word. A fix answers its finding and forgets the ticket.
   - **Who tells it what it relies on, and when is that not so?** Open the code on the other side: the runner, the queue, the vendor, the last release, a row from before. Look for when it says it too early, says it twice, or never says it.
   - **What is untrue now?** Whatever counted on the code as it was: a comment, a note, a description, a list of all of a kind, the words on a screen. Search for the words of the old behaviour, and read each document that the change edited.
   - **What went with it?** A condition, a lock, an order, a limit or a check that the fix took out or loosened: which line does now what that one did?
   - **Which of its lines can be broken with every spec green?** A fix comes with the case of its finding, and seldom with one for the condition beside it.
   - **Does it keep the rules of its folder?** Open these at the headings about what you see: {{documents}}.
3. Hold what is new against the architecture, and each new excuse against the code beside it. {{questions}}
4. For each finding the author left, open the code and say whether the reason is true, and whether it is one. "It was so before" and "beyond this ticket" are none when the ticket promises it, or when a rule asks it of this change.
5. Look for what only the first design needed and nothing uses now: a port, a parameter, a column, a copy key, a spec, a sentence.

Before you report one, try to prove yourself wrong in the code. Leave out what is only taste, and what you would have built differently.

## Your answer

Your last message is all the author reads: the findings, one line each, and then what you found, the worst first.

```text
Findings
- <the finding>: gone, <file>:<line>
- <the finding>: not gone (1)
- <the finding>: left, and the reason holds
- <the finding>: left, and it does not (2)

Found
1. <file>:<line>: <what it does, and in which state>
   Goes wrong: <what a person, a caller or the next reader meets>
   Instead: <the smallest change that puts it right, and what to copy>
```
