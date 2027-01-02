import type { PageRead } from '../domain/web-page-text.policy';
import type { WebMiss } from '../domain/web-reason.policy';

/** A page `web_fetch` read, as text: how it was read, its title, text and headings, and where it came from. */
export interface WebPage extends PageRead {
  /** Where it ended up, after redirects. */
  url: string;
  status: number;
  contentType: string;
  /** The page's JSON-LD blocks, as their text: what `product_lookup` reads. */
  structuredData: string[];
  /** The body was longer than the fetch reads, and was cut. */
  truncated: boolean;
}

/** Nothing was had: turned away by a rule of ours, or tried and failed, and why. */
export type WebPageMiss = { kind: 'refused' | 'failed' } & WebMiss;

/** What one fetch came to: the page, or why there is none. */
export type WebPageResult = { kind: 'page'; page: WebPage } | WebPageMiss;

/** An image `show_image` fetched: its bytes as they came, and where it ended up. */
export interface WebImage {
  url: string;
  bytes: Buffer;
}

/** What one image fetch came to: the image, or why there is none, said the same way. */
export type WebImageResult = { kind: 'image'; image: WebImage } | WebPageMiss;

/**
 * Reads a public web page, or an image, for a bot. The adapter, not
 * its caller, owns the rule that only public addresses are reached: every
 * address a host name resolves to, and every redirect, is checked.
 */
export interface WebPagePort {
  fetch(url: string, signal: AbortSignal): Promise<WebPageResult>;
  /**
   * The bytes at `url`, at most `maxBytes` of them: a longer body is refused
   * rather than cut, since half an image is none. What they are is the
   * caller's to judge, by the bytes.
   */
  fetchImage(url: string, maxBytes: number, signal: AbortSignal): Promise<WebImageResult>;
}
