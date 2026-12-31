/** What a line can be, as the toolbar offers it. */
const BLOCK_STYLES = ['h1', 'h2', 'h3', 'text', 'bullets', 'numbers'] as const;
export type BlockStyle = (typeof BLOCK_STYLES)[number];

/** What some words in a line can be. */
export const INLINE_STYLES = ['bold', 'italic'] as const;
export type InlineStyle = (typeof INLINE_STYLES)[number];

export type TextStyle = InlineStyle | BlockStyle;
export const TEXT_STYLES: readonly TextStyle[] = [...INLINE_STYLES, ...BLOCK_STYLES];
