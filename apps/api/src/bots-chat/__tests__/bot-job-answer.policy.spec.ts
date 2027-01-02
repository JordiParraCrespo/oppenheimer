import { describe, expect, it } from 'vitest';
import { fencedAnswer } from '../domain/turns/bot-job-answer.policy';

describe('fencedAnswer', () => {
  it('reads what a fence holds, with or without its language and the lines around it', () => {
    expect(fencedAnswer('```json\n{"verdict":"met"}\n```')).toBe('{"verdict":"met"}');
    expect(fencedAnswer(' ```{"verdict":"met"}``` \n')).toBe('{"verdict":"met"}');
  });

  it('reads nothing when the answer is bare or says something outside the fence', () => {
    expect(fencedAnswer('{"verdict":"met"}')).toBeUndefined();
    expect(fencedAnswer('Here it is:\n```json\n{}\n```')).toBeUndefined();
    expect(fencedAnswer('```json\n{}\n```\nDone.')).toBeUndefined();
  });
});
