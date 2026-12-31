import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  hostFactsSchema as wireHostFactsSchema,
  promptTextSchema as wirePromptSchema,
} from '../protocol/primitives.js';
import {
  hostFactsSchema as dtoHostFactsSchema,
  promptSchema as dtoPromptSchema,
  FIELD_BOUNDS,
  HOST_FACT_MAX_CHARS,
  promptByteLength,
} from '../schemas/primitives.js';

/**
 * The wire carries what a DTO carries: `hello` and `heartbeat` hold the facts
 * `POST /hosts/register` takes, and `session.create` the prompt the composer
 * sent. The wire's schemas are built from the DTO's; a field the two take
 * differently would refuse on the link a host that registered.
 */

/**
 * A literal sample of what `apps/runner/internal/host/domain/facts.go` marshals.
 * Copied from the struct's json tags rather than written to suit the schema — the
 * register body is the runner's to define, and this is the artefact both schemas
 * must accept. It is an example, not a field census: the struct's fields are
 * pinned against the emitted schema by the runner's `TestHostFactsMatchesTheSchema`
 * (`apps/runner/internal/link/protocol_test.go`).
 */
const runnerFactsJson = `{
  "platform": "macos",
  "osVersion": "15.3.1",
  "arch": "arm64",
  "hostname": "jordis-mbp",
  "user": "jordi",
  "home": "/Users/jordi",
  "root": false,
  "tools": [
    { "name": "git", "path": "/usr/bin/git", "version": "2.45.0", "required": true },
    { "name": "tmux", "path": "/opt/homebrew/bin/tmux", "version": "3.5a", "required": true },
    { "name": "claude", "required": false }
  ],
  "workspacePath": "/Users/jordi/oppenheimer-ai",
  "diskFreeBytes": 120000000000,
  "cpus": 12,
  "runnerVersion": "0.4.1",
  "osName": "macOS 15.3.1",
  "kernelVersion": "24.3.0",
  "cpuModel": "Apple M3 Max",
  "memoryTotalBytes": 68719476736,
  "diskTotalBytes": 1000000000000,
  "virtualization": "none",
  "timezone": "Europe/Madrid",
  "bootedAt": "2026-09-20T08:14:03Z",
  "serviceManager": "launchd",
  "claudeAccount": "ana@example.com"
}`;

const validFacts = JSON.parse(runnerFactsJson);

const invalidFacts: [string, unknown][] = [
  ['the shape no runner ever sent', { hostname: 'h', os: 'darwin', arch: 'arm64', tools: {} }],
  ['a platform outside the runner’s enum', { ...validFacts, platform: 'windows' }],
  ['a missing platform', { ...validFacts, platform: undefined }],
  ['a missing arch', { ...validFacts, arch: undefined }],
  ['a missing root flag', { ...validFacts, root: undefined }],
  ['a root flag that is not a boolean', { ...validFacts, root: 'false' }],
  ['a missing runnerVersion', { ...validFacts, runnerVersion: undefined }],
  ['a negative diskFreeBytes', { ...validFacts, diskFreeBytes: -1 }],
  ['a fractional diskFreeBytes', { ...validFacts, diskFreeBytes: 1.5 }],
  ['diskFreeBytes as a string', { ...validFacts, diskFreeBytes: '120' }],
  ['a CPU count of zero, which Go omits rather than sends', { ...validFacts, cpus: 0 }],
  ['a fractional CPU count', { ...validFacts, cpus: 1.5 }],
  ['a boot time that is not a timestamp', { ...validFacts, bootedAt: 'last tuesday' }],
  ['a zero memory total, which Go omits rather than sends', { ...validFacts, memoryTotalBytes: 0 }],
  [
    'an OS name too long to keep',
    { ...validFacts, osName: 'x'.repeat(HOST_FACT_MAX_CHARS.osName + 1) },
  ],
  [
    'a kernel version too long to keep',
    { ...validFacts, kernelVersion: 'x'.repeat(HOST_FACT_MAX_CHARS.kernelVersion + 1) },
  ],
  ['a tool with no name', { ...validFacts, tools: [{ path: '/usr/bin/git', required: true }] }],
  ['a tool with no required flag', { ...validFacts, tools: [{ name: 'git' }] }],
  ['tools as the old version map', { ...validFacts, tools: { git: '2.45.0' } }],
];

describe('hostFactsSchema agrees between registration and the link', () => {
  it('both accept what the runner actually marshals', () => {
    expect(dtoHostFactsSchema.safeParse(validFacts).success).toBe(true);
    expect(wireHostFactsSchema.safeParse(validFacts).success).toBe(true);
  });

  it('both accept a nil Go slice, which marshals as null not []', () => {
    const nilTools = { ...validFacts, tools: null };
    expect(dtoHostFactsSchema.parse(nilTools).tools).toEqual([]);
    expect(wireHostFactsSchema.parse(nilTools).tools).toEqual([]);
  });

  it('both accept the empty strings Go emits for non-omitempty fields', () => {
    const sparse = {
      ...validFacts,
      workspacePath: '',
      hostname: '',
      osVersion: undefined,
      // A runner from before the CPU count, or one that could not read it.
      cpus: undefined,
    };
    expect(dtoHostFactsSchema.safeParse(sparse).success).toBe(true);
    expect(wireHostFactsSchema.safeParse(sparse).success).toBe(true);
  });

  it('keeps every key the runner sends, stripping nothing', () => {
    const parsed = dtoHostFactsSchema.parse(validFacts);
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(validFacts).sort());
    expect(parsed.tools).toHaveLength(3);
    expect(parsed.tools[2]).toEqual({ name: 'claude', required: false });
  });

  it('both parse to the same value', () => {
    expect(dtoHostFactsSchema.parse(validFacts)).toEqual(wireHostFactsSchema.parse(validFacts));
  });

  for (const [label, facts] of invalidFacts) {
    it(`both reject ${label}`, () => {
      expect(dtoHostFactsSchema.safeParse(facts).success).toBe(false);
      expect(wireHostFactsSchema.safeParse(facts).success).toBe(false);
    });
  }

  it('describes exactly the same fields', () => {
    expect(Object.keys(dtoHostFactsSchema.shape).sort()).toEqual(
      Object.keys(wireHostFactsSchema.shape).sort(),
    );
  });
});

/**
 * The prompt bound, on both. It is a **byte** bound
 * (`FIELD_BOUNDS.prompt` says why), and that is the whole point of testing it.
 */
describe('promptSchema agrees between the composer and the link', () => {
  const at = (bytes: number, char = 'a') => char.repeat(bytes);
  // Four bytes each: the case a character bound gets wrong.
  const emoji = (count: number) => '🙂'.repeat(count);

  const accepted: [string, string][] = [
    ['a one-line task', 'fix the wallet list empty state'],
    ['a prompt exactly at the bound', at(FIELD_BOUNDS.prompt.maxBytes)],
    ['multibyte text inside the bound', emoji(FIELD_BOUNDS.prompt.maxBytes / 4)],
  ];

  const refused: [string, string][] = [
    ['an empty prompt', ''],
    ['one byte over', at(FIELD_BOUNDS.prompt.maxBytes + 1)],
    [
      'multibyte text that is short in characters and over in bytes',
      emoji(FIELD_BOUNDS.prompt.maxBytes / 4 + 1),
    ],
  ];

  it.each(accepted)('both accept %s', (_label, value) => {
    expect(dtoPromptSchema.safeParse(value).success).toBe(true);
    expect(wirePromptSchema.safeParse(value).success).toBe(true);
  });

  it.each(refused)('both refuse %s', (_label, value) => {
    expect(dtoPromptSchema.safeParse(value).success).toBe(false);
    expect(wirePromptSchema.safeParse(value).success).toBe(false);
  });

  it('stays inside what one event payload can hold', () => {
    const payload = JSON.stringify({ text: at(FIELD_BOUNDS.prompt.maxBytes) });
    // `SESSION_EVENT_PAYLOAD_MAX_BYTES` in the API is 8 KiB. The prompt is the
    // largest payload the control plane writes, so the headroom is the margin
    // every other entry inherits.
    expect(promptByteLength(payload)).toBeLessThan(8 * 1024);
  });
});

/** A released runner's generated structs carry these patterns; Zod's own move between releases. */
describe('the formats on the link', () => {
  it('keeps the ids of a registered DTO off the DTO itself', () => {
    expect(z.globalRegistry.get(wireHostFactsSchema)?.id).toBe('hostFacts');
    expect(z.globalRegistry.get(dtoHostFactsSchema)?.id).toBeUndefined();
  });

  it('reads an RFC 3339 boot time with or without seconds, and only with the colon', () => {
    const at = (bootedAt: string) => wireHostFactsSchema.safeParse({ ...validFacts, bootedAt });
    expect(at('2026-09-20T08:14:03+02:00').success).toBe(true);
    expect(at('2026-09-20T08:14Z').success).toBe(true);
    expect(at('2026-09-20T08:14:03+0200').success).toBe(false);
  });
});
