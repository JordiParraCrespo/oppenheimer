import { describe, expect, it } from 'vitest';
import {
  parseWhere,
  repositoriesStatusOf,
  whereChipOptions,
  whereValue,
} from '../dialogs/start-session/lib/start-session';

describe('what the repository chip says of the rest', () => {
  it('says a failed read even while another is pending, so a partial list is never shown as whole', () => {
    const pending = { error: null, isPending: true };
    const done = { error: null, isPending: false };
    expect(repositoriesStatusOf([pending, { error: new Error('502'), isPending: false }])).toBe(
      'failed',
    );
    expect(repositoriesStatusOf([done, pending])).toBe('loading');
    expect(repositoriesStatusOf([done, done])).toBeNull();
  });
});

describe('the place chip', () => {
  const places = [
    { value: 'host', label: 'On a host' },
    { value: 'claude-cloud', label: 'Claude Code cloud' },
    { value: 'cursor', label: 'Cursor', disabled: true },
  ];
  const hosts = [
    { value: 'h-1', label: 'Mac-Studio', description: 'macOS' },
    { value: 'h-2', label: 'Pop-os', description: 'Offline' },
  ];
  const cloudHosts = [
    { value: 'h-1', label: 'Mac-Studio', description: 'me@acme.dev' },
    { value: 'h-2', label: 'Pop-os', disabled: true },
  ];

  it('offers a row per host for each place that needs one, and one row for a place that needs none', () => {
    const rows = whereChipOptions({ places, hosts, cloudHosts });
    expect(rows.map((row) => [row.value, row.label, Boolean(row.disabled)])).toEqual([
      ['host:h-1', 'Mac-Studio', false],
      ['host:h-2', 'Pop-os', false],
      ['claude-cloud:h-1', 'Mac-Studio · Claude Code cloud', false],
      // The host cannot start Claude Code's cloud, and Cursor has no key yet.
      ['claude-cloud:h-2', 'Pop-os · Claude Code cloud', true],
      ['cursor', 'Cursor', true],
    ]);
  });

  it('reads back the place and host a row names, and names none for a stray value', () => {
    expect(parseWhere(whereValue('host', 'h-1'))).toEqual({ place: 'host', hostId: 'h-1' });
    // Cursor's cloud runs with no host, whatever host the draft still holds.
    expect(whereValue('cursor', 'h-1')).toBe('cursor');
    expect(parseWhere('cursor')).toEqual({ place: 'cursor', hostId: null });
    expect(parseWhere('elsewhere:h-1')).toBeNull();
  });
});
