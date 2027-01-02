import { describe, expect, it } from 'vitest';
import {
  applyEdits,
  elementEdits,
  firstBetween,
  replaceThrough,
  textsBetween,
  throughLast,
} from '../markup.js';

/** Markup from outside, read in time that grows with its length. */
const without = (html: string, ...names: string[]) =>
  applyEdits(html, elementEdits(html, names, '·'));

describe('throughLast', () => {
  it('keeps the text through the last closer, and nothing when there is none', () => {
    expect(throughLast('<a> <b> <c', '>')).toBe('<a> <b>');
    expect(throughLast('x --> y', '-->')).toBe('x -->');
    expect(throughLast('<<<', '>')).toBe('');
    expect(throughLast('> x', '>')).toBe('>');
  });

  it('bounds a replacement, and keeps the text after the last closer', () => {
    expect(replaceThrough('a<b>c<d>e<f', '>', /<[^>]+>/g, '-')).toBe('a-c-e<f');
  });
});

describe('elementEdits', () => {
  it('takes each element out through the first closing tag of its own name, in any case', () => {
    expect(without('a<script x>b</style>c</SCRIPT>d<Style>e</style>f', 'script', 'style')).toBe(
      'a·d·f',
    );
  });

  it('leaves an element that never closes, and still takes out the ones after it', () => {
    expect(without('<svg>a<style>b</style>c<svg>d', 'style', 'svg')).toBe('<svg>a·c<svg>d');
    expect(without('<styles>a</style>', 'style')).toBe('<styles>a</style>');
  });

  // What breaks this: looking for the missing end again from every opening.
  it('looks once for an end that is not there', () => {
    const started = performance.now();
    expect(elementEdits('<svg '.repeat(100_000), ['svg'], '')).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1_500);
  });
});

describe('textsBetween', () => {
  it('gives what stands between each pair, and stops at one that never closes', () => {
    expect([...textsBetween('<v>1</v>x<v></v><v>3<v>4</v><v>5', '<v>', '</v>')]).toEqual([
      '1',
      '',
      '3<v>4',
    ]);
    expect([...textsBetween('none', '<v>', '</v>')]).toEqual([]);
    expect(firstBetween('a<v>1</v><v>2</v>', '<v>', '</v>')).toBe('1');
    expect(firstBetween('<v>1', '<v>', '</v>')).toBe('');
  });
});
