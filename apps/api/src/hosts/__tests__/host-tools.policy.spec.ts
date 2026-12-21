import { describe, expect, it } from 'vitest';
import { HostMapper } from '../host.mapper';

const mapper = new HostMapper();
const probedToolsOf = (capabilities: unknown) => mapper.toProbedTools(capabilities);
const installedToolsOf = (capabilities: unknown) => mapper.toInstalledTools(capabilities);

/**
 * What a host's `capabilities` say was probed and found. Null is "no
 * inventory yet", which the cloud and launch checks read as "not ruled out";
 * an empty list is "probed, nothing there", which rules every agent out.
 * Folding one into the other is the regression these cases catch.
 */
describe('probedToolsOf and installedToolsOf', () => {
  it.each([
    ['no capabilities', undefined],
    ['a null column', null],
    ['a string', 'claude'],
    ['a number', 42],
    ['a boolean', true],
    ['capabilities without tools', { hostname: 'optimus' }],
    ['tools set to null', { tools: null }],
    ['tools as an object', { tools: { name: 'claude', path: '/bin/claude' } }],
    ['tools as a string', { tools: 'claude' }],
    ['an array for capabilities', [{ name: 'claude', path: '/bin/claude' }]],
  ])('answers null, not an empty list, for %s', (_, capabilities) => {
    expect(probedToolsOf(capabilities)).toBeNull();
    expect(installedToolsOf(capabilities)).toBeNull();
  });

  it('answers an empty list for an inventory that probed nothing', () => {
    expect(probedToolsOf({ tools: [] })).toEqual([]);
    expect(installedToolsOf({ tools: [] })).toEqual([]);
  });

  it('answers an empty installed list when every probe missed, keeping what was probed', () => {
    const capabilities = { tools: [{ name: 'claude' }, { name: 'codex', path: '' }] };
    expect(probedToolsOf(capabilities)).toEqual(['claude', 'codex']);
    expect(installedToolsOf(capabilities)).toEqual([]);
  });

  it('keeps the inventory’s order and its duplicates', () => {
    const capabilities = {
      tools: [
        { name: 'tmux', path: '/usr/bin/tmux' },
        { name: 'git', path: '/usr/bin/git' },
        { name: 'claude', path: '/opt/claude' },
        { name: 'git', path: '/usr/local/bin/git' },
      ],
    };
    expect(probedToolsOf(capabilities)).toEqual(['tmux', 'git', 'claude', 'git']);
    expect(installedToolsOf(capabilities)).toEqual(['tmux', 'git', 'claude', 'git']);
  });

  it('skips a malformed entry and reads the ones around it', () => {
    const capabilities = {
      tools: [
        null,
        'claude',
        7,
        ['codex', '/bin/codex'],
        {},
        { name: 3, path: '/bin/three' },
        { name: null, path: '/bin/null' },
        { path: '/bin/nameless' },
        { name: 'git', path: '/usr/bin/git' },
        { name: 'tmux', path: 5 },
        { name: 'codex', path: null },
        { name: 'claude', path: '' },
        { name: 'node', version: '22.1.0' },
        { name: '', path: '/bin/blank' },
      ],
    };
    expect(probedToolsOf(capabilities)).toEqual(['git', 'tmux', 'codex', 'claude', 'node', '']);
    expect(installedToolsOf(capabilities)).toEqual(['git', '']);
  });

  it('reads tools beside the rest of the facts, whatever else the inventory holds', () => {
    const capabilities = {
      hostname: 'optimus',
      claudeAccount: 'jordi@example.com',
      diskFreeBytes: 1024,
      tools: [{ name: 'claude', path: '/opt/claude', version: '2.0.1' }],
    };
    expect(probedToolsOf(capabilities)).toEqual(['claude']);
    expect(installedToolsOf(capabilities)).toEqual(['claude']);
  });

  it('answers a fresh list each call, so a caller that edits it changes nothing stored', () => {
    const tools = [{ name: 'claude', path: '/opt/claude' }];
    const first = probedToolsOf({ tools });
    first?.push('codex');
    expect(probedToolsOf({ tools })).toEqual(['claude']);
    expect(installedToolsOf({ tools })).not.toBe(installedToolsOf({ tools }));
  });
});
