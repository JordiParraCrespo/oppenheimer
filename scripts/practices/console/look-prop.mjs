/**
 * A component takes a part as it is drawn. One that also takes how the part is
 * to look (`statusNoteTone` beside `statusNote`) decides for its caller, and
 * grows another prop for the next look. The two are told by their names: the
 * second starts with the first and ends in a look, or is a switch that is not
 * a state the part is in (`fixOpen` beside `fix`).
 */
import ts from 'typescript';
import { isProduction } from '../support/paths.mjs';

const MARKUP = /^(apps\/web|packages\/frontend\/(web|design-system\/web))\/src\/.*\.tsx$/;

const PART = /^((React\.)?React(Node|Element)|(React\.)?JSX\.Element)$/;
const LOOK = /(Tone|Variant|ClassName|Color|Size|Style)$/;
const STATE = /(Open|Expanded|Active|Selected|Checked|Disabled|Pending|Loading)$/;

/** What a prop's name says past the part it is about, which it may call by its last word (`noteTone`). */
function saidOf(part, name) {
  const lastWord = part.replace(/^.*(?=[A-Z])/, '').toLowerCase();
  const about = [part, lastWord].find((word) => name.startsWith(word)) ?? name;
  return name.slice(about.length);
}

function isLookOf(part, { name, type }) {
  const said = saidOf(part, name.text);
  if (!/^[A-Z]/.test(said)) return false;
  const isSwitch = type?.kind === ts.SyntaxKind.BooleanKeyword && !STATE.test(said);
  return isSwitch || LOOK.test(said);
}

/** Hits each prop that says how another prop of the same type looks. */
function hitLooks({ members }, file) {
  const props = members.filter((member) => ts.isPropertySignature(member) && member.name.text);
  const parts = props.filter(({ type }) => type && PART.test(type.getText()));
  for (const prop of props) {
    const part = parts.find(({ name }) => isLookOf(name.text, prop));
    if (part) file.hit(prop, `\`${prop.name.text}\` says how \`${part.name.text}\` looks`);
  }
}

export default {
  rule: ".agents/rules/frontend-ui.md#Compose, don't configure",
  fix: 'Take the part drawn, its look with it, and drop this prop: the caller passes a component that decides both, the way `kind={<WhatsappStatus … />}` does in apps/web/src/whatsapp/whatsapp-account-row/whatsapp-account-row.tsx.',
  reads: (path) => isProduction(path) && MARKUP.test(path),
  on: { TypeLiteral: hitLooks, InterfaceDeclaration: hitLooks },
};
