import { GITHUB_ANSWER_MAX, githubAnswerOf } from '../domain/channels/bot-github-answer.policy';

describe('githubAnswerOf', () => {
  // Breaks if a long answer is refused by GitHub, or a failed turn posts
  // nothing for the person who asked.
  it('posts the last words, cut short of GitHub’s limit, or what happened to the turn', () => {
    const long = 'x'.repeat(GITHUB_ANSWER_MAX + 10);
    expect(githubAnswerOf({ status: 'completed', error: null }, ['first', long])).toHaveLength(
      GITHUB_ANSWER_MAX + 1,
    );
    const whole = 'x'.repeat(GITHUB_ANSWER_MAX);
    expect(githubAnswerOf({ status: 'completed', error: null }, [whole])).toBe(whole);
    const face = `${'x'.repeat(GITHUB_ANSWER_MAX - 1)}😀`;
    expect(githubAnswerOf({ status: 'completed', error: null }, [face])).toBe(
      `${'x'.repeat(GITHUB_ANSWER_MAX - 1)}…`,
    );
    expect(githubAnswerOf({ status: 'failed', error: 'The key was refused.' }, [])).toContain(
      'The key was refused.',
    );
  });
});
