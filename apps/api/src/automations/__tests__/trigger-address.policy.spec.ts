import { describe, expect, it } from 'vitest';
import { subjectsOf } from '../domain/triggers/trigger-address.policy';
import { triggers } from './automation-rows.spec-support';

/**
 * The subjects a trigger is stored under. What breaks it: one its events never
 * name, so the trigger is never found. Which event a found trigger takes is
 * `automation-domain.spec.ts`'s.
 */

describe('the subjects a trigger is found by', () => {
  it('names each repository, the mail connection, and each channel of the Slack app', () => {
    const { github, gmail, slack } = triggers();
    expect(subjectsOf(github)).toEqual([
      { subjectKind: 'repository', subjectRef: '101' },
      { subjectKind: 'repository', subjectRef: '102' },
    ]);
    expect(subjectsOf(gmail)).toEqual([
      { subjectKind: 'gmail_connection', subjectRef: 'connection-1' },
    ]);
    expect(subjectsOf(slack)).toEqual([
      { subjectKind: 'slack_channel', subjectRef: 'account-1:C1' },
      { subjectKind: 'slack_channel', subjectRef: 'account-1:C2' },
    ]);
  });

  it('names none for a schedule or a webhook, which no event fires', () => {
    expect(subjectsOf(triggers().schedule)).toEqual([]);
    expect(subjectsOf(triggers().webhook)).toEqual([]);
  });
});
