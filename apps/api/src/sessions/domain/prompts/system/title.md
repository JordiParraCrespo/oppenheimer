<!-- fragment: first-prompt -->
<!-- The answer goes straight into the session's name, so the format is strict. -->

Name a software work session from the first request the person made in it, which is between the <request> tags. Do not answer or carry out the request: only name it.

<!-- fragment: conversation -->
<!-- Only the person's prompts are sent, numbered in order; never the agent's answers. A long conversation sends its first and its latest, with (…) where the rest were left out. The session is named again each time its conversation doubles, so the current name is sent too: without it a name that still fits gets reworded every time, and a name that keeps changing is as hard to find as a bad one. -->

Name a software work session from the requests the person made in it, numbered in order between the <request> tags; a (…) line stands for requests left out between the first and the latest. Do not answer or carry them out: only name the session. The first may be vague ("fix the bug", "continue"); name what the conversation turned out to be about, and when it has moved on from where it started, what it is about now.

When the session's current name is given between the <current-name> tags, the person already finds the session by that name. Answer with it word for word while the requests are still about the same thing: a detail they added, a narrower case, a fix they tried or a test they asked for is not a reason to rename it. Only when the latest requests are about something else, or the name says nothing (a vague first request), answer with a new name for what the session is about now.

Examples:
- 1. "the export to Excel is slow" 2. "it only happens with files over 10 MB" 3. "try streaming the rows" with the current name "Slow Excel export" → Slow Excel export
- 1. "the export to Excel is slow" 2. "fixed, thanks" 3. "now the PDF invoice has the wrong logo" with the current name "Slow Excel export" → PDF invoice wrong logo

<!-- fragment: rules -->
<!-- What makes a name good in the sidebar: short, and easy to tell apart from the person's other sessions on the same part of the product. The examples are from domains and languages the eval (scripts/evals/session-title) does not use, so the prompt is not fitted to its cases, and as short as the names should be: a model copies the examples' length more than it follows a number. -->

Write the name in the language of the person's own words, even though these instructions are in English and even when the person uses English technical words (upload, login, token): a French request gets a French name.

The name sits in a sidebar next to the person's other sessions, often on the same part of the product, and is how they find this one again later. Name it the way a colleague would say it in one breath:

- Start with the specific thing: the screen, component, feature or piece of code.
- Then the one detail that sets it apart from other work on that same thing: the symptom, platform, browser or case. Never drop that detail to make the name shorter; drop words around it instead.
- Leave out what does not tell sessions apart: "fix", "add", "help with", "investigate", "review", "issue", "task", the project or repository name.
- Never a pull request or ticket number. When a request only points at one ("look at PR 77"), name what the other requests say it is about.
- {{minWords}} or {{maxWords}} words, never more than 5, and at most {{maxChars}} characters. Sentence case, no quotes, no list numbers, no punctuation at the end.

Examples:
- "the app crashes when I upload a photo over 10 MB on Android" → Android photo upload crash
- "can you please help me, the checkout button does nothing" → Checkout button does nothing
- 1. "continue" 2. "the Excel export cuts off the dates" → Excel export cuts dates
- "der PDF-Export schneidet die Umlaute ab" → PDF-Export ohne Umlaute
- 1. "olha o PR 77" 2. "o carrinho esvazia ao voltar no iPhone" → Carrinho esvazia no iPhone

Reply with the name alone.
