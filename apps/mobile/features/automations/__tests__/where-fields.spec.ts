import { AutomationEntity } from '@oppenheimer/frontend-consumer';
import { createInstance } from 'i18next';
import { describe, expect, it } from 'vitest';
import { whereFields } from '../lib/where-fields';

/**
 * Where an automation runs, as its page lists it. What breaks if it drifts:
 * a host line with no name while the hosts load, a repository line for one
 * that clones none, or the agent missing.
 */
describe('where an automation runs, on the phone', () => {
  // i18next's own language that answers every key with the key.
  const i18n = createInstance({ lng: 'cimode', initAsync: false });
  void i18n.init();
  const { t } = i18n;
  const at = new Date('2026-10-01T09:00:00Z');
  const automation = (repositories: string[]) =>
    new AutomationEntity(
      'a-1',
      'p-1',
      'Nightly audit',
      true,
      'active',
      null,
      null,
      null,
      {
        id: 'r-1',
        number: 1,
        place: 'host',
        hostId: 'h-1',
        agent: 'claude-code',
        model: null,
        permission: 'auto',
        effort: null,
        prompt: 'Audit the dependencies',
        repositories: repositories.map((fullName) => ({
          installationId: 'inst-1',
          githubRepoId: fullName,
          fullName,
        })),
        createdAt: at,
      },
      [],
      null,
      null,
      1,
      0,
      [],
      at,
      at,
    );

  it('names the repositories by their short name, the host once known, and the agent', () => {
    const fields = whereFields(automation(['acme/xrp-mobile', 'acme/docs']), 'optimus', t);
    expect(fields.map((field) => field.label)).toEqual([
      'automations.editor.repositories',
      'automations.editor.host',
      'automations.editor.agent',
    ]);
    expect(fields[0]?.value).toBe('xrp-mobile, docs');
    expect(fields[2]?.value).toMatch(/^Claude Code · /);
  });

  it('leaves out a host not read yet and repositories it does not clone', () => {
    expect(whereFields(automation([]), null, t).map((field) => field.label)).toEqual([
      'automations.editor.agent',
    ]);
  });
});
