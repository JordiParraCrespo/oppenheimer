import { describe, expect, it } from 'vitest';
import { renderEmail } from './render';

/**
 * A name reaches a template as the person typed it, markup included, so the
 * HTML a mail carries must escape it. What breaks this: a template that
 * writes a parameter as raw HTML.
 */
describe('renderEmail', () => {
  it('writes markup in a name as text', async () => {
    const html = await renderEmail({
      kind: 'welcome',
      params: {
        locale: 'en',
        subject: 'Welcome',
        preview: 'Welcome <img src=x>',
        brandName: 'Oppenheimer',
        footer: 'The footer',
        eyebrow: 'Hello',
        heading: 'Welcome',
        greeting: 'Hi <img src=x onerror=alert(1)>',
        body: 'The body',
        supportText: 'Support',
        signoff: 'The team',
      },
    });

    expect(html).toContain('Hi &lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img src=x');
  });
});
