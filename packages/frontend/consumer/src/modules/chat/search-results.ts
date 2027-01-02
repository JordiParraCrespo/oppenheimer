import { absoluteUrlSchema } from '@oppenheimer/shared';
import { z } from 'zod';

/**
 * The pages a web search found, read from the call's output when the
 * output carries them as structured data, and only then. Both chats get
 * a tool's output as text and cut (a bot's by the API, a session's by its
 * host), so each provider's shape
 * has its own parser here: it finds the line that holds the JSON by its
 * label, parses it whole and validates it. Anything else (prose, JSON the
 * cut broke, a shape no parser knows) is no sources: the step then shows
 * its raw output, never a guess.
 */

/** A page a web search found. */
export interface SearchResult {
  title: string;
  url: string;
}

/** Only web addresses: a page link never runs script or opens anything else. */
const webUrl = absoluteUrlSchema.refine(
  (url) => url.startsWith('https://') || url.startsWith('http://'),
);

/** The JSON on each of the output's lines that start with `label`, parsed; `undefined` for a broken one. */
function labelledJson(output: string, label: string): unknown[] {
  return output
    .split('\n')
    .filter((row) => row.startsWith(label))
    .map((row) => {
      try {
        return JSON.parse(row.slice(label.length));
      } catch {
        return undefined;
      }
    });
}

/** The pages, once each by address. */
function distinct(results: readonly SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return results.filter((result) => !seen.has(result.url) && seen.add(result.url));
}

/** Every batch's pages; none when a batch does not read whole. A cut between two batches leaves no trace here, so who counts them asks whether the output was cut, and then says at least so many. */
function pagesOf(
  batches: readonly unknown[],
  schema: z.ZodType<SearchResult[]>,
): SearchResult[] | null {
  const parsed = z.array(schema).min(1).safeParse(batches);
  return parsed.success ? distinct(parsed.data.flat()) : null;
}

/**
 * Claude Code's WebSearch: `Web search results for query: "…"`, then a
 * `Links: [{"title":…,"url":…}]` line per batch of results, then the
 * model's summary.
 */
const claudeLinksSchema = z.array(z.object({ title: z.string(), url: webUrl }));

export function claudeWebSearchResults(output: string): SearchResult[] | null {
  return pagesOf(labelledJson(output, 'Links: '), claudeLinksSchema);
}

/**
 * z.ai's `web_search_prime`, as GLM's Anthropic endpoint reports it:
 * `**web_search_prime_result_summary:** [{"text":[{"title","link",…}]}]`.
 * The CLI cuts that array short before the API does, so in practice it
 * rarely parses whole; when it does not, this answers nothing.
 */
const zaiPagesSchema = z
  .array(z.object({ text: z.array(z.object({ title: z.string(), link: webUrl })) }))
  .transform((batches) =>
    batches.flatMap(({ text }) => text.map(({ title, link }) => ({ title, url: link }))),
  );

export function zaiWebSearchResults(output: string): SearchResult[] | null {
  const batches = labelledJson(output, '**web_search_prime_result_summary:** ');
  return pagesOf(batches, zaiPagesSchema);
}

const PARSERS = [claudeWebSearchResults, zaiWebSearchResults];

/** A search's pages, from the first provider shape that reads its output whole; none otherwise. */
export function searchResults(output: string): SearchResult[] {
  for (const parse of PARSERS) {
    const results = parse(output);
    if (results) return results;
  }
  return [];
}
