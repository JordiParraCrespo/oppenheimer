import type { BotId, OrganizationId, UserId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { BotPermissionRuleEntity } from '../domain/approvals/bot-permission-rule.entity';
import {
  BotToolPermissionEntity,
  fitSubject,
} from '../domain/approvals/bot-tool-permission.entity';
import {
  autoReviews,
  type BotToolTraits,
  decisionsFor,
  grantFor,
  NO_PERMISSIONS,
  permissionNameOf,
  permissionNamesOf,
  permissionsOf,
  reachesFor,
  toolDecision,
  toolRows,
} from '../domain/approvals/bot-tool-permission.policy';

const INVALID = expect.objectContaining({ code: 'GENERIC.ARGUMENT_INVALID' });

/**
 * How a bot's tool settings decide a call. What breaks
 * this: a tool the owner turned Off still offered; a setting that does not
 * win over the preset; a grant for one repository covering another, or
 * another tool; a per-call tool (merging) made standing by any route.
 */
const base = {
  organizationId: testId<OrganizationId>('org-1'),
  botId: testId<BotId>('bot-1'),
  userId: testId<UserId>('user-1'),
};
const merge = { name: 'merge_pull_request', asks: true, perCallOnly: true };
const comment = { name: 'comment_on_pull_request', asks: true, perCallOnly: false };
const recall = { name: 'recall', asks: false, perCallOnly: false };
const repo = (key: string) => ({ kind: 'repository', key, label: key });

const settings = (
  ...rows: Array<
    { tool: string; decision: 'allow' | 'ask' | 'off' } | { tool: string; grant: string }
  >
) =>
  permissionsOf(
    rows.map((row) =>
      'grant' in row
        ? BotToolPermissionEntity.grant({ ...base, tool: row.tool, subject: repo(row.grant) })
        : BotToolPermissionEntity.decide({ ...base, tool: row.tool, decision: row.decision }),
    ),
    [],
  );

describe('toolDecision', () => {
  it('follows the preset where nothing is set: an outside tool asks under Auto, runs under Full access', () => {
    expect(toolDecision(NO_PERMISSIONS, comment, 'auto')).toBe('ask');
    expect(toolDecision(NO_PERMISSIONS, comment, 'full')).toBe('allow');
    expect(toolDecision(NO_PERMISSIONS, recall, 'auto')).toBe('allow');
  });

  it('lets the owner’s setting win over the preset, either way', () => {
    expect(toolDecision(settings({ tool: comment.name, decision: 'allow' }), comment, 'auto')).toBe(
      'allow',
    );
    expect(toolDecision(settings({ tool: comment.name, decision: 'ask' }), comment, 'full')).toBe(
      'ask',
    );
    expect(toolDecision(settings({ tool: recall.name, decision: 'off' }), recall, 'full')).toBe(
      'off',
    );
  });

  it('never makes a per-call tool standing, even with an Allow set', () => {
    expect(toolDecision(settings({ tool: merge.name, decision: 'allow' }), merge, 'auto')).toBe(
      'ask',
    );
  });
});

describe('grantFor', () => {
  it('covers a call on the very thing granted, and nothing else', () => {
    const granted = settings({ tool: comment.name, grant: 'acme/docs' });
    expect(grantFor(granted, comment, repo('acme/docs'))).toEqual(repo('acme/docs'));
    expect(grantFor(granted, comment, repo('acme/api'))).toBeNull();
    expect(grantFor(granted, comment, { ...repo('acme/docs'), kind: 'session' })).toBeNull();
    expect(grantFor(granted, comment, null)).toBeNull();
    expect(
      grantFor(granted, { ...comment, name: 'review_pull_request' }, repo('acme/docs')),
    ).toBeNull();
  });

  it('gives a per-call tool no grant', () => {
    expect(
      grantFor(settings({ tool: merge.name, grant: 'acme/docs' }), merge, repo('acme/docs')),
    ).toBeNull();
  });
});

describe('decisionsFor', () => {
  // The card draws exactly what it is offered: an "Always allow for …" with no subject would name nothing.
  it('offers a yes for the subject only when the call names one, and never for a per-call tool', () => {
    expect(decisionsFor(reachesFor(comment, repo('acme/docs')))).toEqual([
      'approve',
      'approve_for_subject',
      'approve_always',
      'deny',
      'stop',
    ]);
    expect(decisionsFor(reachesFor(comment, null))).toEqual([
      'approve',
      'approve_always',
      'deny',
      'stop',
    ]);
    expect(decisionsFor(reachesFor(merge, repo('acme/docs')))).toEqual(['approve', 'deny', 'stop']);
  });
});

describe('reachesFor', () => {
  it('offers this call, this thing and the tool, but only this call for a per-call tool', () => {
    expect(reachesFor(comment, repo('acme/docs'))).toEqual(['once', 'subject', 'tool']);
    expect(reachesFor(comment, null)).toEqual(['once', 'tool']);
    expect(reachesFor(merge, repo('acme/docs'))).toEqual(['once']);
  });
});

describe('permissionsOf', () => {
  it('reads decisions, grants and rules apart', () => {
    const permissions = permissionsOf(
      [
        BotToolPermissionEntity.decide({ ...base, tool: 'recall', decision: 'off' }),
        BotToolPermissionEntity.grant({ ...base, tool: comment.name, subject: repo('acme/docs') }),
      ],
      [BotPermissionRuleEntity.write({ ...base, effect: 'ask', text: '  Ask before   payments ' })],
    );
    expect([...permissions.decisions]).toEqual([['recall', 'off']]);
    expect(permissions.grants).toEqual([{ tool: comment.name, subject: repo('acme/docs') }]);
    expect(permissions.rules.map((rule) => [rule.effect, rule.text])).toEqual([
      ['ask', 'Ask before payments'],
    ]);
  });

  // What breaks this: a setting saved under a tool's old name (#1352) that
  // stops holding, so a tool the owner turned Off is offered again.
  it('holds a setting or grant saved under a tool’s old name for the tool that does its work now, at its place', () => {
    const permissions = permissionsOf(
      [
        BotToolPermissionEntity.decide({ ...base, tool: 'start_cloud_session', decision: 'off' }),
        BotToolPermissionEntity.decide({ ...base, tool: 'start_session', decision: 'allow' }),
        BotToolPermissionEntity.grant({ ...base, tool: 'send_draft', subject: repo('acme/docs') }),
      ],
      [],
    );
    expect([...permissions.decisions]).toEqual([
      ['sessions_start:cloud', 'off'],
      ['sessions_start:host', 'allow'],
    ]);
    expect(permissions.grants).toEqual([{ tool: 'mail_send', subject: repo('acme/docs') }]);
  });

  // What breaks this: a setting written under sessions_start's bare name
  // (before its places were kept apart) that allows both places at once.
  it('holds a bare sessions_start Off or Ask for every place, and its Allow for none', () => {
    const closed = permissionsOf(
      [BotToolPermissionEntity.decide({ ...base, tool: 'sessions_start', decision: 'off' })],
      [],
    );
    expect([...closed.decisions]).toEqual([
      ['sessions_start:cloud', 'off'],
      ['sessions_start:host', 'off'],
    ]);
    const open = permissionsOf(
      [BotToolPermissionEntity.decide({ ...base, tool: 'sessions_start', decision: 'allow' })],
      [],
    );
    expect([...open.decisions]).toEqual([]);
  });

  it('names a call’s permission by the place it runs, and none when it names no place', () => {
    expect(permissionNamesOf('sessions_start')).toEqual([
      'sessions_start:cloud',
      'sessions_start:host',
    ]);
    expect(permissionNameOf('sessions_start', { where: 'host' })).toBe('sessions_start:host');
    expect(permissionNameOf('sessions_start', { where: 'moon' })).toBeNull();
    expect(permissionNameOf('sessions_start', {})).toBeNull();
    expect(permissionNameOf('mail_send', {})).toBe('mail_send');
  });

  it('refuses a grant that is not an allow, and a rule with no words', () => {
    expect(() =>
      BotToolPermissionEntity.create({
        id: 'x',
        props: {
          ...base,
          tool: comment.name,
          decision: 'ask',
          subject: repo('acme/docs'),
          createdByUserId: null,
        },
      }).validate(),
    ).toThrow(INVALID);
    expect(() => BotPermissionRuleEntity.write({ ...base, effect: 'allow', text: '   ' })).toThrow(
      INVALID,
    );
  });
});

describe('autoReviews', () => {
  it('reads a call only under Auto', () => {
    expect(autoReviews(NO_PERMISSIONS, merge, 'auto')).toBe(true);
    expect(autoReviews(NO_PERMISSIONS, merge, 'ask')).toBe(false);
    expect(autoReviews(NO_PERMISSIONS, merge, 'full')).toBe(false);
  });

  it('leaves the owner’s own Ask, and a tool that always asks, to the card', () => {
    const setAsk = { ...NO_PERMISSIONS, decisions: new Map([[merge.name, 'ask' as const]]) };
    expect(autoReviews(setAsk, merge, 'auto')).toBe(false);
    expect(autoReviews(NO_PERMISSIONS, { ...merge, always: true }, 'auto')).toBe(false);
  });
});

describe('toolRows', () => {
  // Breaks if the panel says of a send that Auto may let it go, or of an Ask the owner set.
  it('says which asking tools Auto’s reviewer may let run', () => {
    const reviewed = (traits: BotToolTraits, permissions = NO_PERMISSIONS) =>
      toolRows([{ group: 'self', description: '', traits }], permissions, 'auto')[0]?.reviewed;
    expect(reviewed(merge)).toBe(true);
    expect(reviewed({ ...merge, always: true })).toBe(false);
    expect(reviewed(recall)).toBe(false);
    expect(reviewed(comment, settings({ tool: comment.name, decision: 'ask' }))).toBe(false);
  });

  it('says each tool in the first sentence of what the model reads', () => {
    const said = (description: string) =>
      toolRows([{ group: 'self', description, traits: recall }], NO_PERMISSIONS, 'auto')[0]
        ?.description;
    expect(said(' Search your memory. Use it first.')).toBe('Search your memory.');
    expect(said('Read v2.4 of it,\nall of it! Then answer.')).toBe('Read v2.4 of it,\nall of it!');
    expect(said(' Search your memory ')).toBe('Search your memory');
  });
});

describe('fitSubject', () => {
  it('cuts the words of an "Always allow" button before an emoji, not inside it', () => {
    const kept = 'x'.repeat(199);
    expect(fitSubject({ kind: 'chat', key: 'chat-1', label: `${kept}😀` }).label).toBe(kept);
  });
});
