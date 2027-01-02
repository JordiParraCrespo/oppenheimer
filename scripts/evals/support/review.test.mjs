import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pathOf, reviewIn } from './review.mjs';

test('a file is the one of the repository, however the reviewer writes its path', () => {
  const file = 'apps/web/src/hosts/screens/hosts.tsx';
  for (const written of [
    file,
    `./${file}`,
    `/tmp/apps-1/checkout/${file}`,
    `${file}:12`,
    `${file}:12:3`,
  ])
    assert.equal(pathOf(written), file, written);
  assert.equal(pathOf('/scripts/lib/text.mjs'), 'scripts/lib/text.mjs');
  assert.equal(pathOf(undefined), '');
});

test('the review is the last block, whatever is quoted after it', () => {
  const block = (summary) => `\`\`\`json\n${JSON.stringify({ findings: [{ summary }] })}\n\`\`\`\n`;
  const answer = `A draft:\n${block('draft')}\nThen:\n${block('final')}\nIt was:\n\`\`\`ts\na\n\`\`\``;
  assert.equal(reviewIn(answer).findings[0].summary, 'final');
});
