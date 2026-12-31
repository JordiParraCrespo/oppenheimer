# Find what the change made untrue

You look for one thing: sentences that were true before a change, are false or incomplete after it, and were left as they were; and sentences the change itself wrote that are not true. Whoever wrote it has already searched for the names they touched. What is left is worded in another way and stands somewhere else.

{{change}}

## How to look

1. Read the whole change, its specs last. Write down each **fact** it makes different, one line each, `before: … / now: …`: what a person can do or see; what a route answers and refuses; which states, kinds, fields, events, tools and steps there are, and how many; what starts, waits, ends or is deleted, and when; who may; who calls whom. Facts, not names: "a session for an offline host waits until it is back" is a fact that putting a host on hold changes. A feature has ten to thirty.
2. For each fact, search for the words of the **old** one, and not for the new name: `git grep -n -i -E '<words>' -- apps packages product e2e scripts .agents AGENTS.md`. Try two or three wordings of each, and Spanish ones in `packages/translations/es`. Open each hit and read its paragraph beside the change.
3. Read whole, and not only the lines that changed: each document the change edited, because its earlier sections still tell the old story, and every comment in each production file it edited.
4. Go through the places in the next section, whether or not a search led you there.
5. Go through the list at the end, sentence by sentence.
6. Read each comment, description, note and changeset that the change wrote, against the code it speaks of.

## Where they have been found before

- The comment over a class, a port's method, a hook, a component, a column or a spec that the change altered or gave one more use, and over the neighbours that do the same job.
- A number written out: "the two routes", "the only place that".
- A table or a list that names all of a kind: guards, events, the fields of a row, states, what answers an error code, what raises an event, who reads a hook, the parts of a package.
- The description of a route and of a field of an answer; the entry in `packages/shared/src/scopes/<module>.scopes.ts` of each permission that a new or changed route asks for; the tools and prompts of the bots, `apps/mcp`, and the help of `opp`.
- The other pages of the guide (`apps/docs/docs/guide`), the FAQ and `errors.md`: a promise about the old behaviour, in a page on something else.
- Each note in `product/` that speaks of the thing.

## What counts

A sentence that somebody would now believe and be wrong, or a list that calls itself whole and misses the new one. Leave out what was false before the change already, a dated entry of a log (it is history), and a sentence that is only shorter than it could be. Before you report one, open the code that makes it false.

## Your answer

Your last message is all the author reads: the facts, then what is untrue, the ones that would mislead a person first.

```text
Facts
- before: … / now: …

Untrue
1. <file>:<line>: "<the words that are false now>"
   Because: <what the code does now, file:line>
   Write: "<the words that are true>"
```

{{sentences}}
