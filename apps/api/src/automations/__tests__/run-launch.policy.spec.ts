import { describe, expect, it } from 'vitest';
import { eventViewOf, webhookEventViewOf } from '../domain/runs/run-launch.policy';
import { routine, storedEvent } from './automation-rows.spec-support';

/**
 * What started a run, as its launch reads it. What breaks it: an id or an
 * account reaching the prompt, or a cut body passed off as whole.
 */

describe('a stored event', () => {
  it('is read by a launch without its ids, its account or its times', () => {
    expect(eventViewOf(storedEvent())).toStrictEqual({
      type: 'pr_opened',
      source: 'github',
      subjectRef: '101',
      subjectName: 'acme/atlas',
      actorLogin: 'jordiparra',
      attributes: { baseBranch: 'main', number: 124 },
      context: {
        ref: '#124',
        title: 'Harden API config loading',
        body: 'Not shown in a preview.',
        url: 'https://github.com/acme/atlas/pull/124',
      },
    });
  });
});

describe('what was posted to a webhook, as its run’s event', () => {
  it('is the routine’s, with its body, its type and that it was cut', () => {
    expect(
      webhookEventViewOf(routine(), {
        contentType: 'application/json',
        body: '{"ok":true}',
        bodyTruncated: true,
      }),
    ).toStrictEqual({
      type: 'webhook_received',
      source: 'webhook',
      subjectRef: 'routine-1',
      subjectName: 'Deploy watch',
      actorLogin: null,
      attributes: {},
      context: { contentType: 'application/json', body: '{"ok":true}', bodyTruncated: true },
    });
  });

  it('says neither when there was no type and the body is whole', () => {
    const payload = { contentType: null, body: '', bodyTruncated: false };
    expect(webhookEventViewOf(routine(), payload).context).toStrictEqual({ body: '' });
  });
});
