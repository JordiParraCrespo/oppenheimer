import { routineRunReportOf } from '../domain/routines/routine-run-report.policy';

/**
 * How a routine run's turn ended for the person, and what became of its
 * notices, as two separate answers. What breaks it: a quiet
 * turn drawn as a reply, a refused notice drawn as sent, or a skipped or
 * failed run given a report it never had.
 */
const trace = (over: Partial<Parameters<typeof routineRunReportOf>[1] & object> = {}) => ({
  said: false,
  noticeSent: false,
  noticeFailed: false,
  ...over,
});

describe('routineRunReportOf', () => {
  it('reads a completed turn that wrote nothing as quiet, with no notice', () => {
    expect(routineRunReportOf('completed', trace())).toEqual({ report: 'quiet', notice: null });
  });

  it('reads a completed turn that wrote in the chat as replied', () => {
    expect(routineRunReportOf('completed', trace({ said: true }))).toEqual({
      report: 'replied',
      notice: null,
    });
  });

  it('keeps the notice apart from the report: a quiet turn can still have notified', () => {
    expect(routineRunReportOf('completed', trace({ noticeSent: true }))).toEqual({
      report: 'quiet',
      notice: 'sent',
    });
  });

  it('never draws a refused notice as sent', () => {
    expect(routineRunReportOf('completed', trace({ said: true, noticeFailed: true }))).toEqual({
      report: 'replied',
      notice: 'failed',
    });
    // One stored and one refused: the person did get one.
    expect(
      routineRunReportOf('completed', trace({ noticeSent: true, noticeFailed: true })).notice,
    ).toBe('sent');
  });

  it('gives a run that did not complete no report, but keeps what its notices did', () => {
    expect(routineRunReportOf('failed', trace({ noticeFailed: true }))).toEqual({
      report: null,
      notice: 'failed',
    });
    expect(routineRunReportOf('running', trace())).toEqual({ report: null, notice: null });
  });

  it('gives a skipped run, or a session run, neither', () => {
    expect(routineRunReportOf('skipped', null)).toEqual({ report: null, notice: null });
  });
});
