/** `text` with its first letter in lower case, for words set inside a sentence; the rest as it is. */
export function uncapitalised(text: string): string {
  return text.charAt(0).toLocaleLowerCase() + text.slice(1);
}
