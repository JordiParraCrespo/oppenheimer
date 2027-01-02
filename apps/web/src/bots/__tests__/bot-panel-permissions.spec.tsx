import type { BotPermissionsEntity, BotToolSetting } from '@oppenheimer/frontend-consumer';
import { botEntity, botPermissionsEntity } from '@oppenheimer/frontend-consumer/testing';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotPanelPermissions } from '../screens/bot-chat/bot-chat-pane/bot-activity-panel/bot-panel-permissions/bot-panel-permissions';

/**
 * What a bot may do, changed in its panel. What breaks this: one of the three
 * choices lit over tools that differ, a tool that still asks hidden behind
 * Allow, a choice that failed drawn as made, a rule's words lost when it was
 * refused, or an Allow offered for what is decided call by call.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key} ${Object.values(values).join(' ')}` : key,
    i18n: { resolvedLanguage: 'en' },
  }),
}));

const P = 'bots.settings.permissions';
const tool = (over: Partial<BotToolSetting>): BotToolSetting => ({
  name: 'comment',
  group: 'github',
  description: '',
  asks: true,
  perCallOnly: false,
  decision: 'ask',
  set: null,
  ...over,
});
const refused = () => Object.assign(new Error('down'), { status: 500 });

let view: BotPermissionsEntity;
const repository = {
  findPermissions: vi.fn(async () => view),
  setToolDecision: vi.fn(async () => view),
  setToolGroupDecision: vi.fn(async () => view),
  addPermissionRule: vi.fn(async () => view),
  removePermissionRule: vi.fn(async () => undefined),
  update: vi.fn(),
};
const app = kernelResolving((token) =>
  token === 'BotsRepository' ? repository : { capture: () => undefined },
);
let queryClient: QueryClient;
const draw = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <BotPanelPermissions bot={botEntity({ id: 'bot-1' })} />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
const group = () => screen.findByRole('group', { name: `${P}.decisionFor ${P}.groups.github` });
const lit = (within_: HTMLElement) =>
  within(within_)
    .getAllByRole('button')
    .filter((button) => button.getAttribute('aria-pressed') === 'true')
    .map((button) => button.textContent);

beforeEach(() => {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  view = botPermissionsEntity([tool({})]);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.clearAllMocks();
});

describe('BotPanelPermissions', () => {
  it('changes the level, and says when it could not', async () => {
    repository.update.mockRejectedValueOnce(refused());
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.panel.levels.full' }));
    await waitFor(() =>
      expect(repository.update).toHaveBeenCalledWith('bot-1', { permission: 'full' }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain('bots.chat.saveFailed');
  });

  it('shows a choice while it is saved, and takes it back when it failed', async () => {
    let refuse = () => {};
    repository.setToolGroupDecision.mockImplementationOnce(
      () =>
        new Promise((_, no) => {
          refuse = () => no(refused());
        }),
    );
    draw();
    const github = await group();
    expect(lit(github)).toEqual([`${P}.decisions.ask`]);
    fireEvent.click(within(github).getByRole('button', { name: `${P}.decisions.off` }));
    await waitFor(() => expect(lit(github)).toEqual([`${P}.decisions.off`]));
    expect(repository.setToolGroupDecision).toHaveBeenCalledWith('bot-1', 'github', 'off');
    refuse();
    expect((await screen.findByRole('alert')).textContent).toContain(`${P}.saveFailed`);
    expect(lit(github)).toEqual([`${P}.decisions.ask`]);
  });

  it('lights none of the three over tools that differ, and says so', async () => {
    view = botPermissionsEntity([tool({}), tool({ name: 'review', decision: 'off', set: 'off' })]);
    draw();
    expect(lit(await group())).toEqual([]);
    expect(screen.getByText('bots.chat.panel.toolByTool')).toBeTruthy();
  });

  it('counts what still asks though the group is on Allow', async () => {
    const tools = [
      tool({ decision: 'allow', set: 'allow' }),
      tool({ name: 'merge', perCallOnly: true }),
    ];
    view = botPermissionsEntity(tools, { choices: [{ group: 'github', decision: 'allow' }] });
    draw();
    expect(lit(await group())).toEqual([`${P}.decisions.allow`]);
    expect(screen.getByText('bots.chat.panel.stillAsking 1')).toBeTruthy();
  });

  it('sets one tool of a group, never on Allow where each call is decided', async () => {
    view = botPermissionsEntity([tool({ name: 'merge', perCallOnly: true, set: 'ask' })]);
    draw();
    fireEvent.click(await screen.findByRole('button', { name: `${P}.groups.github` }));
    fireEvent.click(screen.getByRole('button', { name: `${P}.decisionFor merge` }));
    const allow = await screen.findByRole('menuitemradio', { name: /decisions\.allow/ });
    expect(allow.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: `${P}.decisions.off` }));
    await waitFor(() =>
      expect(repository.setToolDecision).toHaveBeenCalledWith('bot-1', 'merge', 'off'),
    );
  });

  it('hands a group back to its default only where a tool was set', async () => {
    draw();
    fireEvent.click(await screen.findByRole('button', { name: `${P}.groups.github` }));
    expect(screen.queryByRole('button', { name: 'bots.chat.panel.toolsDefault' })).toBeNull();
    view = botPermissionsEntity([tool({ set: 'ask' })]);
    await queryClient.invalidateQueries();
    fireEvent.click(await screen.findByRole('button', { name: 'bots.chat.panel.toolsDefault' }));
    await waitFor(() =>
      expect(repository.setToolGroupDecision).toHaveBeenCalledWith('bot-1', 'github', 'default'),
    );
  });

  it('adds a rule, keeping its words when it was refused', async () => {
    repository.addPermissionRule.mockRejectedValueOnce(refused());
    draw();
    const row = await screen.findByRole('button', { name: 'bots.chat.panel.addRule' });
    fireEvent.click(row);
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.panel.ruleKinds.allow' }));
    const words = screen.getByRole('textbox', { name: `${P}.rules.allow.title` });
    fireEvent.change(words, { target: { value: '  it is a draft ' } });
    fireEvent.click(screen.getByRole('button', { name: `${P}.rules.add` }));
    expect((await screen.findByRole('alert')).textContent).toContain(`${P}.saveFailed`);
    expect((words as HTMLInputElement).value).toBe('  it is a draft ');
    fireEvent.click(screen.getByRole('button', { name: `${P}.rules.add` }));
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(repository.addPermissionRule).toHaveBeenLastCalledWith(
      'bot-1',
      'allow',
      'it is a draft',
    );
    expect(document.activeElement).toBe(row);
  });

  it('removes a rule, the asking ones first in the list', async () => {
    const createdAt = new Date();
    view = botPermissionsEntity([tool({})], {
      rules: [
        { id: 'r1', effect: 'allow', text: 'docs', createdAt },
        { id: 'r2', effect: 'ask', text: 'payments', createdAt },
      ],
    });
    draw();
    const rows = await screen.findAllByRole('button', { name: /rules\.(ask|allow)\.title/ });
    expect(rows.map((row) => row.textContent)).toEqual([
      `${P}.rules.ask.titlepayments`,
      `${P}.rules.allow.titledocs`,
    ]);
    fireEvent.click(rows[0] as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.panel.removeRule' }));
    await waitFor(() =>
      expect(repository.removePermissionRule).toHaveBeenCalledWith('bot-1', 'r2'),
    );
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'bots.chat.panel.addRule' }),
      ),
    );
  });
});
