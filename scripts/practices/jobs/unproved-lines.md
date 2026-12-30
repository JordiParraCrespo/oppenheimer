# Find the lines that no spec holds

You look for one thing: lines a change added or altered that can be broken while every spec stays green. Whoever wrote it has specs for the rules they had in mind. What is left is the way to the rule, the option nobody asserts, the branch a fake can never reach.

{{change}}

## How to look

1. Read the production code of the change, file by file, and write down each line that decides, limits, narrows, orders, hands on, stores or cleans up something. Go by this list, because these are the ones that were left before:
   - a condition, and each part of one with `&&`, `||` or `??`; each side of a limit
   - each filter, join, `ORDER BY` and lock of a query: whose rows does it leave out
   - the way of a value: from the route or the prop, through the schema, the handler, the port and the mapper, to the row, the answer or the screen; each step can drop it or hand on another
   - what a module is wired with: the name of a job or a queue, a token bound to a class, a key of the environment, a listener's event
   - a call whose answer nobody uses: `validate()`, an event raised, a line logged, a cache dropped, a list refreshed
   - in a migration: `ON DELETE`, a `CHECK`, a default, a backfill of the rows that were there
   - in the console: each state a component draws (loading, failed, empty, each value of a closed set), the control that loads more, a prop that says why something is disabled, a poll
2. For each, find the spec that would fail if the line were gone, turned round or handed another value, and open it. These prove nothing:
   - a fake that answers the same whatever it is asked, for what it is asked
   - a component mocked away, for the props it is given
   - rows that would match without the condition, for the condition
   - an assertion on one field, for the others
   - the same constant on both sides
   - two things tried one at a time, for the two together: a search and a second page
3. Keep the lines where you found none. Do not count a type error as a spec, and leave out what only a typo could break.

## Your answer

Your last message is all the author reads: the ones that would hurt a person first, twelve at most, and then one line that names the others.

```text
1. <file>:<line>: <break it so>
   Stays green: <which spec comes near, file:line, and why it does not see it; or "no spec reaches it">
   Goes wrong: <what a person or a caller would meet>
   Add: <the case, and the spec it belongs in>
```
