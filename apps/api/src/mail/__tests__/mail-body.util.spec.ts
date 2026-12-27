import { composeBody } from '../infrastructure/mail-body.util';

/**
 * What a bot writes and what it answers are text: markup in either is shown,
 * never run. What breaks this: a part of the message written into the HTML
 * without escaping.
 */
describe('composeBody', () => {
  it.each(['reply', 'forward'] as const)(
    'escapes markup in the text and in a quoted %s',
    (kind) => {
      const markup = '<img src=x onerror=alert(1)>';
      const { html, text } = composeBody(
        `${markup}\n\n- ${markup}\n\n[${markup}](https://x.test/"><script>)`,
        {
          quoted: {
            kind,
            from: markup,
            to: markup,
            cc: markup,
            subject: markup,
            date: markup,
            body: markup,
          },
          signatureHtml: null,
        },
      );

      expect(html).not.toMatch(/<(img|script)/);
      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(text).toContain(markup);
    },
  );
});
