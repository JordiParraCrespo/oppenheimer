import { toPendingMedia } from '../domain/messages/bot-message-media.policy';
import { toToolStep } from '../domain/messages/bot-message-step.policy';

/**
 * The parts of a line that jsonb holds loosely. What breaks it: a step written
 * before a field existed failing the chat, or a success drawn as an error.
 * The whole row is `bot-message-step.mapper.spec.ts`'s.
 */
it('keeps the fields of a step that hold what they should, and has none of the others', () => {
  expect(
    toToolStep({ callId: 'call-1', name: 'read', output: 'done', isError: true, sessionId: 's-1' }),
  ).toMatchObject({ callId: 'call-1', output: 'done', isError: true, sessionId: 's-1' });
  expect(toToolStep({ output: 7, isError: 'true', sessionId: 7, allowedBy: true })).toMatchObject({
    callId: '',
    output: null,
    isError: false,
    sessionId: null,
    allowedBy: null,
  });
});

it.each([
  [null, null],
  [{ kind: 'something_new' }, null],
  [{ kind: 'whatsapp_image', quote: ' ' }, { kind: 'whatsapp_image' }],
  [
    { kind: 'whatsapp_image', quote: 'Three flights' },
    { kind: 'whatsapp_image', quote: 'Three flights' },
  ],
])('waits on media only it can read: %o', (stored, media) => {
  expect(toPendingMedia(stored)).toEqual(media);
});
