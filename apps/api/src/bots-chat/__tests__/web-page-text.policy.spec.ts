import { readHtml } from '../domain/web-page-text.policy';

/**
 * What `web_fetch` reads out of HTML. The text is what the model has always
 * been shown, so headings are placed in it without changing a character of
 * it; a heading listed earlier in a table of contents must not pull its
 * place up to the contents.
 */
describe('readHtml', () => {
  const html = [
    '<html><head><title>Race &amp; expo</title><script>var h = "<h2>x</h2>";</script></head><body>',
    '<nav><a href="#bib">Bib pickup</a> <a href="#start">Start line</a></nav>',
    '<h1>Synthetic 10K</h1><p>Welcome.</p>',
    '<h2 id="bib">Bib  <em>pickup</em></h2><p>Pavilion, Entrance C &nbsp; from 10:00.</p>',
    '<h2 id="start">Start line</h2><p>Seafront promenade.</p>',
    '</body></html>',
  ].join('\n');

  it('keeps the text it made before headings were read, and places each heading where it starts', () => {
    const { title, text, headings } = readHtml(html);
    expect(title).toBe('Race & expo');
    expect(text).toBe(
      'Race & expo \n Bib pickup Start line \n Synthetic 10K\n Welcome.\n\n Bib pickup \n Pavilion, Entrance C from 10:00.\n\n Start line\n Seafront promenade.',
    );
    expect(headings.map((heading) => heading.text)).toEqual([
      'Synthetic 10K',
      'Bib pickup',
      'Start line',
    ]);
    for (const heading of headings)
      expect(text.slice(heading.at)).toMatch(new RegExp(`^${heading.text}`));
    expect(headings[1].at).toBeGreaterThan(text.indexOf('Welcome.'));
  });

  it('ignores marker characters a page carries itself', () => {
    const { text, headings } = readHtml('<p>abc</p><h3>Real</h3><p>body</p>');
    expect(headings).toEqual([{ at: text.indexOf('Real'), text: 'Real' }]);
  });
});
