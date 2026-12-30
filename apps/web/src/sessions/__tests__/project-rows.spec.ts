// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  knownProjects,
  offeredProjects,
} from '../screens/new-session/new-session-form/new-session-project/lib/project-rows';

const [atlas, borealis, unassigned, far] = ['atlas', 'borealis', 'unassigned', 'far'].map((id) => ({
  id,
}));
const ids = (rows: { id: string }[] | undefined) => rows?.map((row) => row.id);

/** A project past the walk must still fill the draft, and no project may be listed twice. */
describe('the project chip’s rows', () => {
  it('knows nothing until the walk answers, then adds only what lies past it', () => {
    expect(knownProjects(undefined, [far])).toBeUndefined();
    expect(ids(knownProjects([atlas, unassigned], [far, undefined, atlas]))).toEqual([
      'far',
      'atlas',
      'unassigned',
    ]);
  });

  it('offers the pick, Unassigned and the answer, each once', () => {
    const answer = { query: '', items: [atlas, unassigned, borealis] };
    expect(ids(offeredProjects(borealis, unassigned, answer))).toEqual([
      'borealis',
      'unassigned',
      'atlas',
    ]);
  });

  it('leaves Unassigned to the search’s answer while something is typed', () => {
    const answer = { query: 'atl', items: [atlas] };
    expect(ids(offeredProjects(borealis, unassigned, answer))).toEqual(['borealis', 'atlas']);
  });
});
