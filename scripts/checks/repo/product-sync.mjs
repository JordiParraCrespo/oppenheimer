#!/usr/bin/env node
/**
 * A branch that changes a product note also changes what is kept in sync with
 * it: `product/brief.html`, regenerated from the notes, and
 * the log of decisions that changed, `product/decisions.md`. Nothing else notices a note
 * that moved without them.
 *
 * An edit that changes no decision and nothing the brief says (a typo, a
 * link) says so in a commit on the branch, with a trailer:
 *
 *   Product-Sync: fixes a typo in mvp.md; no decision or brief text changes
 *
 * Run: node scripts/checks/repo/product-sync.mjs [--base <ref>]   (default origin/main)
 */
import { Check } from '../../lib/check.mjs';

/** The notes the brief and the decision list are kept in sync with. */
const NOTE = /^product\/(archive\/.+|roadmap)\.md$/;
const BRIEF = 'product/brief.html';
const DECISIONS = 'product/decisions.md';
const TRAILER = /^Product-Sync:[ \t]*\S/m;

/**
 * @param {{ changed: string[], messages: string[] }} branch the files the branch
 *   changes against its base, and its commit messages
 * @returns {string[]} what is out of sync, empty when nothing is
 */
export function productSyncProblems({ changed, messages }) {
  const notes = changed.filter((path) => NOTE.test(path));
  if (notes.length === 0) return [];
  if (messages.some((message) => TRAILER.test(message))) return [];
  const missing = [BRIEF, DECISIONS].filter((path) => !changed.includes(path));
  if (missing.length === 0) return [];
  return [
    `${notes.join(', ')} changed, but ${missing.join(' and ')} did not. ` +
      `Regenerate the brief and add the decision's line, or say why neither changes ` +
      `in a commit trailer: "Product-Sync: <why>".`,
  ];
}

export class ProductSync extends Check {
  name = 'Product sync';
  options = { base: { type: 'string', default: 'origin/main' } };

  problems() {
    const { base } = this.asked;
    let from;
    try {
      from = this.checkout.git('merge-base', 'HEAD', base).trim();
    } catch {
      this.skipped = `no ${base} to compare with; skipped`;
      return [];
    }
    return productSyncProblems({
      changed: this.checkout
        .git('diff', '--name-only', `${from}...HEAD`)
        .split('\n')
        .filter(Boolean),
      messages: this.checkout.git('log', '--format=%B%x00', `${from}..HEAD`).split('\0'),
    });
  }

  summary() {
    return this.skipped ?? 'the brief and the decision list move with the notes';
  }
}

await ProductSync.runIfMain(import.meta.url);
