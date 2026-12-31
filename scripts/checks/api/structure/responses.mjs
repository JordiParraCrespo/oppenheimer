import { FileRule } from '../../../lib/rule-check.mjs';

/** `new FooResponseDto()`, or a value forced into one with `as` or `satisfies`. */
const BUILDS_RESPONSE =
  /\bnew\s+[A-Z]\w*ResponseDto\s*\(|\b(?:as|satisfies)\s+[A-Z]\w*ResponseDto\b/;
const MAY_BUILD = /(\.mapper\.ts|\.dto\.ts|\.spec\.ts|\/__tests__\/.*)$/;

/**
 * A response DTO is built in a mapper: anywhere else, the shape drifts from
 * what `toResponse` answers.
 */
export class Responses extends FileRule {
  files() {
    return this.tree.moduleFiles.filter(({ path }) => !MAY_BUILD.test(path));
  }

  *breachesIn({ text }) {
    if (!BUILDS_RESPONSE.test(text)) return;
    yield {
      kind: 'response-dto-outside-mapper',
      says: "builds a response DTO (`new …ResponseDto` or `as …ResponseDto`). A response is built by the module's mapper (`toResponse` or a named method), injected where it is needed",
    };
  }
}
