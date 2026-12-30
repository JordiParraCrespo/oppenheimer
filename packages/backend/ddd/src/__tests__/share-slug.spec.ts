import { describe, expect, it } from 'vitest';
import { generateShareSlug } from '../share-slug';

describe('generateShareSlug', () => {
  // A shorter or repeated address could be guessed, and the address is the only guard.
  it('makes a new 22-character address each time, with nothing a URL would escape', () => {
    const slugs = Array.from({ length: 100 }, generateShareSlug);
    expect(new Set(slugs).size).toBe(100);
    for (const slug of slugs) expect(slug).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
});
