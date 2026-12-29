// Reads the pages the build wrote (`dist/`), which Turborepo makes first.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const dist = new URL('../dist/', import.meta.url);
const read = (file) => readFileSync(new URL(file, dist), 'utf8');
const matches = (html, pattern) => [...html.matchAll(pattern)].map((match) => match[1]);

const PAGES = ['index.html', '404.html'];

// What breaks this: a section renamed or removed while the header still links to it.
test('every link to a section finds it on the page', () => {
  const home = read('index.html');
  const ids = new Set(matches(home, / id="([^"]+)"/g));
  const targets = PAGES.flatMap((page) => matches(read(page), /href="\/?#([^"]+)"/g));

  assert.ok(targets.length > 0);
  for (const target of targets) assert.ok(ids.has(target), `no section has the id "${target}"`);
});

// What breaks this: a path to the console written as this site's own, which answers 404 here.
test('the console’s pages are linked at the console’s address', () => {
  for (const page of PAGES) {
    const links = matches(read(page), /<a[^>]* href="([^"]+)"/g);
    for (const path of ['/login', '/register', '/privacy', '/terms']) {
      const found = links.filter((link) => link.endsWith(path));
      assert.ok(found.length > 0, `${page} does not link to ${path}`);
      for (const link of found) assert.match(link, /^https?:\/\//);
    }
    const own = links.filter((link) => link.startsWith('/') && !link.startsWith('/#'));
    assert.deepEqual(
      own.filter((link) => link !== '/'),
      [],
    );
  }
});

// What breaks this: a `client:*` directive, which would send React to every visitor.
test('the pages download no script', () => {
  for (const page of PAGES) {
    const html = read(page);
    assert.deepEqual(matches(html, /<script[^>]* src="([^"]+)"/g), []);
    assert.doesNotMatch(html, /\.m?js["']/);
    assert.doesNotMatch(html, /<astro-island/);
  }
});

// What breaks this: an image or an icon the head names and nobody added.
test('every file the pages name is in the build', () => {
  for (const page of PAGES) {
    const html = read(page);
    const files = [
      ...matches(html, /<img[^>]* src="(\/[^"]+)"/g),
      ...matches(html, /<link[^>]* href="(\/[^"]+)"/g),
      ...matches(html, /property="og:image" content="([^"]+)"/g).map(
        (url) => new URL(url).pathname,
      ),
    ];
    assert.ok(files.length > 0);
    for (const file of files) assert.ok(existsSync(new URL(`.${file}`, dist)), `no ${file}`);
  }
});
