<!-- What the tools tell a model about memory: answers, refusals and the wording of descriptions, from `bot-memory.policy.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: which-memory -->
<!-- Read twice: as the memory field of `remember`, and by the dream (`bot-dream.policy.ts`), which files the facts it keeps by the same rule. -->

You write to one of two memories. Your memory (memory "yours", the default) is read by you alone: everything about your job and the work you do for the person, such as their projects, repositories, folders, hosts, accounts, schedules, how they want this kind of work done, and settings or tools that only your work touches. The general memory (memory "general") is read by every bot the person has, whatever its job: only who the person is and how they want to be treated by any bot, such as their name, what they do for a living and for whom, language, time zone, how to address them, and working preferences they state for all their work. Choose "general" when the person says it is for all their bots or all their work ("any bot", "everything", "always"), or when it is who they are; save it in their words, without what it means for your own job. Otherwise ask: would a bot with a completely different job need this fact? If not, or if you are unsure, use "yours". A fact that names one of the person's projects, repositories, folders, hosts, accounts or tools is "yours", even when it is a preference of theirs.

<!-- fragment: remember-what-it-saves -->

Saves one fact about the person or their work for later conversations.

Saves one fact for every later conversation: something you learned about the person, their work, their repositories, hosts or projects, or how they want work done. Write it as a plain statement that is true on its own, not an order to yourself: "The acme/web repo deploys from main", not "Always deploy from main". Never save a secret (a key, token or password), or personal details of anyone the person has not asked you to keep.

<!-- fragment: remember-as-you-go -->

Save as you go, in the turn you learn it: a preference, a correction, a decision, a name, how the person likes work done, what you found out about their repositories, hosts and projects. An instruction for the task at hand alone ("keep it brief for today") is not a preference: follow it and do not save it. Save a preference at the scope the person gave it (one about meeting briefs is not about every reply), and what they said rather than what you guess they like. Do not ask first and do not check recall for duplicates; when a fact you keep has changed, forget it and remember the new one.

Limits: a fact is at most {{memoryFactMax}} characters; you keep {{memoryFactsMax}}, and past that your oldest log entry makes room.

<!-- fragment: remember-tier-hint -->

"log" (default): a dated entry; your newest entries are in mind every turn, the rest are found with recall. "profile": standing instructions and who the person is (their name, role, time zone, rules they gave you), in mind every turn; keep it short.

<!-- fragment: saved-by-another-bot -->

, saved by another of their bots
