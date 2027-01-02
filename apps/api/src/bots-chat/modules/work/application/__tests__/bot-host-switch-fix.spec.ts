import { emptyScope } from '@oppenheimer/backend-authz';
import type { BotTurnOrigin, HostId, Scope, SessionId } from '@oppenheimer/shared';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../../__tests__/ids.spec-support';
import { commandBusFake, queryBusFake } from '../../../../../__tests__/nest-fakes.spec-support';
import { botToolboxOver } from '../../../../__tests__/bot-toolbox.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { raisedCard } from '../../../../application/tools/bot-tool.factory';
import {
  type BotPermissions,
  NO_PERMISSIONS,
} from '../../../../domain/approvals/bot-tool-permission.policy';
import { causeOf } from '../../../../domain/messages/bot-step-cause.policy';
import {
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import { BotBrowserToolsFactory } from '../hosts/bot-browser-tools.factory';
import { BotComputerToolsFactory } from '../hosts/bot-computer-tools.factory';
import { BotHostCommandToolsFactory } from '../hosts/bot-host-command-tools.factory';
import { BotHostSettingsToolsFactory } from '../hosts/bot-host-settings-tools.factory';
import { BotHostTargetResolver } from '../hosts/bot-host-target.resolver';
import { BotTerminalToolsFactory } from '../sessions/bot-terminal-tools.factory';

/**
 * A call the host refused over one of its switches puts the card that turns
 * the switch on in front of the owner, through the real toolbox and the real
 * host tools: the owner is asked whether or not the model thinks to.
 */
const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');
const SESSION = '3f0d9e2c-6a4b-4e9a-9c3d-7b1e5a2f8c40';

/** The host's standing yes for its screen and programs, so the call itself runs. */
const ALLOWED: BotPermissions = {
  ...NO_PERMISSIONS,
  decisions: new Map(
    ['use_computer', 'use_browser', 'run_command', 'type_in_terminal'].map((tool) => [
      tool,
      'allow' as const,
    ]),
  ),
};

function setup(
  code: string,
  options: {
    permission?: BotToolContext['permission'];
    permissions?: BotPermissions;
    origin?: BotTurnOrigin;
    granted?: readonly Scope[] | null;
    held?: readonly Scope[];
    waiting?: string;
    conversationId?: string;
  } = {},
) {
  const request = vi.fn(async () =>
    options.waiting
      ? { status: 'waiting' as const, summary: options.waiting }
      : { status: 'requested' as const, approvalId: 'a-1' },
  );
  const granted = options.granted ?? null;
  const context: BotToolContext = {
    owner: emptyScope(testId('owner-1'), testId('org-1')),
    organizationId: testId('org-1'),
    botId: testId('bot-1'),
    conversationId: options.conversationId ?? 'bot-1',
    turnId: 'turn-1',
    homeHostId: HOST,
    timeZone: 'Europe/Madrid',
    permission: options.permission ?? 'auto',
    permissions: options.permissions ?? ALLOWED,
    budget: new BotTurnBudget(),
    clock: CALL_CLOCK,
    origin: options.origin ?? 'message',
    lane: 'owner',
    credentialScopes: granted,
    seesImages: true,
    approvals: { request },
  };
  const commands = commandBusFake(
    vi.fn().mockResolvedValue({ kind: 'failed', code, detail: 'off' }),
  );
  const hosts = new BotHostTargetResolver(
    queryBusFake(
      vi.fn(async (query: { hostId?: HostId; sessionId?: SessionId }) => {
        if (query.sessionId === SESSION) return { hostId: HOST };
        if (query.hostId === HOST) return { host: { name: 'pop-os' } };
        throw new Error('not found');
      }),
    ),
  );
  const toolbox = botToolboxOver(
    new BotComputerToolsFactory(commands, hosts),
    new BotBrowserToolsFactory(commands, hosts),
    new BotHostCommandToolsFactory(commands, hosts),
    new BotTerminalToolsFactory(commands, hosts),
    new BotHostSettingsToolsFactory(commands, hosts),
  );
  const held = async () => new Set<Scope>(options.held ?? ['sessions:read', 'sessions:write']);
  const run = async (tools: ReturnType<typeof toolbox.tools>, name: string, input: unknown) => {
    const tool = tools.find((candidate) => candidate.name === name);
    if (!tool) throw new Error(`no ${name}`);
    return tool.run(input, { signal: new AbortController().signal });
  };
  return {
    request,
    call: (name: string, input: unknown) => run(toolbox.tools(context, granted, held), name, input),
    childCall: (name: string, input: unknown) =>
      run(toolbox.readOnlyTools(context, granted, held), name, input),
  };
}

const LOOK = { action: 'screenshot' };

describe('a call refused over a host’s switch', () => {
  it.each([
    ['COMPUTER_001', 'use_computer', LOOK, { computer: 'on' }],
    ['BROWSER_001', 'use_browser', { action: 'open', url: 'https://acme.test' }, { browser: 'on' }],
    [
      'EXEC_001',
      'run_command',
      { argv: ['python3', 'x.py'] },
      { exec_mode: 'allowlist', exec_allow: ['python3'] },
    ],
    ['EXEC_002', 'run_command', { argv: ['/usr/bin/jq', '.'] }, { exec_allow: ['/usr/bin/jq'] }],
    ['EXEC_006', 'type_in_terminal', { session_id: SESSION, text: 'ls' }, { exec_mode: 'full' }],
  ] as const)(
    '%s asks for the narrowest change that lets it through',
    async (code, tool, input, change) => {
      const { call, request } = setup(code);
      const result = await call(tool, input);
      expect(request).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          tool: 'set_host_settings',
          input: { ...change, host_id: HOST },
          perCallOnly: true,
          because: causeOf('hostRefused', { host: 'pop-os', because: causeOf(code) }),
        }),
      );
      expect(result.content).toContain(code);
      expect(result.content).toContain('already being asked to fix this');
      expect(raisedCard(result)).toBe(true);
      // The person's chat marks the call failed, whichever host tool it was.
      expect(stepOutcomeOfData(result.data?.[STEP_OUTCOME_DATA_KEY])).toMatchObject({
        kind: 'failed',
        reason: expect.stringMatching(/^pop-os refused: (?!off$)./),
      });
    },
  );

  // What breaks this: a routine or the report of an approved call, neither
  // offered `set_host_settings`, ending on a refusal nobody can act on.
  it('asks on a turn that is not offered the change, under Full access too', async () => {
    const { call, request } = setup('COMPUTER_001', { permission: 'full', origin: 'approval' });
    await call('use_computer', LOOK);
    expect(request).toHaveBeenCalledOnce();
  });

  // Full access raises no card on the owner's own turn: the bot turns it on itself.
  it('leaves the change to the bot where it would run at once', async () => {
    const { call, request } = setup('COMPUTER_001', { permission: 'full' });
    const { content } = await call('use_computer', LOOK);
    expect(request).not.toHaveBeenCalled();
    expect(content).toContain('set_host_settings');
  });

  it('asks nothing for a token’s turn, a tool turned Off, or a role that does not cover it', async () => {
    const off = new Map([...ALLOWED.decisions, ['set_host_settings', 'off' as const]]);
    for (const options of [
      { granted: ['sessions:write'] as const },
      { permissions: { ...ALLOWED, decisions: off } },
    ]) {
      const { call, request } = setup('COMPUTER_001', options);
      expect((await call('use_computer', LOOK)).content).toContain('COMPUTER_001');
      expect(request).not.toHaveBeenCalled();
    }
    const reader = setup('EXEC_006', { held: ['sessions:read'] });
    await reader.call('read_terminal', { session_id: SESSION });
    expect(reader.request).not.toHaveBeenCalled();
  });

  it('asks nothing for a refusal no switch fixes, nor to allow a pattern of programs', async () => {
    for (const [code, tool, input] of [
      ['COMPUTER_002', 'use_computer', LOOK],
      ['EXEC_002', 'run_command', { argv: ['/usr/bin/*'] }],
      ['EXEC_002', 'run_command', { argv: ['./run.sh'] }],
    ] as const) {
      const { call, request } = setup(code);
      await call(tool, input);
      expect(request).not.toHaveBeenCalled();
    }
  });

  it('raises no card from a delegate child', async () => {
    const { childCall, request } = setup('EXEC_006');
    await childCall('read_terminal', { session_id: SESSION });
    expect(request).not.toHaveBeenCalled();
  });

  // What breaks this: promising on Telegram to carry on, when the turn a yes
  // gives runs in the console's chat and never saw the request.
  it('asks to be asked again when the request came from a channel', async () => {
    const { call, request } = setup('COMPUTER_001', { conversationId: 'telegram-1' });
    expect((await call('use_computer', LOOK)).content).toContain('ask you again here');
    expect(request).toHaveBeenCalledOnce();
  });

  it('says it waits when another card is already up', async () => {
    const { call } = setup('COMPUTER_001', { waiting: 'Send the mail' });
    expect((await call('use_computer', LOOK)).content).toContain('("Send the mail")');
  });
});
