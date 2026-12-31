import {
  isBotId,
  isOrganizationId,
  isProjectId,
  isSessionId,
  isUserId,
} from '../domain/stored-id.policy';

/**
 * What counts as an id in a value we stored ourselves. What breaks this: a
 * guard as strict as a client's schema, which would refuse an old row, or one
 * that takes the empty text for an id and hands it to a `uuid` column.
 */
describe.each([
  ['isUserId', isUserId],
  ['isOrganizationId', isOrganizationId],
  ['isProjectId', isProjectId],
  ['isBotId', isBotId],
  ['isSessionId', isSessionId],
])('%s', (_name, isStored) => {
  it.each([
    ['a uuid', '0b3e2a1c-1111-4c5d-8e6f-70819203b4c5'],
    ['a text that is not a uuid', 'org-1'],
  ])('takes %s', (_case, value) => {
    expect(isStored(value)).toBe(true);
  });

  it.each([
    ['the empty text', ''],
    ['null', null],
    ['a missing value', undefined],
    ['a number', 7],
    ['an object', { id: 'org-1' }],
  ])('refuses %s', (_case, value) => {
    expect(isStored(value)).toBe(false);
  });
});
