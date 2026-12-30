# Find the questions that two places answer

You look for one thing: a question about the product that this change settles outside `domain/`, or that two places settle, each by itself. An entity or a policy should give the answer, and everybody else ask it. Whoever wrote the change put the rule they had in mind there, and stopped. What is left is the same rule in the query beside it, in the tool that asks first, in the mapper, in the job that cleans up at night, in the default somebody wrote a year ago. Two answers come apart, and often they already have.

{{change}}

## How to look

1. Write down the rules of the change as questions, in the words a person would use: which turns are still live, when is a budget used up, which of two names is shown, what ends when a host is removed, how long is something kept. Take them from what was asked. Then read the changed code of the API outside `domain/` line by line, and add the question behind each of these:
   - in SQL and in a query builder: each `WHERE`, `HAVING`, `FILTER`, `CASE`, `ORDER BY` and `LIMIT`
   - the columns a statement sets on its own: an archive that also clears the schedule says what archiving does
   - each `if`, `? :`, `.filter`, `.sort` and `.find` of a handler, a resolver, a factory, a tool, a processor, a mapper and a controller
   - each `??`, and each answer for what is missing: "their own limit, else the workspace's" is a rule, and so is "no limit means no end"
   - each list of states, kinds or roles that is typed out, and each table keyed by one, also where it is only handed to a port
   - each number with a unit, and each `>=` or `<` beside one
2. For each question, find the function, the getter or the named group of states in `domain/` that answers it, and open it. Does this place ask it, or settle it by itself? The constant without the comparison is not asking, and neither is a policy that says something close.
3. Search the rest of `apps/api/src` for another answer, by the field, the state and the constant: in this module's other policies, in the other modules, and in the older code that the change now leans on. A thing that may now wait or stay longer is still cleared by whoever clears by age. A value that may now be missing still has its old default somewhere.
4. Hand both places the same cases, and write down what each says: a value that is missing, the edge itself, each state, a row from before the change, something that has waited for two months. Where they differ, follow it to what a person gets, and open every step on the way: who lets it get that far, and who refuses it before. One step that does not hold, and there is no finding.
5. Keep what is worth the author's time. First what differs already, for somebody who can get there. Then a rule that only stands outside `domain/`, where a change this product is likely to get would split it from its other half, and neither a spec nor the compiler would say so. Leave the rest out, and these with it:
   - whose rows a query may read, what was found, what another system answered, what failed, and one state by its name in a claim (`WHERE status = 'queued'`)
   - how many rows there may be, counted by the write that holds the lock, with a number from the domain; and a look beforehand that only spares somebody a wasted step
   - the same condition twice within a few lines, what the table makes impossible, and older code that the change neither touches nor leans on

Others look for missing specs and for where a number belongs.

## Your answer

Your last message is all the author reads: every question with who answers it, then what you found, the worst first, five at most.

```text
Questions
- <the question>: <file>:<line> answers; <file>:<line> asks it, <file>:<line> settles it again (1)

Found
1. <file>:<line>: <what is settled here>
   Also at: <file>:<line>, or "nowhere in domain/"
   Goes wrong: <the case, what each place says of it, and what a person gets>. Already, or once <the change that splits them>
   Instead: <the function, getter or group, where it goes, and who asks it>
```
