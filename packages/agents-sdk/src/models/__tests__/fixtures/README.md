These four streams are written by hand from the event shapes in OpenAI's Responses API
reference (response.output_item.added/done, response.output_text.delta,
response.reasoning_summary_text.delta, response.function_call_arguments.delta,
response.completed, response.incomplete): no OpenAI key was at hand to record
them. The other two folders are real recordings from z.ai (glm-5.4), on
2026-12-19. Replace these with recordings once a key is available.

`openai-chat-completions/parallel-no-index.sse` is written by hand too: Gemini's
OpenAI-compatible endpoint sending parallel tool calls without an `index`,
the first with its thought signature in `extra_content`, as reported for it.
No Gemini key was at hand to record one. The `anthropic-messages` streams are
GLM's, not Anthropic's own; a recording from Anthropic (with
`redacted_thinking` and an `error` event) waits for a key.
