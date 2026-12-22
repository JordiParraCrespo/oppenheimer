---
"@oppenheimer/shared": minor
"@oppenheimer/backend-core": minor
"@oppenheimer/frontend-core": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/frontend-mobile": minor
"@oppenheimer/api-client": minor
"@oppenheimer/api": minor
"@oppenheimer/web": patch
"@oppenheimer/mobile": patch
"@oppenheimer/mcp": patch
---

The whole repository validates with one Zod 4, and the API's DTOs with
nestjs-zod 5, unpatched. What a request may hold is unchanged but for this: a
text's limits count characters rather than UTF-16 units, so an emoji is one,
and a whole number past 2^53 − 1 is refused. The English `reason` of an
`invalidParams` entry reads as Zod 4 words it. The OpenAPI document now carries
the limits, patterns and defaults of every query parameter, and names a few
it left out.
