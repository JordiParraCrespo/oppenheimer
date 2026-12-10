---
"@oppenheimer/shared": minor
"@oppenheimer/runner": minor
"@oppenheimer/api": minor
---

A session's long messages reach a bot whole, instead of cut to 1,500
characters a part, 12,000 a page, or the chat view's 24 KB.

- `@oppenheimer/shared`: a transcript page gains `startCursor`, which reads
  the page again from its first entry; `transcript.page` documents the
  pieces a long text comes in (`continues`).
- `@oppenheimer/runner`: a page read on request sends a Claude Code text
  over the chat view's cut whole, in pieces across entries of its line,
  each saying at which byte it continues; a pasted prompt over it is no
  longer cut with nothing saying so.
- `@oppenheimer/api`: joins those pieces before redacting, and keeps one
  after a gap apart, marked cut. `read_session_transcript` answers within
  its size limit and stops with a resume cursor that picks up at the exact
  character, so successive answers join back into the whole text.
