// @vitest-environment node
import { emptyAutomationDraft, type HostEntity } from '@oppenheimer/frontend-consumer';
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { hostRowsOf } from '../dialogs/automation-editor-dialog/editor-where-step/lib/host-rows';
import { firstGap, whereGap } from '../dialogs/automation-editor-dialog/lib/automation-draft';

const t = ((key: string) => key) as unknown as TFunction;

/** The editor's foot names one thing to do next, in the order the steps ask for it. */
describe('firstGap', () => {
  it('names the first step left open, and nothing once all are done', () => {
    expect(firstGap('prompt', { trigger: false, where: false })).toBe('prompt');
    expect(firstGap(null, { trigger: false, where: false })).toBe('trigger');
    expect(firstGap(null, { trigger: true, where: false })).toBe('where');
    expect(firstGap(null, { trigger: true, where: true })).toBeNull();
  });
});

describe('whereGap', () => {
  it('asks a host run for its host, and a vendor run for none', () => {
    const draft = {
      ...emptyAutomationDraft([], [], undefined),
      projectId: 'p-1',
      repositoryKeys: ['i-1:101'],
    };
    expect(whereGap(draft)).toBe('where');
    expect(whereGap({ ...draft, hostId: 'h-1' })).toBeNull();
    expect(whereGap({ ...draft, place: 'cursor' })).toBeNull();
  });
});

/** A host that cannot start Claude Code's cloud must be off there, and only there. */
describe('hostRowsOf', () => {
  const host = (startsCloud: boolean | null, claudeAccount: string | null, online = true) =>
    ({
      id: 'h-1',
      name: 'mac',
      online,
      summary: 'macOS',
      details: { startsCloud: { 'claude-code': startsCloud }, claudeAccount },
    }) as unknown as HostEntity;
  const row = (of: HostEntity, startsCloud: boolean) => hostRowsOf([of], startsCloud, t)[0];

  it('says what the host is where a run is on it', () => {
    expect(row(host(false, null), false)).toMatchObject({ disabled: false, description: 'macOS' });
  });

  it('says whose account a cloud run goes out on, or why the host cannot start one', () => {
    expect(row(host(true, 'ana@example.com'), true)?.description).toBe('ana@example.com');
    expect(row(host(null, null), true)?.description).toBe('automations.editor.accountUnknown');
    expect(row(host(false, null), true)).toMatchObject({
      disabled: true,
      description: 'automations.editor.cannotStartCloud',
    });
    expect(row(host(false, null, false), true)?.disabled).toBe(false);
  });
});
