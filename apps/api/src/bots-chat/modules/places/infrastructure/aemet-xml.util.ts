import { escapeRegExp } from '@oppenheimer/shared';

/**
 * Just enough XML for AEMET's feeds: the hourly forecast, the warnings RSS and
 * a CAP warning are flat documents of known elements, none of which nests
 * inside one of its own name. An element is found by its tag; what it holds
 * is decoded text. Anything this does not find reads as absent, which the
 * mapper turns into "unavailable", never into a value.
 */

/** One element: its attributes, and what it holds, still marked up. */
export interface XmlElement {
  attributes: Readonly<Record<string, string>>;
  inner: string;
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** Entities and character references as the characters they stand for. */
export function decodeXmlText(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, name: string) => {
    if (name.startsWith('#x')) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    if (name.startsWith('#')) return String.fromCodePoint(Number.parseInt(name.slice(1), 10));
    return ENTITIES[name] ?? whole;
  });
}

/** What an element holds, as text: CDATA kept, markup dropped, entities decoded, trimmed. */
export function xmlTextOf(inner: string): string {
  const parts = inner.split(/(<!\[CDATA\[[\s\S]*?\]\]>)/);
  return parts
    .map((part) =>
      part.startsWith('<![CDATA[')
        ? part.slice(9, -3)
        : decodeXmlText(part.replace(/<[^>]*>/g, '')),
    )
    .join('')
    .trim();
}

function attributesOf(source: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const match of source.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const [, name, double, single] = match;
    if (name) attributes[name] = decodeXmlText(double ?? single ?? '');
  }
  return attributes;
}

/** Every `<tag>` in `xml`, in document order, self-closing ones included. */
export function xmlElements(xml: string, tag: string): XmlElement[] {
  const name = escapeRegExp(tag);
  const pattern = new RegExp(`<${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</${name}\\s*>)`, 'g');
  return [...xml.matchAll(pattern)].map((match) => ({
    attributes: attributesOf(match[1] ?? ''),
    inner: match[2] ?? '',
  }));
}

/** The text of the first `<tag>` in `xml`, or null when there is none. */
export function xmlFirstText(xml: string, tag: string): string | null {
  const [first] = xmlElements(xml, tag);
  return first ? xmlTextOf(first.inner) : null;
}

/**
 * A feed's bytes as text, in the encoding its declaration names: AEMET's
 * hourly forecast is ISO-8859-15, its warnings UTF-8. With no declaration,
 * or one the runtime does not know, UTF-8, as XML defaults to.
 */
export function decodeXmlBytes(bytes: Uint8Array): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const declared = /<\?xml[^>]*encoding\s*=\s*["']([\w.-]+)["']/i.exec(head)?.[1];
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}
