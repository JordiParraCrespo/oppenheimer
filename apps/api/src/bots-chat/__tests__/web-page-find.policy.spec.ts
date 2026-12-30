import {
  type FetchedPage,
  findInPage,
  PAGE_FIND_PASSAGES_MAX,
} from '../domain/web/web-page-find.policy';
import { markdownHeadings, type PageHeading } from '../domain/web/web-page-text.policy';

const page = (
  text: string,
  headings: PageHeading[] = [],
  more: Partial<FetchedPage> = {},
): FetchedPage => ({
  format: 'text',
  text,
  headings,
  truncated: false,
  ...more,
});

/** The passages a find came to, or none when it found nothing. */
function passagesOf(text: string, headings: PageHeading[], find: string) {
  const found = findInPage(page(text, headings), find);
  return found.kind === 'found' ? found : { matches: 0, passages: [] };
}

/**
 * `web_fetch`'s find: the whole text is searched, not the start the model is
 * shown, the needle is a literal, and what comes back stays small whatever
 * the page. A row past the old 20,000-character excerpt is what it exists
 * for; a needle that matches every line is what would flood the context.
 */
describe('findInPage', () => {
  const rows = Array.from(
    { length: 600 },
    (_, index) => `Point ${index}: Calle Falsa ${index}, open 10:00-20:00.`,
  ).join('\n');

  it('finds a row far past the start, with the heading it sits under', () => {
    const text = `# Pickup points\n${rows}\n## Kiosko Luna\nKiosko Luna (PP-4471): Mon-Fri 09:00-13:30, Sat closed.\n${rows}`;
    const headings = markdownHeadings(text);
    const { matches, passages } = passagesOf(text, headings, 'pp-4471');
    expect(text.indexOf('PP-4471')).toBeGreaterThan(20_000);
    expect(matches).toBe(1);
    expect(passages).toHaveLength(1);
    expect(passages[0].heading).toBe('Kiosko Luna');
    expect(passages[0].text).toContain('Sat closed');
  });

  it('stays bounded when the needle is on every line, and still counts them all', () => {
    const { matches, passages } = passagesOf(rows, [], 'open');
    expect(matches).toBe(600);
    expect(passages).toHaveLength(PAGE_FIND_PASSAGES_MAX);
    for (const passage of passages) expect(passage.text.length).toBeLessThanOrEqual(1_202);
    const starts = passages.map((passage) => passage.at);
    expect(new Set(starts).size).toBe(starts.length);
  });

  it('matches the needle as written, never as a pattern, across any run of whitespace', () => {
    expect(passagesOf('abc and a.c', [], 'a.c').matches).toBe(1);
    expect(passagesOf('x (y', [], '(y').matches).toBe(1);
    expect(passagesOf('Bib pickup:\n  Entrance   C', [], 'entrance c').matches).toBe(1);
    expect(findInPage(page('nothing here'), 'Entrance C')).toEqual({ kind: 'none', read: 'whole' });
  });

  it('reads no heading inside a code fence, and holds a match across a long whitespace run to a passage', () => {
    const text = '# Setup\n```sh\n# not a heading\n```\nrun it';
    expect(markdownHeadings(text).map((heading) => heading.text)).toEqual(['Setup']);
    const spread = `alpha${' '.repeat(100_000)}beta`;
    const [passage] = passagesOf(spread, [], 'alpha beta').passages;
    expect(passage.text.length).toBeLessThanOrEqual(1_202);
  });

  it('tells a page read whole from one cut at the limit and one with almost no text', () => {
    expect(findInPage(page('x'.repeat(5_000)), 'missing')).toEqual({ kind: 'none', read: 'whole' });
    expect(findInPage(page('x'.repeat(5_000), [], { truncated: true }), 'missing')).toEqual({
      kind: 'none',
      read: 'cut',
    });
    expect(findInPage(page('Loading…', [], { format: 'html' }), 'missing')).toEqual({
      kind: 'none',
      read: 'thin',
    });
    expect(findInPage(page('Loading…'), 'missing')).toEqual({ kind: 'none', read: 'whole' });
  });

  it('never cuts a character in two at a passage’s edge', () => {
    const text = `${'😀'.repeat(300)}needle${'😀'.repeat(300)}`;
    const [passage] = passagesOf(text, [], 'needle').passages;
    expect(passage.text).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
    );
  });
});
