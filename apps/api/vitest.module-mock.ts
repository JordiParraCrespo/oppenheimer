/**
 * The calls that replace a module for every later file in the same graph, so the
 * file that makes one cannot share its graph.
 *
 * Whitespace and line breaks may sit anywhere in the call (`vi\n  .mock(`).
 * `vi.hoisted` replaces nothing on its own; it only feeds a `vi.mock` factory.
 */
export const MODULE_MOCK = /\bvi\s*\.\s*(?:mock|doMock|unmock|doUnmock)\s*\(/;
