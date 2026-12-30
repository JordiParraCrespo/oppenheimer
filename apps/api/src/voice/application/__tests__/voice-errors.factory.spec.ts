import { AppError, type NamedAppErrorClass } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { expectVoiceError, voiceProblemOf } from '../../__tests__/voice-errors.spec-support';
import { VoiceErrors } from '../../domain/voice.errors';
import * as factory from '../voice-errors.factory';
import { VoiceSynthesisNotConfiguredError } from '../voice-errors.factory';

/**
 * The named voice errors are `AppError`s of their `VoiceErrors` entry and nothing more:
 * the catalog stays the one definition of each code, and a client reads the same
 * problem whichever raised it. The handler and provider specs prove which path raises
 * which.
 */

type FactoryExport = (typeof factory)[keyof typeof factory];
const isNamedError = (value: FactoryExport): value is NamedAppErrorClass =>
  value.prototype instanceof AppError;

const NAMED = Object.entries(factory).flatMap(([name, value]): [string, NamedAppErrorClass][] => {
  if (!/^Voice\w+Error$/.test(name)) return [];
  if (!isNamedError(value)) throw new Error(`${name} is not an AppError class`);
  return [[name, value]];
});
const ENTRIES = Object.values(VoiceErrors);

describe('the named voice errors', () => {
  it('are found, so the checks below cannot pass by matching nothing', () => {
    expect(NAMED.length).toBeGreaterThanOrEqual(5);
  });

  it.each(NAMED)('%s carries the name it is exported under', (exportName, Named) => {
    expect(Named.name).toBe(exportName);
    expect(new Named().name).toBe(exportName);
  });

  it.each(NAMED)(
    '%s raises exactly one catalog entry, with everything it is given',
    (_name, Named) => {
      const definition = ENTRIES.find((entry) => entry.code === new Named().code);
      if (!definition) throw new Error(`${new Named().code} is not a VoiceErrors entry`);
      const options = {
        detail: 'this time',
        extensions: { provider: 'openai' },
        cause: new Error('x'),
      };

      expectVoiceError(new Named(options), Named, definition, options);
    },
  );

  it('gives each class its own code', () => {
    const codes = NAMED.map(([, Named]) => new Named().code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('renders the problem document a client already reads, and a plain AppError of the entry the same', () => {
    const named = new VoiceSynthesisNotConfiguredError();
    const plain = new AppError(VoiceErrors.SYNTHESIS_NOT_CONFIGURED);

    expect(voiceProblemOf(named)).toMatchObject({
      type: 'https://oppenheimer.dev/errors#voice_008',
      title: 'Speech synthesis is not set up for this workspace',
      status: 409,
      code: 'VOICE_008',
    });
    expect(plain).not.toBeInstanceOf(VoiceSynthesisNotConfiguredError);
    expect(voiceProblemOf(plain)).toEqual(voiceProblemOf(named));
  });
});
