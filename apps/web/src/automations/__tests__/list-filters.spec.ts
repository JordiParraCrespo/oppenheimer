import { describe, expect, it } from 'vitest';
import { automationsSearchSchema } from '../lib/automations-search';
import { knownTriggerSources } from '../lib/list-filters';
import { routinesSearchSchema } from '../lib/routines-search';

/**
 * The Automations and Bot routines tabs keep their filters and their page in
 * the URL; the API narrows, counts and pages. A value the URL carries that a
 * schema does not accept reads as the default, never as an error that fails
 * the route.
 */
describe('the tabs’ search schemas', () => {
  it('keep every facet', () => {
    expect(
      routinesSearchSchema.parse({ status: 'paused', bot: 'b1', trigger: 'gmail', page: 3 }),
    ).toEqual({ status: 'paused', bot: 'b1', trigger: 'gmail', page: 3 });
    expect(
      automationsSearchSchema.parse({
        status: 'active',
        project: 'p1',
        trigger: 'github',
        page: 2,
      }),
    ).toEqual({ status: 'active', project: 'p1', trigger: 'github', page: 2 });
  });

  it('read a value they do not accept as absent', () => {
    const junk = { status: 'gone', bot: '', project: '', trigger: 'fax', page: 'two' };
    expect(routinesSearchSchema.parse(junk)).toEqual({
      status: undefined,
      bot: undefined,
      trigger: undefined,
      page: undefined,
    });
    expect(automationsSearchSchema.parse(junk)).toEqual({
      status: undefined,
      project: undefined,
      trigger: undefined,
      page: undefined,
    });
  });
});

describe('knownTriggerSources', () => {
  it('keeps the sources of the API’s facet the Trigger facet can name, in its order', () => {
    expect(knownTriggerSources(['slack', 'gmail', 'schedule'])).toEqual(['schedule', 'gmail']);
  });
});
