/** One of our ids declared as a plain string, so any other id can be passed in its place. */
import ts from 'typescript';
import { isApi, isProduction } from './support/paths.mjs';

/** What each id's type is, by how the name of a value that holds one ends. */
const TYPES = new Map([
  ['user', 'UserId'],
  ['organization', 'OrganizationId'],
  ['project', 'ProjectId'],
  ['bot', 'BotId'],
  ['session', 'SessionId'],
  ['host', 'HostId'],
  ['automation', 'AutomationId'],
]);
const KINDS = [...TYPES.keys()];
const LATER_WORD = KINDS.map((kind) => kind[0].toUpperCase() + kind.slice(1));
const OUR_ID = new RegExp(`(?:^(${KINDS.join('|')})|(${LATER_WORD.join('|')}))Ids?$`);

/** Ids that another system gave: a chat app’s, a git host’s, an agent’s own. */
const THEIRS =
  /^(owner)?(slack|telegram|github|external|cloud|agent|auth)(User|Session)Ids?$|^botUserId$/i;

/** Where a session is a sign-in and not a work session. */
const SIGN_INS = /^apps\/api\/src\/(auth|profile|admin|users|database)\//;

/** Whether a type is a string, or one that may be missing, or a list or set of them. */
function isText(type) {
  if (!type) return false;
  if (type.kind === ts.SyntaxKind.StringKeyword) return true;
  if (ts.isUnionTypeNode(type)) return type.types.some(isText);
  if (ts.isTypeOperatorNode(type) || ts.isParenthesizedTypeNode(type)) return isText(type.type);
  if (ts.isArrayTypeNode(type)) return isText(type.elementType);
  const isHolder =
    ts.isTypeReferenceNode(type) && /^(Readonly)?(Set|Array)$/.test(type.typeName.getText());
  return isHolder && isText(type.typeArguments?.[0]);
}

function check(node, file) {
  const name = ts.isIdentifier(node.name) ? node.name.text : '';
  const [, first, later] = name.match(OUR_ID) ?? [];
  const kind = (first ?? later)?.toLowerCase();
  if (!kind || !isText(node.type) || THEIRS.test(name)) return;
  if (kind === 'session' && SIGN_INS.test(file.path)) return;
  file.hit(node, `${name}, a string: ${TYPES.get(kind)}`);
}

export default {
  rule: '.agents/rules/readable-code.md#Types',
  fix: 'Declare it with its type from `packages/shared/src/schemas/ids.ts` (`BotId`). Where the string comes from outside, parse it there with that file’s schema (`botIdSchema`); a new one is `newId()`.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path),
  on: {
    PropertySignature: check,
    PropertyDeclaration: check,
    Parameter: check,
    GetAccessor: check,
  },
};
