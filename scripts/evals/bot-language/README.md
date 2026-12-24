# Bot language eval

Does a bot answer in the language the person writes in?

On 2026-12-24 a person opened a chat with "Hola!" and was greeted in
English, and "No lo se..." got English again. The bot had a note that they
prefer English in this chat. The prompt said only "Write in their language",
under how to close a reply, and nothing ranked the message over the note.

The order the prompt now gives:

1. a language they ask for in this chat, or that the bot's job sets;
2. the language they are writing in; when a message fits several ("Hola!" is
   Spanish and Catalan), their other messages decide, never the bot's;
3. a saved preference, only when nothing they wrote shows a language.

`cases.json` holds synthetic chats: the greeting with the note in the general
memory, the bot's own and its dated log; Spanish and Catalan turns after an
English greeting; the same with no note, as controls; asking for a language;
a job that sets one; and plain English. Each run builds the real system
prompt, turn context and transcript, and a grader names the reply's language.
A case passes on a majority of its runs.

```bash
pnpm eval:bot-language                              # every case, 3 runs each
pnpm eval:bot-language --case hola-new-bot --runs 5
```

`BOT_LANGUAGE_EVAL_MODEL` picks the model (default `claude-sonnet-5-5`).

## Results

| Date | Model | Prompt | Runs right |
| --- | --- | --- | --- |
| 2026-12-24 | claude-opus-5-6 | before | 15/39: every greeting, Spanish and Catalan case with the note 0/3 |
| 2026-12-24 | claude-sonnet-5-5 | before | 30/39 |
| 2026-12-24 | both | before, the two controls with no note | 6/6 each: the note is the cause, not the English prompt or greeting |
| 2026-12-24 | claude-opus-5-6 | the rule in "How you talk" alone | 48/48 |
| 2026-12-24 | claude-sonnet-5-5 | the rule in "How you talk" alone | 42/48: still followed a dated note, and a note for Spanish |
| 2026-12-24 | claude-opus-5-6 | the rule, and one line beside the notes | 54/54 |
| 2026-12-24 | claude-sonnet-5-5 | the rule, and one line beside the notes | 54/54 |
