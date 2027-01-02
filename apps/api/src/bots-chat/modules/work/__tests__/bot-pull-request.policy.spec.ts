import { isOpenPull } from '../domain/github/bot-pull-request.policy';

describe('isOpenPull', () => {
  it('is open only while GitHub says so', () => {
    expect(isOpenPull({ state: 'open' })).toBe(true);
    expect(isOpenPull({ state: 'merged' })).toBe(false);
    expect(isOpenPull({ state: 'closed' })).toBe(false);
  });
});
