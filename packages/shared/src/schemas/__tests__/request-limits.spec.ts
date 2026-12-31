import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  FLAG_KEY_MAX,
  flagSegmentKeySchema,
  MAX_FLAG_CONDITIONS,
  updateFeatureFlagSchema,
} from '../../feature-flags/schema.js';
import { SCOPES } from '../../scopes/index.js';
import { API_TOKEN_NAME_MAX, createApiTokenSchema } from '../api-token.schema.js';
import { REVIEW_COMMENT_PATH_MAX, reviewLineCommentSchema } from '../pull-request.schema.js';
import { ROLE_DESCRIPTION_MAX, updateRoleSchema } from '../role.schema.js';
import { routeWhatsappChatsSchema, WHATSAPP_ROUTE_CHATS_MAX } from '../whatsapp.schema.js';
import { refusedAt } from './refused-at.spec-support.js';

const letters = (length: number) => 'a'.repeat(length);

interface Limit {
  field: string;
  max: number;
  schema: z.ZodType;
  holding: (size: number) => unknown;
}

const LIMITS: Limit[] = [
  {
    field: 'name',
    max: API_TOKEN_NAME_MAX,
    schema: createApiTokenSchema,
    holding: (size) => ({ name: letters(size), scopes: [SCOPES[0]] }),
  },
  {
    field: '',
    max: FLAG_KEY_MAX,
    schema: flagSegmentKeySchema,
    holding: letters,
  },
  {
    field: 'rules.0.conditions',
    max: MAX_FLAG_CONDITIONS,
    schema: updateFeatureFlagSchema,
    holding: (size) => ({
      enabled: true,
      rules: [
        {
          id: 'beta',
          conditions: Array.from({ length: size }, () => ({
            attribute: 'platform',
            operator: 'in',
            values: ['web'],
          })),
          serve: { value: true },
        },
      ],
      fallthrough: { value: false },
    }),
  },
  {
    field: 'path',
    max: REVIEW_COMMENT_PATH_MAX,
    schema: reviewLineCommentSchema,
    holding: (size) => ({ path: letters(size), line: 1, body: 'Rename it' }),
  },
  {
    field: 'description',
    max: ROLE_DESCRIPTION_MAX,
    schema: updateRoleSchema,
    holding: (size) => ({ description: letters(size) }),
  },
  {
    field: 'chatIds',
    max: WHATSAPP_ROUTE_CHATS_MAX,
    schema: routeWhatsappChatsSchema,
    holding: (size) => ({
      chatIds: Array.from({ length: size }, () => '34600@c.us'),
      route: 'none',
    }),
  },
];

/** Past its limit a value is refused at its field, before a column or a loop meets it. */
describe('A request’s limits', () => {
  it.each(LIMITS)('hold $field to $max', ({ field, max, schema, holding }) => {
    expect(refusedAt(schema, holding(max))).toEqual([]);
    expect(refusedAt(schema, holding(max + 1))).toEqual([field]);
  });
});
