/** What the decorators of a class, a method or a field say. */
import ts from 'typescript';
import { calledName, propertyOf } from './statements.mjs';
import { STATUSES } from './statuses.mjs';

/** `ApiResponse`, `ApiOkResponse`: what describes an answer of a route, and no refusal in our own shape. */
export const ANSWER = /^Api(?!Problem)(\w*)Response$/;

export const decoratorCalls = (node) =>
  (ts.getDecorators(node) ?? []).map(({ expression }) => expression).filter(ts.isCallExpression);

/** The same calls, by the decorator's name. */
export const decoratorsOf = (node) =>
  new Map(decoratorCalls(node).map((call) => [calledName(call), call]));

/** What one option of `@ApiOperation({ … })` is set to, as written. */
export const optionOf = (decorator, name) =>
  propertyOf(decorator.arguments[0], name)?.initializer?.getText();

/** The status an answer is described with: `200`, `HttpStatus.OK`, or the one in `ApiOkResponse`. */
export function statusOf(answer) {
  const [, named] = calledName(answer).match(ANSWER);
  const phrase = named.replaceAll(/(?<=[a-z])(?=[A-Z])/g, '_').toUpperCase();
  return STATUSES.get(named ? `HttpStatus.${phrase}` : optionOf(answer, 'status'));
}

/** What describes the answers of a route that went well: each `@ApiResponse({ … })` of its method under 300. */
export const answersOf = (route) =>
  decoratorCalls(route).filter((call) => ANSWER.test(calledName(call)) && statusOf(call) < 300);

/** The class that one names: `ProjectResponseDto`, of `type: [ProjectResponseDto]` too. */
export const classSaid = (answer) => optionOf(answer, 'type')?.match(/\w+(?=\]?$)/)?.[0];
