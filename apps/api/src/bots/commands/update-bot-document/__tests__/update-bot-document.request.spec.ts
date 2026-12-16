import { SanitizePipe } from '@oppenheimer/backend-core';
import { UpdateBotDocumentRequest } from '../update-bot-document.request.dto';

/**
 * What breaks this: the global SanitizePipe stripping `<…>` from a saved
 * document, which saved `files/reports/.json` for `files/reports/<week>.json`
 * and wrote that into the bot's home on its host.
 */
describe('UpdateBotDocumentRequest through the SanitizePipe', () => {
  it('keeps a placeholder in angle brackets as typed', () => {
    const body = { content: 'Write it to files/reports/<week>.json, a < b.', baseRevision: 2 };
    const kept = new SanitizePipe().transform(body, {
      type: 'body',
      metatype: UpdateBotDocumentRequest,
    });
    expect(kept).toEqual(body);
  });
});
