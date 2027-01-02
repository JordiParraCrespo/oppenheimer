import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './picture-without-its-size.mjs';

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
  assert.equal(hits('<img src={url} alt="" className="h-fit w-full" />'), 1);
  assert.equal(hits('<img src={url} alt="" className="max-h-80" />'), 1);
  assert.equal(hits('<img src={url} alt="" style={{ width: \'100%\' }} />'), 1);
});

test('its two sides, a class or a style that gives it a height are enough', () => {
  assert.equal(hits('<img src={url} alt="" width={320} height={180} />'), 0);
  for (const sized of ['size-9', 'h-40 w-full', 'aspect-video w-full', 'absolute inset-0']) {
    assert.equal(hits(`<img src={url} alt="" className="${sized}" />`), 0, sized);
  }
  assert.equal(hits('<iframe src={url} className="min-h-0 w-full flex-1" />'), 0);
  assert.equal(hits('<iframe src={url} className="w-full grow" />'), 0);
  assert.equal(hits('<img src={url} alt="" className={cn(\'size-full\', faded)} />'), 0);
  assert.equal(hits('<iframe src={url} style={{ height }} />'), 0);
});

test('one that fits inside a fixed box is, and one whose caller says the size', () => {
  assert.equal(hits('<img src={url} alt="" className="max-h-full object-contain" />'), 0);
  assert.equal(hits('<img src={url} alt="" className={className} />'), 0);
  assert.equal(hits('<img src={url} alt="" className={cn(\'rounded-md\', className)} />'), 0);
  assert.equal(hits('<img src={url} {...props} />'), 0);
});

test('nothing is under one that is lifted out of the page, or that is not shown', () => {
  for (const lifted of ['absolute top-0 left-0', 'fixed -inset-1', 'hidden', 'sr-only']) {
    assert.equal(hits(`<video src={url} className="${lifted}" />`), 0, lifted);
  }
  assert.equal(hits('<iframe src={url} title={name} hidden />'), 0);
  assert.equal(hits('<img src={url} alt="" className="w-full overflow-hidden" />'), 1);
});

test('nor under a box of its own size that cuts it off', () => {
  const inBox = (box) =>
    hits(`<div className="${box}"><img src={url} alt="" className="w-full" /></div>`);
  assert.equal(inBox('aspect-video overflow-hidden rounded-md'), 0);
  assert.equal(inBox('overflow-hidden rounded-md'), 1);
  assert.equal(inBox('h-full'), 1);
});

// Regression: only what is typed in the tag was read, so classes with a name were no size.
test('classes and styles with a name are read in the file, and not guessed from elsewhere', () => {
  const named = (declared, attributes) =>
    linesIn(
      practice,
      CARD,
      `${declared}\nexport const Card = () => <img src={url} alt="" ${attributes} />;`,
    );
  assert.deepEqual(named("const BACKDROP = 'size-full';", 'className={BACKDROP}'), []);
  assert.deepEqual(named("const BACKDROP = 'w-full';", 'className={BACKDROP}'), [2]);
  assert.deepEqual(named('const BOX = { height: 40 };', 'style={BOX}'), []);
  assert.deepEqual(named('const BOX = { width: 40 };', 'style={BOX}'), [2]);
  for (const elsewhere of [
    'className={SIZES[size]}',
    'className={pictureVariants({ size })}',
    "className={cn('rounded-md', sizeOf(picture))}",
    'style={boxOf(picture)}',
    'style={{ ...box }}',
  ]) {
    assert.deepEqual(named('', elsewhere), [], elsewhere);
  }
  assert.deepEqual(named('', "className={cn('w-full', isOpen && 'opacity-50')}"), [2]);
  assert.deepEqual(named('', "className={isOpen ? 'w-full' : undefined}"), [2]);
});

test('the kit is held to it too, and the phone app has no such element', () => {
  assert.equal(hits('<img src={url} alt="" />', 'packages/frontend/web/src/chat/a.tsx'), 1);
  assert.equal(hits('<img src={url} alt="" />', 'apps/mobile/features/chat/a.tsx'), 0);
});
