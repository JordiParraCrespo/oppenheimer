import { describe, expect, it } from 'vitest';
import { analyticsSearchSchema, CUSTOM_MAX_DAYS, daysOf } from '../lib/analytics-search';
import { toolNameOf } from '../lib/analytics-view';

// A range ends today and counts today: "7 days" is today and the six before.
describe('daysOf', () => {
  it('ends on today, both ends included', () => {
    expect(daysOf('d7', '2026-12-04')).toEqual({ from: '2026-11-28', to: '2026-12-04' });
    expect(daysOf('today', '2026-12-04')).toEqual({ from: '2026-12-04', to: '2026-12-04' });
  });

  // Yesterday is one whole day, the one before today, not today and yesterday.
  it('reads yesterday as the single day before today', () => {
    expect(daysOf('yesterday', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-11-30' });
  });
});

// Picked days live in the address; a hand-edited one must still read on
// every tab, whose reads refuse more than 90 days or a backwards period.
describe('analyticsSearchSchema', () => {
  it('keeps picked days, put in order', () => {
    expect(analyticsSearchSchema.parse({ from: '2026-12-09', to: '2026-12-01' })).toMatchObject({
      from: '2026-12-01',
      to: '2026-12-09',
    });
  });

  it('keeps the last days of a period too long for every tab', () => {
    const { from, to } = analyticsSearchSchema.parse({ from: '2026-01-01', to: '2026-12-31' });
    expect(to).toBe('2026-12-31');
    expect(from).toBe('2026-10-03');
    expect(CUSTOM_MAX_DAYS).toBe(90);
  });

  it('keeps a period of exactly the longest whole, and cuts one a day longer', () => {
    const longest = { from: '2026-01-02', to: '2026-04-01' };
    expect(analyticsSearchSchema.parse(longest)).toMatchObject(longest);
    expect(analyticsSearchSchema.parse({ from: '2026-01-01', to: '2026-04-01' })).toMatchObject(
      longest,
    );
  });

  it('drops one end without the other, and a day that is not one', () => {
    expect(analyticsSearchSchema.parse({ from: '2026-12-01' })).toMatchObject({
      from: undefined,
      to: undefined,
    });
    expect(analyticsSearchSchema.parse({ from: '2026-02-30', to: '2026-03-02' })).toMatchObject({
      from: undefined,
      to: undefined,
    });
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
