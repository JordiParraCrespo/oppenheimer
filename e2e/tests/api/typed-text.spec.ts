import { test } from '@playwright/test';
import { expectProblemDocument, signedUpContext } from '../../support/auth';

/**
 * The two pipes that `main.ts` puts in front of every route, in their order.
 * Every spec of the API that has them sets them up itself, so this one asks the
 * API as it is started.
 */
test.describe('Typed text', () => {
  // What breaks this: `main.ts` without `SanitizePipe`, where Postgres refuses the character and the
  // answer is a 500; or with it after `ZodValidationPipe`, where the schema counts the character as
  // a title and the task refuses the empty one that is left, with a code of its own.
  test('a title of nothing but a NUL is refused as the empty title it is', async () => {
    const { api } = await signedUpContext('nultitle', { verified: true });
    const response = await api.post('/api/v1/tasks', { data: { title: '\u0000' } });
    await expectProblemDocument(response, { status: 400, code: 'VALIDATION_FAILED' });
    await api.dispose();
  });
});
