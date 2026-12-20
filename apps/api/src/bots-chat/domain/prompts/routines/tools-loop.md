<!-- What the loop tools tell a model: each tool's description (named for the tool), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-loop-tools.factory.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: schedule-loop -->

Sets when your self-paced loop runs next, from 1 to {{loopSelfPacedMaxMinutes}} minutes away.

Sets when your self-paced loop runs next: the loop the person started with /loop and no interval. Sooner while what it watches is changing, later while it is quiet. Call it once per run: if a run does not call it, the loop ends. A loop on a fixed interval keeps its own time. For a fixed time of day, or work on an event, use a routine (update_routine), not a loop.

Limits: 1 to {{loopSelfPacedMaxMinutes}} minutes.

<!-- fragment: schedule-loop-minutes -->

How many minutes from now the next run is due, 1 to {{loopSelfPacedMaxMinutes}}. Required.

<!-- fragment: schedule-loop-have-loop-schedule -->

You have no loop to schedule.

<!-- fragment: schedule-loop-loop-runs-every -->

Your loop runs every {{intervalMinutes}} minutes on its own; there is nothing to schedule.

<!-- fragment: schedule-loop-loop-ended-moved -->

Your loop ended or moved on before it could be scheduled. Do not call this again in this run.

<!-- fragment: end-loop -->

Ends your loop when its work is done or it needs the person.

Ends your loop, the one the person started with /loop: when what it watches has finished, when it has served its purpose, or when it cannot go on without the person. No more runs come. Say why in your reply. For a fixed schedule, use a routine (update_routine).

Limits: none.