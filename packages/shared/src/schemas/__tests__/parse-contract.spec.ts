import { describe, expect, it } from 'vitest';
import {
  createAccessGrantSchema,
  createAutomationSchema,
  createUserSchema,
  putInboxMarkSchema,
  updateAutomationSchema,
  updateOrganizationSchema,
  updateUserSchema,
} from '../index';

// What callers already send. Zod's own formats and `partial()` change what they
// accept or fill in between releases; a request taken before an upgrade must
// read the same after it.

const AUTOMATION = {
  projectId: '11111111-1111-4111-8111-111111111111',
  repositories: [{ installationId: '11111111-1111-4111-8111-111111111111', githubRepoId: 7 }],
  hostId: '11111111-1111-4111-8111-111111111111',
  name: 'Nightly',
  triggers: [
    { source: 'schedule', frequency: 'daily', hour: 9, minute: 0, timezone: 'Europe/Madrid' },
  ],
  prompt: 'Check the build',
  agent: 'claude-code',
};

describe('a PATCH body', () => {
  it('leaves an absent field absent instead of filling in the default a POST takes', () => {
    expect(updateAutomationSchema.parse({ version: 3 })).toEqual({ version: 3 });
    expect(updateAutomationSchema.parse({ version: 3, name: 'Weekly' })).toEqual({
      version: 3,
      name: 'Weekly',
    });
    expect(Object.keys(updateUserSchema.parse({ firstName: 'Ada' }))).toEqual(['firstName']);
  });

  it('keeps the defaults on the POST', () => {
    const { active, launch, place } = createAutomationSchema.parse(AUTOMATION);
    expect({ active, launch, place }).toEqual({
      active: true,
      launch: { permission: 'auto' },
      place: 'host',
    });
    expect(
      createUserSchema.parse({ email: 'ada@example.com', firstName: 'Ada', lastName: 'L' }).role,
    ).toBe('user');
  });

  it('drops the field an automation is not updated by', () => {
    expect(updateAutomationSchema.parse({ version: 3, active: false })).toEqual({ version: 3 });
  });
});

describe('the formats', () => {
  const grant = (fields: object) =>
    createAccessGrantSchema.safeParse({
      principalType: 'user',
      principalId: '11111111-1111-4111-8111-111111111111',
      resourceType: 'Project',
      ...fields,
    });

  it('reads any uuid Postgres stores, whatever its version and variant', () => {
    expect(grant({ principalId: '11111111-1111-1111-1111-111111111111' }).success).toBe(true);
    expect(grant({ principalId: '11111111-1111-1111-1111-11111111111' }).success).toBe(false);
  });

  it('reads an instant without seconds, and refuses a day that does not exist', () => {
    expect(grant({ expiresAt: '2026-01-01T09:00Z' }).success).toBe(true);
    expect(grant({ expiresAt: '2026-02-30T09:00:00Z' }).success).toBe(false);
    expect(grant({ expiresAt: '2026-01-01T09:00:00+02:00' }).success).toBe(false);
  });

  it('reads an offset with or without its colon', () => {
    const until = (value: string) =>
      putInboxMarkSchema.safeParse({ mark: 'snoozed', until: value });
    expect(until('2026-01-01T09:00:00+02:00').success).toBe(true);
    expect(until('2026-01-01T09:00:00+0200').success).toBe(true);
    expect(until('2026-01-01').success).toBe(false);
  });

  it('keeps a URL as it was written', () => {
    expect(updateOrganizationSchema.parse({ logo: 'https://Example.com' }).logo).toBe(
      'https://Example.com',
    );
    expect(updateOrganizationSchema.parse({ logo: ' https://example.com ' }).logo).toBe(
      ' https://example.com ',
    );
    expect(updateOrganizationSchema.safeParse({ logo: 'example.com' }).success).toBe(false);
  });
});
