import type { Provider } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import {
  BOT_DOCUMENT_READER,
  BOT_DOCUMENT_REPOSITORY,
  BOT_HOME_READER,
  BOT_MEMORY_FACT_READER,
  BOT_MEMORY_FACT_REPOSITORY,
  BOT_NAME_READER,
  BOT_REPOSITORY,
  BOT_TURN_READER,
  MODEL_PROVIDER_CREDENTIAL_REPOSITORY,
  MODEL_PROVIDER_KEY_READER,
} from '../bots.di-tokens';
import { BotsModule } from '../bots.module';

const providers: Provider[] = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, BotsModule);

describe('BotsModule', () => {
  // What breaks this: a reader bound to another repository. Its token is a
  // symbol, so the compiler sees nothing, and the first read calls a method
  // that is not there.
  it.each([
    [BOT_NAME_READER, BOT_REPOSITORY],
    [BOT_TURN_READER, BOT_REPOSITORY],
    [BOT_HOME_READER, BOT_REPOSITORY],
    [BOT_DOCUMENT_READER, BOT_DOCUMENT_REPOSITORY],
    [BOT_MEMORY_FACT_READER, BOT_MEMORY_FACT_REPOSITORY],
    [MODEL_PROVIDER_KEY_READER, MODEL_PROVIDER_CREDENTIAL_REPOSITORY],
  ])('answers %s from the repository that has its rows', (reader, repository) => {
    expect(providers).toContainEqual({ provide: reader, useExisting: repository });
  });
});
