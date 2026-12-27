/**
 * The comment over code that changed, and the description beside it: the class
 * whose body the change rewrites, the summary of the route it teaches something.
 */
import { byComment } from '../by-comment.mjs';
import { codeAbout, textOf } from '../code.mjs';
import { blocksIn, isCode } from '../sentences.mjs';

/** When less of it changed, the comment is about the rest. */
const SMALLEST_SHARE = 1 / 20;

export default function overChangedCode({ tree, touched, sentences }) {
  const edited = new Set(touched.filter((path) => isCode(path) && tree.before(path) !== null));
  const beside = sentences.filter(({ path }) => edited.has(path));
  return byComment(beside, (path) => {
    const changeOf = changesIn(path, tree.before(path), tree.read(path));
    return (block) => {
      const { changed, size, declaration } = changeOf(block);
      if (changed === 0 || changed / size < SMALLEST_SHARE) return null;
      return {
        strength: changed / Math.sqrt(size),
        why: `the code ${block.kind === 'description' ? 'it describes' : 'under it'} changed`,
        about: declaration,
      };
    };
  });
}

/** How many lines the change writes or takes away of the code that a block is about, and how many there are. */
function changesIn(path, before, now) {
  const [linesBefore, lines] = [before.split('\n'), now.split('\n')];
  const [had, has] = [linesBefore, lines].map((all) => new Set(all.map((line) => line.trim())));
  const codeOf = (all, block) => {
    const code = codeAbout(all, block);
    return { ...code, text: code === null ? [] : textOf(all, code) };
  };
  const lostUnder = new Map(
    blocksIn(path, before).map((block) => [
      saidIn(block),
      codeOf(linesBefore, block).text.filter((line) => !has.has(line)).length,
    ]),
  );
  return (block) => {
    const { text, declaration } = codeOf(lines, block);
    const gained = text.filter((line) => !had.has(line)).length;
    const changed = gained + (lostUnder.get(saidIn(block)) ?? 0);
    return { changed, size: Math.max(1, text.length), declaration };
  };
}

const saidIn = ({ lines }) => lines.map(({ text }) => text.trim()).join(' ');
