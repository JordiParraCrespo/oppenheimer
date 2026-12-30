import { basename } from 'node:path';

/** A file of a checkout, by its path from the root. Its text is read when a rule first asks for it, and kept. */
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
