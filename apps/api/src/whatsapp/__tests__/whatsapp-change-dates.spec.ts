import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import { testId } from '../../__tests__/ids.spec-support';
import { queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { WhatsappChatResolver } from '../application/whatsapp-chat.resolver';
import { AllowWhatsappChatCommand } from '../commands/allow-whatsapp-chat/allow-whatsapp-chat.command';
import { AllowWhatsappChatCommandHandler } from '../commands/allow-whatsapp-chat/allow-whatsapp-chat.command-handler';
import { ConfirmWhatsappOwnerCommand } from '../commands/confirm-whatsapp-owner/confirm-whatsapp-owner.command';
import { ConfirmWhatsappOwnerCommandHandler } from '../commands/confirm-whatsapp-owner/confirm-whatsapp-owner.command-handler';
import { RecordWhatsappStateCommand } from '../commands/record-whatsapp-state/record-whatsapp-state.command';
import { RecordWhatsappStateCommandHandler } from '../commands/record-whatsapp-state/record-whatsapp-state.command-handler';
import { TrustWhatsappOwnerCommand } from '../commands/trust-whatsapp-owner/trust-whatsapp-owner.command';
import { TrustWhatsappOwnerCommandHandler } from '../commands/trust-whatsapp-owner/trust-whatsapp-owner.command-handler';
import { UpdateWhatsappAccountCommand } from '../commands/update-whatsapp-account/update-whatsapp-account.command';
import { UpdateWhatsappAccountCommandHandler } from '../commands/update-whatsapp-account/update-whatsapp-account.command-handler';
import { UpdateWhatsappChatGrantCommand } from '../commands/update-whatsapp-chat-grant/update-whatsapp-chat-grant.command';
import { UpdateWhatsappChatGrantCommandHandler } from '../commands/update-whatsapp-chat-grant/update-whatsapp-chat-grant.command-handler';
import { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';
import { WhatsappChatGrantEntity } from '../domain/whatsapp-chat-grant.entity';
import {
  whatsappAccountRepositoryFake,
  whatsappChatGrantRepositoryFake,
  whatsappDeviceFake,
  whatsappMessageRepositoryFake,
} from './whatsapp-ports.spec-support';

/**
 * A number's and an allowed chat's changes are dated by the module's clock.
 * What breaks it: a change that keeps the old date, or an owner's code or
 * "It's me" judged by another clock.
 */
const NOW = Time.fromDate(new Date('2026-12-01T12:00:00.000Z'));
const BEFORE = NOW.subtract(Duration.minutes(5)).toDate();
const clock = new FakeClock(NOW);
const scope = emptyScope(testId('ana'), testId('org-1'));
const OWNER = '34600999888@s.whatsapp.net';
const MARTA = '34600333444@s.whatsapp.net';
const bots = queryBusFake(async () => undefined);

function linked(): WhatsappAccountEntity {
  return WhatsappAccountEntity.link({
    organizationId: testId('org-1'),
    userId: testId('ana'),
    hostId: testId('host-1'),
    label: 'Spare',
  });
}

function owned(): WhatsappAccountEntity {
  const account = linked();
  account.report({ state: 'connected', phone: '34600111222@s.whatsapp.net' }, BEFORE);
  account.confirmOwner(account.nameOwner(OWNER, BEFORE)?.code ?? '', BEFORE);
  return account;
}

function accountsHolding(account: WhatsappAccountEntity) {
  return whatsappAccountRepositoryFake({
    findOwnById: async () => Some(account),
    findByHostForSystem: async () => Some(account),
    save: async () => undefined,
    saveAnswering: async () => undefined,
    saveOwner: async () => true,
    saveOwnerTrusted: async () => undefined,
  });
}

describe('the date of a WhatsApp number’s change', () => {
  it('is when the host reported it', async () => {
    const account = linked();
    await new RecordWhatsappStateCommandHandler(
      accountsHolding(account),
      whatsappDeviceFake(),
      clock,
    ).execute(
      new RecordWhatsappStateCommand({
        hostId: testId('host-1'),
        report: { type: 'whatsapp.state', state: 'pairing' },
      }),
    );
    expect(account.updatedAt).toEqual(NOW.toDate());
  });

  it('is when it was asked to pair again', () => {
    const account = linked();
    account.repair(undefined, NOW.toDate());
    expect(account).toMatchObject({ status: 'pairing', updatedAt: NOW.toDate() });
  });

  it('is when another bot was chosen to answer there', async () => {
    const account = linked();
    await new UpdateWhatsappAccountCommandHandler(accountsHolding(account), bots, clock).execute(
      new UpdateWhatsappAccountCommand({
        scope,
        accountId: account.id,
        answeringBotId: testId('bot-2'),
      }),
    );
    expect(account).toMatchObject({ answeringBotId: 'bot-2', updatedAt: NOW.toDate() });
  });

  it('is what an owner’s code is judged by', async () => {
    const account = linked();
    account.report({ state: 'connected', phone: '34600111222@s.whatsapp.net' }, BEFORE);
    const named = account.nameOwner(OWNER, BEFORE);
    if (!named) throw new Error('the owner was refused');
    const confirmAt = (at: Time) =>
      new ConfirmWhatsappOwnerCommandHandler(accountsHolding(account), new FakeClock(at)).execute(
        new ConfirmWhatsappOwnerCommand({ scope, accountId: account.id, code: named.code }),
      );

    await expect(confirmAt(Time.fromDate(named.expiresAt))).rejects.toMatchObject({
      code: 'WHATSAPP_011',
    });
    await expect(confirmAt(NOW)).resolves.toBe(account.id);
    expect(account).toMatchObject({ ownerPhone: OWNER, updatedAt: NOW.toDate() });
  });

  it('is when the owner said "It’s me": a move from before then holds them no more', async () => {
    const account = owned();
    const movedAt = NOW.subtract(Duration.minutes(1)).toDate();
    expect(account.ownerMoved([{ phone: OWNER, at: movedAt }])).toBe(true);

    await new TrustWhatsappOwnerCommandHandler(accountsHolding(account), clock).execute(
      new TrustWhatsappOwnerCommand({ scope, accountId: account.id }),
    );

    expect(account.isOwnerHeld).toBe(false);
    const justBefore = NOW.subtract(Duration.milliseconds(1)).toDate();
    expect(account.ownerMoved([{ phone: OWNER, at: justBefore }])).toBe(false);
  });
});

describe('the date of an allowed chat’s change', () => {
  const allowed = (account: WhatsappAccountEntity) =>
    WhatsappChatGrantEntity.allow({
      organizationId: testId('org-1'),
      accountId: account.id,
      chatId: MARTA,
      chatKind: 'direct',
      chatName: 'Marta',
      botId: null,
      grantedByBotId: null,
    });

  it('is when a bot was chosen for it, from Settings or by allowing it again', async () => {
    const account = owned();
    const [updated, again] = [allowed(account), allowed(account)];
    const chats = new WhatsappChatResolver(
      accountsHolding(account),
      whatsappMessageRepositoryFake({ findChats: async () => [] }),
    );
    const grants = whatsappChatGrantRepositoryFake({
      findById: async () => Some(updated),
      findByChat: async () => Some(again),
      save: async () => undefined,
    });

    await new UpdateWhatsappChatGrantCommandHandler(chats, grants, bots, clock).execute(
      new UpdateWhatsappChatGrantCommand({
        scope,
        accountId: account.id,
        grantId: updated.id,
        botId: testId('bot-2'),
      }),
    );
    await new AllowWhatsappChatCommandHandler(chats, grants, bots, clock).execute(
      new AllowWhatsappChatCommand({
        scope,
        accountId: account.id,
        chat: '+34600333444',
        botId: testId('bot-2'),
        grantedByBotId: null,
      }),
    );

    const answered = { botId: 'bot-2', updatedAt: NOW.toDate() };
    expect(updated).toMatchObject(answered);
    expect(again).toMatchObject(answered);
  });

  it('is when the person wrote again after a stop', () => {
    const grant = allowed(owned());
    grant.stop(BEFORE);
    expect(grant.resume(NOW.toDate())).toBe(true);
    expect(grant.updatedAt).toEqual(NOW.toDate());
  });
});
