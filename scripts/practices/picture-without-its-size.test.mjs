import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './picture-without-its-size.mjs';
import { linesIn } from './support/harness.mjs';

const CARD = 'apps/web/src/artifacts/screens/artifacts/artifact-card.tsx';
const hits = (markup, path = CARD) =>
  linesIn(practice, path, `export const Card = () => ${markup};`).length;

test('a picture, a film or a frame that says nothing of its size is a hit', () => {
  assert.equal(hits('<img src={url} alt="" />'), 1);
  assert.equal(hits('<video src={url} className="w-full rounded-md" />'), 1);
  assert.equal(hits('<iframe src={url} title={name}></iframe>'), 1);
});

test('so is one with half a size, or with a limit and no size', () => {
  assert.equal(hits('<img src={url} alt="" width={320} />'), 1);
  assert.equal(hits('<img src={url} alt="" className="h-auto w-full" />'), 1);
  assert.equal(hits('<img src={url} alt="" className="max-h-80" />'), 1);
  assert.equal(hits('<img src={url} alt="" style={{ width: \'100%\' }} />'), 1);
});

test('its two sides, a class or a style that gives it a height are enough', () => {
  assert.equal(hits('<img src={url} alt="" width={320} height={180} />'), 0);
  for (const sized of ['size-9', 'h-40 w-full', 'aspect-video w-full', 'absolute inset-0']) {
    assert.equal(hits(`<img src={url} alt="" className="${sized}" />`), 0, sized);
  }
  assert.equal(hits('<iframe src={url} className="min-h-0 w-full flex-1" />'), 0);
  assert.equal(hits('<img src={url} alt="" className={cn(\'size-full\', faded)} />'), 0);
  assert.equal(hits('<iframe src={url} style={{ height }} />'), 0);
});

test('one that fits inside a fixed box is, and one whose caller says the size', () => {
  assert.equal(hits('<img src={url} alt="" className="max-h-full object-contain" />'), 0);
  assert.equal(hits('<img src={url} alt="" className={className} />'), 0);
  assert.equal(hits('<img src={url} alt="" className={cn(\'rounded-md\', className)} />'), 0);
  assert.equal(hits('<img src={url} {...props} />'), 0);
});

test('the kit is held to it too, and the phone app has no such element', () => {
  assert.equal(hits('<img src={url} alt="" />', 'packages/frontend/web/src/chat/a.tsx'), 1);
  assert.equal(hits('<img src={url} alt="" />', 'apps/mobile/features/chat/a.tsx'), 0);
});
