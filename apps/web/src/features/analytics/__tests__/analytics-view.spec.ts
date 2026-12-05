import { describe, expect, it } from 'vitest';
import { daysOf } from '../lib/analytics-search';
import { shareOf, toolNameOf } from '../lib/analytics-view';

describe('shareOf', () => {
  it('is 0 of nothing rather than NaN', () => {
    expect(shareOf(0, 0)).toBe(0);
    expect(shareOf(1, 3)).toBe(33);
  });
});

// A range ends today and counts today: "7 days" is today and the six before.
describe('daysOf', () => {
  it('ends on today, both ends included', () => {
    expect(daysOf('d7', '2026-12-04')).toEqual({ from: '2026-11-28', to: '2026-12-04' });
    expect(daysOf('today', '2026-12-04')).toEqual({ from: '2026-12-04', to: '2026-12-04' });
  });
});

// The Tools list shows an MCP tool by its own name beside its server; a tool
// whose own name has `__` in it kept only its first part.
describe('toolNameOf', () => {
  it('strips the MCP prefix and server, and keeps the rest whole', () => {
    expect(toolNameOf('mcp__github__get_pull_request')).toBe('get_pull_request');
    expect(toolNameOf('mcp__db__run__query')).toBe('run__query');
  });

  it('leaves a built-in tool as it is', () => {
    expect(toolNameOf('Bash')).toBe('Bash');
    expect(toolNameOf('my__tool')).toBe('my__tool');
  });
});
