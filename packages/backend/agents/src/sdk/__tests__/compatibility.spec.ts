/** `@oppenheimer/backend-agents/sdk` keeps what it was first imported for: its values, each the SDK's own, and the host's shape. */
import { join } from 'node:path';
import * as sdk from '@oppenheimer/agents-sdk';
import ts from 'typescript';
import { expect, it } from 'vitest';
import * as entry from '../index';

it('still exports every value it did, each the SDK’s own', () => {
  expect(Object.keys(entry).sort()).toEqual([
    'ModelError',
    'RetryFailoverPolicy',
    'createModelProvider',
    'runBotTurn',
  ]);
  expect(entry.runBotTurn).toBe(sdk.runBotTurn);
  expect(entry.ModelError).toBe(sdk.ModelError);
});

/** A strict consumer written against the first `BotTurnHost`, which always had an account. */
const CONSUMER = `
import { type BotTurnHost, type BotTurnInput, runBotTurn } from '../index';

export interface NamedHost extends BotTurnHost {
  name: string;
}
export const providerOf = (host: BotTurnHost): string => host.account.provider;
export const play = (turn: BotTurnInput, host: NamedHost, signal: AbortSignal) =>
  runBotTurn(turn, host, signal);
`;

it('still compiles a host that reads its account and extends BotTurnHost', () => {
  const file = join(__dirname, 'legacy-consumer.ts');
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.Node16,
    moduleResolution: ts.ModuleResolutionKind.Node16,
    types: ['node'],
  };
  const host = ts.createCompilerHost(options);
  const { fileExists, getSourceFile } = host;
  host.fileExists = (path) => path === file || fileExists(path);
  host.getSourceFile = (path, target, ...rest) =>
    path === file
      ? ts.createSourceFile(path, CONSUMER, target)
      : getSourceFile(path, target, ...rest);
  const program = ts.createProgram([file], options, host);
  const errors = ts.getPreEmitDiagnostics(program, program.getSourceFile(file));
  expect(
    errors.map((e) => `TS${e.code} ${ts.flattenDiagnosticMessageText(e.messageText, ' ')}`),
  ).toEqual([]);
}, 30_000);
