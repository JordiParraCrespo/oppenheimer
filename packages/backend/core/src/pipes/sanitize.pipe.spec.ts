import type { ArgumentMetadata } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { SanitizePipe } from './sanitize.pipe';

const pipe = new SanitizePipe();

const from = (type: ArgumentMetadata['type']): ArgumentMetadata => ({ type });

describe('SanitizePipe', () => {
  it('keeps angle brackets and markup as typed, at any depth', () => {
    // Regression: every `<…>` span was removed, so a password, a task and a
    // message to an agent were stored as something nobody typed.
    const body = {
      title: 'Why does `if (a < b && c > d)` fail in <Button>?',
      nested: { note: 'use Array<string> <script>x</script>' },
      lines: ['{"cmd":"awk \'NR>=740 && NR<=825\'","html":"<div>"}', '<<a>b>'],
    };
    expect(pipe.transform(body, from('body'))).toEqual(body);
    expect(pipe.transform('Array<string>', from('query'))).toBe('Array<string>');
    expect(pipe.transform('<b>x</b>', from('param'))).toBe('<b>x</b>');
  });

  it('drops NUL and repairs a lone surrogate, in values and keys, keeping an emoji whole', () => {
    const body = {
      title: 'Fix\u0000 it 😀',
      nested: { tags: ['a\u0000', 'cut \ud83d here'], 'k\u0000': 1 },
    };
    expect(pipe.transform(body, from('body'))).toEqual({
      title: 'Fix it 😀',
      nested: { tags: ['a', 'cut \uFFFD here'], k: 1 },
    });
    expect(pipe.transform('a\u0000b', from('param'))).toBe('ab');
  });

  it('cleans the prototype-less object a query string or a form is parsed into', () => {
    const query = Object.assign(Object.create(null), { q: 'a\u0000b' });
    expect(pipe.transform(query, from('query'))).toEqual({ q: 'ab' });
  });

  it('leaves a password exactly as typed', () => {
    const body = {
      email: 'a\u0000@example.com',
      password: 'p\u0000<w>',
      currentPassword: 'c\u0000',
      newPassword: 'n\u0000',
    };
    expect(pipe.transform(body, from('body'))).toEqual({ ...body, email: 'a@example.com' });
  });

  it('leaves a custom parameter exactly as the decorator produced it', () => {
    // These do not come off the wire: they are what a `createParamDecorator`
    // read off the request. Rebuilding them through `Object.entries` turned a
    // `Map` into `{}` and a class instance into a prototype-less bag, which is
    // how an access scope reached a repository with no `grants.get`.
    const scope = { userId: 'u1', grants: new Map([['Host', new Set(['host-1'])]]) };

    const kept = pipe.transform(scope, from('custom')) as typeof scope;

    expect(kept).toBe(scope);
    expect(kept.grants.get('Host')).toEqual(new Set(['host-1']));
  });

  it('leaves values that are not text alone', () => {
    const bytes = Buffer.from([0, 1]);
    expect(pipe.transform(bytes, from('body'))).toBe(bytes);
    expect(pipe.transform(42, from('body'))).toBe(42);
    expect(pipe.transform(null, from('body'))).toBeNull();
    expect(pipe.transform(undefined, from('body'))).toBeUndefined();
  });
});
