import { describe, expect, it } from 'vitest';
import {
  MAX_SESSION_SHARE_PEOPLE,
  putSessionShareSchema,
  setSessionSharePeopleSchema,
} from '../session-share.schema.js';
import { heldAt, limitsHeldBy, listOf, refusedAt } from './refused-at.spec-support.js';

/** A share that types is a shell on somebody's machine: who holds it and for how long is checked here. */
describe('putSessionShareSchema', () => {
  const people = ['ana@example.com'];
  const share = { audience: 'people', access: 'read', people, lifetime: null };

  it('names people on a share for people, and on no other', () => {
    expect(refusedAt(putSessionShareSchema, share)).toEqual([]);
    expect(refusedAt(putSessionShareSchema, { ...share, people: [] })).toEqual(['people']);
    expect(refusedAt(putSessionShareSchema, { ...share, people: undefined })).toEqual(['people']);
    expect(refusedAt(putSessionShareSchema, { ...share, audience: 'link' })).toEqual(['people']);
    expect(
      refusedAt(putSessionShareSchema, { ...share, audience: 'link', people: undefined }),
    ).toEqual([]);
  });

  it('lets only named people write', () => {
    const link = { audience: 'link', access: 'write', lifetime: '1h' };
    expect(refusedAt(putSessionShareSchema, link)).toEqual(['access']);
    expect(refusedAt(putSessionShareSchema, { ...link, access: 'read' })).toEqual([]);
  });

  it('ends a share that writes within a day', () => {
    const writes = { ...share, access: 'write' };
    expect(refusedAt(putSessionShareSchema, { ...writes, lifetime: '24h' })).toEqual([]);
    expect(refusedAt(putSessionShareSchema, { ...writes, lifetime: '7d' })).toEqual(['lifetime']);
    expect(refusedAt(putSessionShareSchema, { ...writes, lifetime: null })).toEqual(['lifetime']);
  });
});

it.each([
  ['a new share', putSessionShareSchema],
  ['a change of who holds it', setSessionSharePeopleSchema],
])('holds %s to its people', (_, schema) => {
  expect(
    limitsHeldBy(schema, (over) => ({
      audience: 'people',
      access: 'read',
      people: listOf(MAX_SESSION_SHARE_PEOPLE + over, (at) => `person-${at}@example.com`),
      lifetime: null,
    })),
  ).toEqual(heldAt('people'));
});
