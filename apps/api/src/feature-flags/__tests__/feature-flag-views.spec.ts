import { FakeClock, Time } from '@oppenheimer/backend-core';
import { Paginated } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import { FEATURE_FLAG_KEYS, type FlagDefinition } from '@oppenheimer/shared/feature-flags';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { FeatureFlagEntity, type FlagTargeting } from '../domain/feature-flag.entity';
import { FeatureFlagResponseMapper } from '../dtos/feature-flag-response.mapper';
import { FindFeatureFlagQuery } from '../queries/find-feature-flag/find-feature-flag.query';
import { FindFeatureFlagQueryHandler } from '../queries/find-feature-flag/find-feature-flag.query-handler';
import { FindFeatureFlagsQueryHandler } from '../queries/find-feature-flags/find-feature-flags.query-handler';
import { featureFlagRepositoryFake } from './feature-flags-ports.spec-support';

const NOW = new Date('2027-01-01T12:00:00.000Z');

/**
 * Whether a flag is shown as past its expiry: from the UTC day its catalog
 * entry names, as of the instant the flag was read. An `ops` flag never is.
 */
describe('A flag past its expiry', () => {
  const release: FlagDefinition = {
    description: 'A release flag',
    kind: 'release',
    owner: 'platform',
    type: 'boolean',
    defaultValue: true,
    client: false,
    expiresAt: '2027-01-31',
  };
  const expiredAt = (definition: FlagDefinition, at: string) =>
    new FeatureFlagResponseMapper().toFlagResponse(
      'api_token_creation',
      definition,
      undefined,
      new Date(at),
    ).expired;

  it('expires as the day it names begins, in UTC', () => {
    expect(expiredAt(release, '2027-01-30T23:59:59.999Z')).toBe(false);
    expect(expiredAt(release, '2027-01-31T00:00:00.000Z')).toBe(true);
  });

  it('never expires as an ops flag, or with no expiry', () => {
    expect(expiredAt({ ...release, kind: 'ops' }, '2028-01-01T00:00:00.000Z')).toBe(false);
    expect(expiredAt({ ...release, expiresAt: undefined }, '2028-01-01T00:00:00.000Z')).toBe(false);
  });

  it('is dated by when it was read, for one flag and for the list', async () => {
    const flags = featureFlagRepositoryFake({
      findAll: async () => [],
      findOneByKey: async () => None,
    });
    const clock = new FakeClock(Time.fromDate(NOW));

    const one = await new FindFeatureFlagQueryHandler(flags, clock).execute(
      new FindFeatureFlagQuery('api_token_creation'),
    );
    const all = await new FindFeatureFlagsQueryHandler(flags, clock).execute();

    expect(one).toEqual({ key: 'api_token_creation', entity: undefined, readAt: NOW });
    const saved = FeatureFlagEntity.createFor('api_token_creation', true);
    flags.findOneByKey.mockResolvedValue(Some(saved));
    const configured = await new FindFeatureFlagQueryHandler(flags, clock).execute(
      new FindFeatureFlagQuery('api_token_creation'),
    );

    flags.findAll.mockResolvedValue([saved]);
    const listed = await new FindFeatureFlagsQueryHandler(flags, clock).execute();

    expect(configured.entity).toBe(saved);
    expect(listed.filter((view) => view.entity).map((view) => view.entity)).toEqual([saved]);
    expect(all).toEqual(FEATURE_FLAG_KEYS.map((key) => ({ key, entity: undefined, readAt: NOW })));
  });
});

describe('A flag as the console reads it', () => {
  const mapper = new FeatureFlagResponseMapper();

  it('answers all its catalog entry says of a variant flag, and the targeting saved for it', () => {
    const definition: FlagDefinition = {
      description: 'Which picker opens',
      kind: 'experiment',
      owner: 'console',
      type: 'variant',
      variants: ['list', 'grid'],
      defaultValue: 'list',
      client: true,
      bucketBy: 'user',
      expiresAt: '2027-01-31',
    };
    const saved = FeatureFlagEntity.createFor('picker', 'list');
    const targeting: FlagTargeting = {
      enabled: false,
      rules: [
        {
          id: 'rule-1',
          conditions: [{ attribute: 'segment', operator: 'in', values: ['beta'] }],
          serve: { value: 'grid' },
        },
      ],
      fallthrough: { value: 'grid' },
    };
    saved.replaceTargeting(targeting, { actorId: testId('user-1') }, NOW);

    expect(mapper.toFlagResponse('picker', definition, saved, NOW)).toEqual({
      key: 'picker',
      ...definition,
      expired: false,
      config: { ...targeting, updatedBy: 'user-1', updatedAt: NOW.toISOString() },
    });
  });

  it('answers a boolean flag nobody targeted with no variants, no expiry and no targeting', () => {
    const definition: FlagDefinition = {
      description: 'A kill switch',
      kind: 'ops',
      owner: 'platform',
      type: 'boolean',
      defaultValue: true,
      client: false,
    };

    expect(mapper.toFlagResponse('switch', definition, undefined, NOW)).toEqual({
      key: 'switch',
      ...definition,
      variants: [],
      bucketBy: 'organization',
      expiresAt: null,
      expired: false,
      config: null,
    });
  });

  it('says what a split buckets by, also when its catalog entry names nothing', () => {
    const flag: FlagDefinition = {
      description: 'A kill switch',
      kind: 'ops',
      owner: 'platform',
      type: 'boolean',
      defaultValue: true,
      client: false,
    };
    const bucketByOf = (definition: FlagDefinition) =>
      new FeatureFlagResponseMapper().toFlagResponse(
        'api_token_creation',
        definition,
        undefined,
        NOW,
      ).bucketBy;
    expect(bucketByOf(flag)).toBe('organization');
    expect(bucketByOf({ ...flag, bucketBy: 'user' })).toBe('user');
  });
});

describe('FeatureFlagResponseMapper.toChangePageResponse', () => {
  it('answers the second page of 41 changes, each whole, with where it stands', () => {
    const change = {
      id: 'event-1',
      subjectType: 'flag',
      subjectKey: 'api_token_creation',
      action: 'toggled',
      actorId: testId<UserId>('user-1'),
      comment: 'Tokens leak',
      before: { enabled: true },
      after: { enabled: false },
    } as const;
    const page = new Paginated({
      count: 41,
      limit: 20,
      page: 2,
      data: [{ ...change, createdAt: NOW }],
    });

    expect(new FeatureFlagResponseMapper().toChangePageResponse(page)).toEqual({
      data: [{ ...change, createdAt: NOW.toISOString() }],
      meta: { total: 41, page: 2, limit: 20, totalPages: 3 },
    });
  });
});
