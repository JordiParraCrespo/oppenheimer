# @oppenheimer/api-contracts

What the HTTP API answers, as Zod schemas, one folder for each module of
`apps/api`. The API's response classes, its OpenAPI document and the generated
client are all made from them, so an answer is described in one place.

```ts
import { projectResponseSchema } from '@oppenheimer/api-contracts/projects';
import { createZodDto } from 'nestjs-zod';

export class ProjectResponseDto extends createZodDto(projectResponseSchema) {}
```

There is no root export: import the module's own path, so that a reader of one
does not load the rest.

| Export | What it holds |
| --- | --- |
| `@oppenheimer/api-contracts/<module>` | The `*ResponseSchema` of each answer of that module, and the schemas it is composed of |
| `@oppenheimer/api-contracts/common` | `pageSchema(item, meta)` and `listPageMetaSchema`, the envelope of a page |

The schemas of requests stay in `@oppenheimer/shared`: a command takes the same
type as its request, and bots and automations send that command with no request.
