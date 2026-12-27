/**
 * The generated client expects the status and the class that a route's `@ApiResponse` describes,
 * and nothing compares the two with what the route sends: the client is wrong, and compiles.
 */
import { ANSWER, decoratorCalls, decoratorsOf, optionOf } from './support/decorators.mjs';
import { isApi, isProduction } from './support/paths.mjs';
import { calledName } from './support/statements.mjs';
import { STATUSES } from './support/statuses.mjs';

/** What a route sends that no class describes: nothing, a file's bytes, a stream of events. */
const SHAPELESS = /^(void|StreamableFile|Observable)\b/;

const CLASS_OF_ANSWERS = /^\w+Dto(\[\])?$/;

/** The status an answer is described with: `200`, `HttpStatus.OK`, or the one in `ApiOkResponse`. */
function statusOf(answer) {
  const [, named] = calledName(answer).match(ANSWER);
  const phrase = named.replaceAll(/(?<=[a-z])(?=[A-Z])/g, '_').toUpperCase();
  return STATUSES.get(named ? `HttpStatus.${phrase}` : optionOf(answer, 'status'));
}

/** The status Nest sends: a `@Post` creates something, unless it says otherwise. */
function statusSent(decorators) {
  const said = decorators.get('HttpCode');
  if (said) return STATUSES.get(said.arguments[0]?.getText());
  return decorators.has('Post') ? 201 : 200;
}

/** The class an answer is described with, if it names one: `ProjectResponseDto[]` for a list. */
function shapeSaid(answer) {
  const type = optionOf(answer, 'type');
  const isList = type?.includes('[') || optionOf(answer, 'isArray') === 'true';
  const name = type?.match(/\w+(?=\]?$)/)?.[0];
  return name && isList ? `${name}[]` : name;
}

/** The class a method answers with: `ProjectResponseDto[]` of `Promise<ProjectResponseDto[] | null>`. */
const shapeSent = (route) =>
  route.type
    ?.getText()
    .replace(/^Promise<(.*)>$/s, '$1')
    .replaceAll(/ \| (null|undefined)\b/g, '');

function untrueStatus(answers, sent) {
  const said = answers.map(statusOf);
  if (!sent || said.includes(sent)) return null;
  return `it sends a ${sent} and describes a ${said.join(' and a ')}`;
}

/** `Promise<AutomationLimits>` is a type that has the same fields as the class describing it. */
const isSameShape = (said, sent) =>
  CLASS_OF_ANSWERS.test(sent) ? said === sent : said.endsWith('[]') === sent.endsWith('[]');

function untrueShape(answers, sent) {
  const isDrawnByHand = answers.some((answer) =>
    ['schema', 'content'].some((option) => optionOf(answer, option)),
  );
  if (!sent || SHAPELESS.test(sent) || isDrawnByHand) return null;
  const said = answers.map(shapeSaid).filter(Boolean);
  if (said.some((shape) => isSameShape(shape, sent))) return null;
  return `it answers ${sent} and describes ${said.join(' and ') || 'no `type`'}`;
}

export default {
  rule: '.agents/rules/api-config.md#Swagger decorators required',
  fix:
    'Describe what is sent: the status, 201 for a `@Post` with no `@HttpCode`, and as the `type` the class that is ' +
    'answered, as apps/api/src/projects/commands/create-project/create-project.http.controller.ts does. ' +
    'The `type` of a list is `[ProjectResponseDto]`.',
  reads: (path) => isApi(path) && isProduction(path),
  on: {
    MethodDeclaration(node, file) {
      const answers = decoratorCalls(node)
        .filter((call) => ANSWER.test(calledName(call)))
        .filter((answer) => statusOf(answer) < 300);
      if (answers.length === 0) return;
      const untrue = [
        untrueStatus(answers, statusSent(decoratorsOf(node))),
        untrueShape(answers, shapeSent(node)),
      ];
      for (const what of untrue.filter(Boolean)) file.hit(node.name, what);
    },
  },
};
