import type { AccessScope } from '@oppenheimer/backend-authz';
import type { HostId } from '@oppenheimer/shared';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { AllowWhatsappChatHttpController } from '../commands/allow-whatsapp-chat/allow-whatsapp-chat.http.controller';
import { ConfirmWhatsappOwnerHttpController } from '../commands/confirm-whatsapp-owner/confirm-whatsapp-owner.http.controller';
import { LinkWhatsappHttpController } from '../commands/link-whatsapp/link-whatsapp.http.controller';
import { RequestWhatsappOwnerHttpController } from '../commands/request-whatsapp-owner/request-whatsapp-owner.http.controller';
import { TrustWhatsappOwnerHttpController } from '../commands/trust-whatsapp-owner/trust-whatsapp-owner.http.controller';
import { UpdateWhatsappAccountHttpController } from '../commands/update-whatsapp-account/update-whatsapp-account.http.controller';
import { UpdateWhatsappChatGrantHttpController } from '../commands/update-whatsapp-chat-grant/update-whatsapp-chat-grant.http.controller';
import { WhatsappErrors } from '../domain/whatsapp.errors';
import { WhatsappAccountResponseMapper } from '../dtos/whatsapp-account-response.mapper';
import { WhatsappChatGrantResponseMapper } from '../dtos/whatsapp-chat-grant-response.mapper';

/**
 * Every WhatsApp route that writes and then reads its answer back, when the
 * number or the chat is removed in between: it answers the module's own "not
 * found", which the route documents. What breaks this: the read-back throwing
 * a plain `Error`, an uncoded 500 the console can only call unexpected.
 */
describe('a WhatsApp row removed between the write and its answer', () => {
  const ID = testId<HostId>('6f0f3f0a-5a0e-4a52-9d0c-0d4c8f1f2a11');
  const scope: AccessScope = {
    userId: testId('ana'),
    organizationId: testId('acme'),
    teamIds: [],
    grants: new Map(),
    bypass: false,
  };
  const command = commandBusFake(async () => ID);
  const gone = queryBusFake(async () => []);
  const accounts = new WhatsappAccountResponseMapper();
  const grants = new WhatsappChatGrantResponseMapper();
  const { ACCOUNT_NOT_FOUND, GRANT_NOT_FOUND } = WhatsappErrors;

  it.each([
    [
      LinkWhatsappHttpController.prototype.link,
      ACCOUNT_NOT_FOUND,
      () => new LinkWhatsappHttpController(command, gone, accounts).link(scope, { hostId: ID }),
    ],
    [
      UpdateWhatsappAccountHttpController.prototype.update,
      ACCOUNT_NOT_FOUND,
      () =>
        new UpdateWhatsappAccountHttpController(command, gone, accounts).update(scope, ID, {
          answeringBotId: null,
        }),
    ],
    [
      RequestWhatsappOwnerHttpController.prototype.request,
      ACCOUNT_NOT_FOUND,
      () =>
        new RequestWhatsappOwnerHttpController(command, gone, accounts).request(scope, ID, {
          phone: '+34600111222',
        }),
    ],
    [
      ConfirmWhatsappOwnerHttpController.prototype.confirm,
      ACCOUNT_NOT_FOUND,
      () =>
        new ConfirmWhatsappOwnerHttpController(command, gone, accounts).confirm(scope, ID, {
          code: '123456',
        }),
    ],
    [
      TrustWhatsappOwnerHttpController.prototype.trust,
      ACCOUNT_NOT_FOUND,
      () => new TrustWhatsappOwnerHttpController(command, gone, accounts).trust(scope, ID),
    ],
    [
      AllowWhatsappChatHttpController.prototype.allow,
      GRANT_NOT_FOUND,
      () =>
        new AllowWhatsappChatHttpController(command, gone, grants).allow(scope, ID, {
          chat: 'Family',
        }),
    ],
    [
      UpdateWhatsappChatGrantHttpController.prototype.update,
      GRANT_NOT_FOUND,
      () =>
        new UpdateWhatsappChatGrantHttpController(command, gone, grants).update(scope, ID, ID, {
          botId: null,
        }),
    ],
  ])('is a documented not found from %o', async (route, error, call) => {
    await expect(call()).rejects.toMatchObject({ code: error.code });
    const documented = Reflect.getMetadata('swagger/apiResponse', route);
    expect(documented[404].description).toContain(error.code);
  });
});
