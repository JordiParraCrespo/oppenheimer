/**
 * How many bytes `text` takes in UTF-8. Written out rather than `TextEncoder`
 * or `Buffer`: this package is imported by a browser bundle and by Node, and
 * neither global belongs in its types.
 */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  // `for…of` walks code points, so a surrogate pair counts once, as four bytes.
  for (const character of text) bytes += bytesOf(character.codePointAt(0) ?? 0);
  return bytes;
}

function bytesOf(codePoint: number): number {
  if (codePoint <= 0x7f) return 1;
  if (codePoint <= 0x7ff) return 2;
  return codePoint <= 0xffff ? 3 : 4;
}
