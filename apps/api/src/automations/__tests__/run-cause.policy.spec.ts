import { testId } from '../../__tests__/ids.spec-support';
import { AutomationRunMapper, type RunReadRow } from '../database/automation-run.mapper';
import type { AutomationRunOrmEntity } from '../database/automation-run.orm-entity';
import { persistedCauseSummaryOf } from '../domain/runs/run-cause.policy';
import {
  eventCauseSummary,
  manualCauseSummary,
  webhookCauseSummary,
} from '../domain/runs/run-launch.policy';
import { AutomationRunResponseMapper } from '../dtos/automation-run-response.mapper';

/**
 * A stored run's cause, read back from the `causeSummary` jsonb whatever a
 * row holds, and what the run page and the runs list then call the run.
 * What breaks it: a row from before causes had words (absent, a string, an
 * array) failing the whole runs list, a malformed field shown as text, or the
 * words a launch wrote coming back changed.
 */
const LEGACY = { label: 'Run', text: '', eventType: 'manual' };

describe('persistedCauseSummaryOf', () => {
  it.each([
    ['absent', undefined],
    ['null', null],
    ['a JSON string never parsed', '{"label":"Pull request opened"}'],
    ['a number', 42],
    ['an array', [{ label: 'Push' }]],
    ['an empty object', {}],
  ])('reads %s as a manual "Run" with no words', (_what, stored) => {
    expect(persistedCauseSummaryOf(stored)).toEqual(LEGACY);
  });

  it('drops every field that is not a non-empty string, and falls back on the required ones', () => {
    expect(
      persistedCauseSummaryOf({
        label: 123,
        text: null,
        ref: '',
        actor: ['jordiparra'],
        url: {},
        eventType: '',
      }),
    ).toEqual(LEGACY);
  });

  it('keeps whitespace as written: only an empty string is absent', () => {
    expect(persistedCauseSummaryOf({ label: ' ', text: ' ', ref: ' ', eventType: ' ' })).toEqual({
      label: ' ',
      text: ' ',
      ref: ' ',
      eventType: ' ',
    });
  });

  it('keeps a label with nothing else, and the rest falls back', () => {
    expect(persistedCauseSummaryOf({ label: 'Push' })).toEqual({
      label: 'Push',
      text: '',
      eventType: 'manual',
    });
  });

  it('reads back what an event launch wrote, field for field, and nothing it did not', () => {
    const written = eventCauseSummary({
      type: 'pull_request.labeled',
      source: 'github',
      subjectRef: 'r1',
      subjectName: 'acme/xrp-mobile',
      actorLogin: 'jordiparra',
      attributes: { label: 'bug' },
      context: {
        ref: '#124',
        title: 'Harden API config loading',
        url: 'https://github.com/acme/xrp-mobile/pull/124',
      },
    });
    expect(persistedCauseSummaryOf({ ...written, body: 'not a cause field' })).toEqual(written);
  });

  it.each([
    ['a webhook', webhookCauseSummary()],
    ['a manual run', manualCauseSummary()],
  ])('reads back what %s wrote unchanged', (_what, written) => {
    expect(persistedCauseSummaryOf(JSON.parse(JSON.stringify(written)))).toEqual(written);
  });
});

describe('a stored cause through the run mapper', () => {
  const mapper = new AutomationRunMapper();
  const responseMapper = new AutomationRunResponseMapper();
  const row = (causeSummary: unknown, cause: string, sessionNamed = false): RunReadRow => ({
    id: 'r1',
    automationId: testId('a1'),
    projectId: null,
    sessionId: null,
    hostId: null,
    automationName: 'Nightly audit',
    automationDeletedAt: null,
    status: 'completed',
    outcome: 'dispatched',
    skipReason: null,
    cause,
    causeSummary,
    sessionName: 'Fix flaky test',
    sessionNameSource: sessionNamed ? 'agent' : null,
    createdAt: '2026-12-01T00:00:00.000Z',
  });

  it('lists a legacy row with no words instead of failing the runs list', () => {
    const response = responseMapper.toResponse(mapper.readModelOf(row(null, 'event')));
    expect({ ...response.causeSummary }).toEqual(LEGACY);
    expect(response.title).toBe('Nightly audit · run');
  });

  it("titles a webhook run by its cause's label, and a manual one as a manual run", () => {
    const webhook = mapper.readModelOf(row(webhookCauseSummary(), 'event'));
    expect(responseMapper.toSummary(webhook).title).toBe('Nightly audit · webhook');
    const manual = mapper.readModelOf(row(manualCauseSummary(), 'manual'));
    expect(responseMapper.toResponse(manual).title).toBe('Nightly audit · manual run');
  });

  it('titles a run by the name its session was given, whatever its cause', () => {
    const named = mapper.readModelOf(row(webhookCauseSummary(), 'event', true));
    expect(responseMapper.toResponse(named).title).toBe('Fix flaky test');
  });

  it('reads the same cause when loading the run aggregate', () => {
    const record: AutomationRunOrmEntity = {
      id: 'r1',
      organizationId: testId('o1'),
      automationId: testId('a1'),
      revisionId: 'v1',
      triggerId: null,
      cause: 'manual',
      causeKey: 'k',
      causeSummary: { label: 42, text: ['legacy'] },
      inboundEventId: null,
      webhookPayload: null,
      scheduledFor: null,
      outcome: 'dispatched',
      skipReason: null,
      availableAt: new Date(0),
      attempts: 0,
      sessionId: null,
      botTurnId: null,
      requestedByUserId: null,
      dispatchedAt: null,
      claimedAt: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    };
    const run = mapper.toDomain(record);
    expect(run.causeSummary).toEqual(LEGACY);
    expect(mapper.toRecord(run).causeSummary).toEqual(LEGACY);
  });
});
