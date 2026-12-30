import { CloudAgentRepositoryResponseMapper } from '../dtos/cloud-agent-repository-response.mapper';

/**
 * A vendor answers its repositories whole, in no promised order, and is asked
 * again once the cached answer goes. Regression: pages cut from two answers in
 * different orders repeat one repository and lose another.
 */
describe('CloudAgentRepositoryResponseMapper', () => {
  const urls = Array.from({ length: 250 }, (_, index) => `https://github.com/acme/repo-${index}`);
  const mapper = new CloudAgentRepositoryResponseMapper();

  it('pages through every repository once, though the vendor answers in another order', () => {
    const answers = [urls, [...urls].reverse(), [...urls, urls[7]]];

    const pages = answers.map((answer, index) =>
      mapper.toPageResponse({ urls: answer, stoppedShort: false }, { page: index + 1, limit: 100 }),
    );

    const walked = pages.flatMap((page) => page.data.map((repository) => repository.url));
    expect(walked).toHaveLength(250);
    expect([...walked].sort()).toEqual([...urls].sort());
    expect(pages.map((page) => page.meta.total)).toEqual([250, 250, 250]);
    expect(pages[2].meta.totalPages).toBe(3);
  });
});
