import { basename } from 'node:path';

/** A file of a checkout, by its path from the root. It is read once, by the first rule that asks for its text. */
export class SourceFile {
  #checkout;
  #text;

  constructor(checkout, path) {
    this.#checkout = checkout;
    this.path = path;
    this.name = basename(path);
  }

  get text() {
    this.#text ??= this.#checkout.text(this.path);
    return this.#text;
  }

  get lineCount() {
    return this.text.split('\n').length;
  }
}
