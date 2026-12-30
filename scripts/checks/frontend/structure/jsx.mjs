/**
 * The JSX opening tag for `<Name`, from the character after the name to the `>`
 * that closes it.
 *
 * Scanned rather than matched because a prop value holds arrows and generics —
 * `onCreated={(secret) => setSecret(secret)}` has two `>` in it, and a regex
 * stopping at the first one reads half a tag.
 */
export function openingTag(source, from) {
  let depth = 0;
  for (let i = from; i < source.length; i += 1) {
    const char = source[i];
    if (char === '{') depth += 1;
    else if (char === '}') depth -= 1;
    else if (char === '>' && depth === 0) return source.slice(from, i);
    else if (char === '<' && depth === 0 && i > from) return source.slice(from, i);
  }
  return '';
}

/** Every `<Name` in `source`, with the text of its opening tag. */
export function jsxUsages(source, name) {
  const tags = [];
  const pattern = new RegExp(`<${name}\\b`, 'g');
  let match = pattern.exec(source);
  while (match !== null) {
    tags.push(openingTag(source, match.index + match[0].length));
    match = pattern.exec(source);
  }
  return tags;
}

/** An opening tag without the `name={…}` props that `isCut` names. */
export function withoutProps(tag, isCut) {
  let rest = tag;
  const start = /\b([\w-]+)={/g;
  for (let prop = start.exec(rest); prop; prop = start.exec(rest)) {
    let end = start.lastIndex;
    for (let depth = 1; depth > 0 && end < rest.length; end += 1) {
      if (rest[end] === '{') depth += 1;
      else if (rest[end] === '}') depth -= 1;
    }
    if (!isCut(prop[1], rest.slice(start.lastIndex, end - 1))) {
      start.lastIndex = end;
      continue;
    }
    rest = rest.slice(0, prop.index) + rest.slice(end);
    start.lastIndex = prop.index;
  }
  return rest;
}
