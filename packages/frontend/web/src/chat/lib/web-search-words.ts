/**
 * What either chat says of a web search, done or running, as a translation
 * key and what its words take: “Searched the web for “bun””, or without the
 * words when the call does not carry them.
 */
export function webSearchWords(query: string | null | undefined, tense: 'done' | 'live') {
  return query
    ? ({ key: `common.chat.tools.${tense}.searchFor`, values: { query } } as const)
    : ({ key: `common.chat.tools.${tense}.search`, values: {} } as const);
}

/** How many pages a search found, of an answer kept whole; of one that was cut, how many at least ("8+ results"). */
export const searchCountKey = (cut: boolean) =>
  cut ? ('common.chat.search.resultsAtLeast' as const) : ('common.chat.search.results' as const);
