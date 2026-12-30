/** The characters of one code unit that take two cells of a terminal: Chinese, Japanese, Korean, and some emoji. The others are two units long. */
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|(?=[\u2300-\u2bff])\p{Emoji_Presentation}/gu;

/** How many cells of a terminal a text takes; more than it does for an emoji joined of several. */
export const cellsOf = (text: string) => text.length + (text.match(WIDE)?.length ?? 0);
