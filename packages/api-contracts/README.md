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

The answers of `sessions` and `bots-chat` are still classes in `apps/api`, and
the schemas of requests are in `@oppenheimer/shared`. Both move here next.
