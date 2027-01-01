import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { evalRepository } from './repository.mjs';

/** Takes the place of `fetch` in the eval. `ANSWER` is a function, and `SAID` the file of what was sent. */
const FAKE_FETCH = `
import { appendFileSync } from 'node:fs';
const textOf = async (body) => {
  if (!(body instanceof FormData)) return body && JSON.parse(body);
  const fields = [...body].map(async ([name, value]) => [name, await new Response(value).text()]);
  return Object.fromEntries(await Promise.all(fields));
};
globalThis.fetch = async (url, { method, headers, body }) => {
  const sent = await textOf(body);
  const { authorization: token, 'content-type': type } = headers;
  const said = { method, url, token, type, sent };
  appendFileSync(SAID, JSON.stringify(said) + String.fromCharCode(10));
  try {
    const answered = ANSWER({ method, path: new URL(url).pathname, sent });
    return new Response(answered && JSON.stringify(answered));
  } catch (error) {
    return new Response(error.message, { status: 503 });
  }
};
`;

/**
 * For the test of an `ApiEval`: a repository with the one in `folder`, where `answer` stands in for the
 * API. It is the source of a function that is given the `method`, the `path` and what was `sent`, and
 * throws to refuse. `said` reads what the API was sent.
 */
export function repositoryWithApi(t, folder, answer) {
  const repository = evalRepository(t, {
    paths: [folder, 'scripts/practices/support'],
    commands: {},
  });
  const said = join(repository.root, '.git/said');
  const constants = `const SAID = ${JSON.stringify(said)};\nconst ANSWER = ${answer};\n`;
  repository.write('.git/api.mjs', `${constants}${FAKE_FETCH}`);
  const NODE_OPTIONS = `--import=${join(repository.root, '.git/api.mjs')}`;
  return {
    ...repository,
    env: { ...repository.env, NODE_OPTIONS },
    said: () =>
      readFileSync(said, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line)),
  };
}
