import { describe, expect, it } from 'vitest';
import { RoutineWebhookResponseMapper } from '../dtos/routine-webhook-response.mapper';
import { webhookView } from './automation-rows.spec-support';

/**
 * What the webhook routes answer. What breaks it: a URL that does not reach
 * the route, a secret shown again, or a field lost, renamed or reordered.
 */

const wire = (value: unknown) => JSON.stringify(value, null, 2);

describe('what a routine’s webhook answers', () => {
  it('shows an issued URL and its secret once, whatever slashes the origin ends in', () => {
    const issued = RoutineWebhookResponseMapper.issuedToResponse(
      webhookView(),
      'https://api.example.com//',
      'owh_token',
      'owhsec_secret',
    );
    expect(wire(issued)).toMatchInlineSnapshot(`
      "{
        "tokenPrefix": "owh_ab12cd",
        "signed": true,
        "issuedAt": "2026-12-01T08:00:00.000Z",
        "lastReceivedAt": null,
        "url": "https://api.example.com/api/v1/routine-webhooks/owh_token",
        "signingSecret": "owhsec_secret"
      }"
    `);
    expect(
      RoutineWebhookResponseMapper.issuedToResponse(
        webhookView(),
        'http://localhost:3001',
        'owh_t',
        null,
      ),
    ).toMatchObject({
      url: 'http://localhost:3001/api/v1/routine-webhooks/owh_t',
      signingSecret: null,
    });
  });

  it('shows the URL later by its prefix only', () => {
    expect(wire(RoutineWebhookResponseMapper.toResponse(webhookView()))).toBe(
      '{\n  "tokenPrefix": "owh_ab12cd",\n  "signed": true,\n  "issuedAt": "2026-12-01T08:00:00.000Z",\n  "lastReceivedAt": null\n}',
    );
  });

  it('says what a POST made, and why it was skipped', () => {
    expect(
      JSON.stringify(
        RoutineWebhookResponseMapper.receivedToResponse({
          runId: 'run-1',
          status: 'skipped',
          skipReason: 'automation_rate_limited',
        }),
      ),
    ).toBe('{"runId":"run-1","status":"skipped","skipReason":"automation_rate_limited"}');
  });
});
