import { htmlToText } from '../infrastructure/gmail-message.util';

/** An HTML mail as the text a bot and the console read, whoever wrote it. */
describe('htmlToText', () => {
  it('drops styles, comments and tags, and keeps the breaks between blocks', () => {
    expect(
      htmlToText(
        '<head><title>x</title></head><STYLE>p{}</style><p>Hi&nbsp;Ana,</p><!-- a > b --><div>See <b>you</b><br/>soon</div>',
      ),
    ).toBe('Hi Ana,\nSee you\nsoon');
  });

  it('keeps what stands after a tag or a comment that never closes', () => {
    expect(htmlToText('<p>3</p> and <!-- 5 <style')).toBe('3\nand <!-- 5 <style');
    expect(htmlToText('plain')).toBe('plain');
  });

  it.each(['script', 'style', 'head', 'noscript', 'svg', 'template'])('leaves out a %s', (name) => {
    expect(htmlToText(`<${name}>hidden</${name}>shown`)).toBe('shown');
  });

  it.each(['br', '/p', '/div', '/li', '/h2', '/tr', '/table', '/blockquote'])(
    'breaks the line at <%s>',
    (tag) => expect(htmlToText(`a<${tag}>b`)).toBe('a\nb'),
  );

  // What breaks this: a pattern that looks for its end again from every tag, so a
  // mail of tags that never close takes the square of its length.
  it.each(['<', '<style ', '<!-- ', '<!-- >', '<br '])(
    'reads a mail of "%s" in a moment',
    (tag) => {
      const started = performance.now();
      htmlToText(tag.repeat(200_000 / tag.length));
      expect(performance.now() - started).toBeLessThan(1_500);
    },
  );
});
