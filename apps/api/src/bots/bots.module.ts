import { Module, type NestModule, type Provider, type Type } from '@nestjs/common';
import { ApplicationConfig, HttpAdapterHost } from '@nestjs/core';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { createBotEngine } from '@oppenheimer/backend-agents';
import { AuthzModule as AuthzKernelModule } from '@oppenheimer/backend-authz';
import { configKeySealer } from '@oppenheimer/backend-core';
import { BOT_HOME_BUNDLE_MAX_BYTES } from '@oppenheimer/shared/protocol';
import { mountRawBodyParser } from '../config/raw-body-parser';
import { sealingKeyBytes } from '../config/sealing-key';
import { HostsModule } from '../hosts/hosts.module';
import { LinksModule } from '../links/links.module';
import { BotCopyRegistry } from './application/bot-copy.registry';
import { BotLookupResolver } from './application/bot-lookup.resolver';
import { BotMemoryClearRegistry } from './application/bot-memory-clear.registry';
import { BotComputerResolver } from './application/home/bot-computer.resolver';
import { BotHomeDocumentPolicy } from './application/home/bot-home-document.policy';
import { ChatgptCredentialResolver } from './application/model-access/chatgpt-credential.resolver';
import { ModelProviderResolver } from './application/model-access/model-provider.resolver';
import { NewBotProviderResolver } from './application/model-access/new-bot-provider.resolver';
import { TurnCredentialsResolver } from './application/model-access/turn-credentials.resolver';
import { UtilityLlmResolver } from './application/model-access/utility-llm.resolver';
import {
  BOT_CHAT_STATE_REPOSITORY,
  BOT_DOCUMENT_READER,
  BOT_DOCUMENT_REPOSITORY,
  BOT_GROUP_REPOSITORY,
  BOT_HOME_BUNDLES,
  BOT_HOME_FILES,
  BOT_HOME_READER,
  BOT_LOOKUP,
  BOT_MEMORY_FACT_READER,
  BOT_MEMORY_FACT_REPOSITORY,
  BOT_MEMORY_REWRITE_REPOSITORY,
  BOT_NAME_READER,
  BOT_REPOSITORY,
  BOT_SKILL_REPOSITORY,
  BOT_TURN_READER,
  CHATGPT_AUTH,
  MODEL_PROVIDER_CREDENTIAL_REPOSITORY,
  MODEL_PROVIDER_KEY_READER,
  PERSON_MEMORY_REPOSITORY,
  PROVIDER_KEY_SEALER,
  TURN_CREDENTIALS,
  UTILITY_ENGINE,
  UTILITY_LLM,
  UTILITY_MODEL_SETTINGS_REPOSITORY,
} from './bots.di-tokens';
import { BotResource } from './bots.resource';
import { AcknowledgeBotCommandHandler } from './commands/acknowledge-bot/acknowledge-bot.command-handler';
import { AcknowledgeBotHttpController } from './commands/acknowledge-bot/acknowledge-bot.http.controller';
import { AddModelProviderKeyCommandHandler } from './commands/add-model-provider-key/add-model-provider-key.command-handler';
import { AddModelProviderKeyHttpController } from './commands/add-model-provider-key/add-model-provider-key.http.controller';
import { ClearBotMemoryCommandHandler } from './commands/clear-bot-memory/clear-bot-memory.command-handler';
import { ClearBotMemoryHttpController } from './commands/clear-bot-memory/clear-bot-memory.http.controller';
import { CreateBotCommandHandler } from './commands/create-bot/create-bot.command-handler';
import { CreateBotHttpController } from './commands/create-bot/create-bot.http.controller';
import { CreateBotGroupCommandHandler } from './commands/create-bot-group/create-bot-group.command-handler';
import { CreateBotGroupHttpController } from './commands/create-bot-group/create-bot-group.http.controller';
import { CreateBotMemoryFactCommandHandler } from './commands/create-bot-memory-fact/create-bot-memory-fact.command-handler';
import { CreateBotMemoryFactHttpController } from './commands/create-bot-memory-fact/create-bot-memory-fact.http.controller';
import { CreateBotSkillCommandHandler } from './commands/create-bot-skill/create-bot-skill.command-handler';
import { CreateBotSkillHttpController } from './commands/create-bot-skill/create-bot-skill.http.controller';
import { DeleteBotCommandHandler } from './commands/delete-bot/delete-bot.command-handler';
import { DeleteBotHttpController } from './commands/delete-bot/delete-bot.http.controller';
import { DeleteBotGroupCommandHandler } from './commands/delete-bot-group/delete-bot-group.command-handler';
import { DeleteBotGroupHttpController } from './commands/delete-bot-group/delete-bot-group.http.controller';
import { DeleteBotMemoryFactCommandHandler } from './commands/delete-bot-memory-fact/delete-bot-memory-fact.command-handler';
import { DeleteBotMemoryFactHttpController } from './commands/delete-bot-memory-fact/delete-bot-memory-fact.http.controller';
import { DeleteBotSkillCommandHandler } from './commands/delete-bot-skill/delete-bot-skill.command-handler';
import { DeleteBotSkillHttpController } from './commands/delete-bot-skill/delete-bot-skill.http.controller';
import { DeleteModelProviderCredentialCommandHandler } from './commands/delete-model-provider-credential/delete-model-provider-credential.command-handler';
import { DeleteModelProviderCredentialHttpController } from './commands/delete-model-provider-credential/delete-model-provider-credential.http.controller';
import { DeleteModelProviderKeyCommandHandler } from './commands/delete-model-provider-key/delete-model-provider-key.command-handler';
import { DeleteModelProviderKeyHttpController } from './commands/delete-model-provider-key/delete-model-provider-key.http.controller';
import { DuplicateBotCommandHandler } from './commands/duplicate-bot/duplicate-bot.command-handler';
import { DuplicateBotHttpController } from './commands/duplicate-bot/duplicate-bot.http.controller';
import { KeepBotHomeCommandHandler } from './commands/keep-bot-home/keep-bot-home.command-handler';
import { KeepBotHomeHttpController } from './commands/keep-bot-home/keep-bot-home.http.controller';
import { PollChatgptLoginCommandHandler } from './commands/poll-chatgpt-login/poll-chatgpt-login.command-handler';
import { PollChatgptLoginHttpController } from './commands/poll-chatgpt-login/poll-chatgpt-login.http.controller';
import { PutModelProviderCredentialCommandHandler } from './commands/put-model-provider-credential/put-model-provider-credential.command-handler';
import { PutModelProviderCredentialHttpController } from './commands/put-model-provider-credential/put-model-provider-credential.http.controller';
import { RecordBotHomeBackupCommandHandler } from './commands/record-bot-home-backup/record-bot-home-backup.command-handler';
import { ReplaceModelProviderKeyCommandHandler } from './commands/replace-model-provider-key/replace-model-provider-key.command-handler';
import { ReplaceModelProviderKeyHttpController } from './commands/replace-model-provider-key/replace-model-provider-key.http.controller';
import { RevertBotDocumentCommandHandler } from './commands/revert-bot-document/revert-bot-document.command-handler';
import { RevertBotDocumentHttpController } from './commands/revert-bot-document/revert-bot-document.http.controller';
import { SaveBotMemoryCommandHandler } from './commands/save-bot-memory/save-bot-memory.command-handler';
import { SaveBotMemoryHttpController } from './commands/save-bot-memory/save-bot-memory.http.controller';
import { SetDefaultModelProviderCommandHandler } from './commands/set-default-model-provider/set-default-model-provider.command-handler';
import { SetDefaultModelProviderHttpController } from './commands/set-default-model-provider/set-default-model-provider.http.controller';
import { StartChatgptLoginCommandHandler } from './commands/start-chatgpt-login/start-chatgpt-login.command-handler';
import { StartChatgptLoginHttpController } from './commands/start-chatgpt-login/start-chatgpt-login.http.controller';
import { UpdateBotCommandHandler } from './commands/update-bot/update-bot.command-handler';
import { UpdateBotHttpController } from './commands/update-bot/update-bot.http.controller';
import { UpdateBotDocumentCommandHandler } from './commands/update-bot-document/update-bot-document.command-handler';
import { UpdateBotDocumentHttpController } from './commands/update-bot-document/update-bot-document.http.controller';
import { UpdateBotGroupCommandHandler } from './commands/update-bot-group/update-bot-group.command-handler';
import { UpdateBotGroupHttpController } from './commands/update-bot-group/update-bot-group.http.controller';
import { UpdateBotMemoryFactCommandHandler } from './commands/update-bot-memory-fact/update-bot-memory-fact.command-handler';
import { UpdateBotMemoryFactHttpController } from './commands/update-bot-memory-fact/update-bot-memory-fact.http.controller';
import { UpdateBotSkillCommandHandler } from './commands/update-bot-skill/update-bot-skill.command-handler';
import { UpdateBotSkillHttpController } from './commands/update-bot-skill/update-bot-skill.http.controller';
import { UpdatePersonAboutCommandHandler } from './commands/update-person-about/update-person-about.command-handler';
import { UpdatePersonAboutHttpController } from './commands/update-person-about/update-person-about.http.controller';
import { UpdateUtilityModelCommandHandler } from './commands/update-utility-model/update-utility-model.command-handler';
import { UpdateUtilityModelHttpController } from './commands/update-utility-model/update-utility-model.http.controller';
import { BotMapper } from './database/bot.mapper';
import { BotOrmEntity } from './database/bot.orm-entity';
import { BotRepository } from './database/bot.repository';
import { BotChatStateRepository } from './database/bot-chat-state.repository';
import type { BotCopyRepositoryPort } from './database/bot-copy.repository.port';
import { BotDocumentMapper } from './database/bot-document.mapper';
import { BotDocumentOrmEntity } from './database/bot-document.orm-entity';
import { BotDocumentRepository } from './database/bot-document.repository';
import { BotDocumentRevisionOrmEntity } from './database/bot-document-revision.orm-entity';
import { BotGroupMapper } from './database/bot-group.mapper';
import { BotGroupOrmEntity } from './database/bot-group.orm-entity';
import { BotGroupRepository } from './database/bot-group.repository';
import type { BotMemoryClearRepositoryPort } from './database/bot-memory-clear.repository.port';
import { BotMemoryFactMapper } from './database/bot-memory-fact.mapper';
import { BotMemoryFactOrmEntity } from './database/bot-memory-fact.orm-entity';
import { BotMemoryFactRepository } from './database/bot-memory-fact.repository';
import { BotMemoryRewriteRepository } from './database/bot-memory-rewrite.repository';
import { BotSkillMapper } from './database/bot-skill.mapper';
import { BotSkillOrmEntity } from './database/bot-skill.orm-entity';
import { BotSkillRepository } from './database/bot-skill.repository';
import { ModelProviderCredentialMapper } from './database/model-provider-credential.mapper';
import { ModelProviderCredentialOrmEntity } from './database/model-provider-credential.orm-entity';
import { ModelProviderCredentialRepository } from './database/model-provider-credential.repository';
import { PersonMemoryMapper } from './database/person-memory.mapper';
import { PersonMemoryOrmEntity } from './database/person-memory.orm-entity';
import { PersonMemoryRepository } from './database/person-memory.repository';
import { UtilityModelSettingsOrmEntity } from './database/utility-model-settings.orm-entity';
import { UtilityModelSettingsRepository } from './database/utility-model-settings.repository';
import { BotDocumentResponseMapper } from './dtos/bot-document-response.mapper';
import { BotGroupResponseMapper } from './dtos/bot-group-response.mapper';
import { BotMemoryFactResponseMapper } from './dtos/bot-memory-fact-response.mapper';
import { BotResponseMapper } from './dtos/bot-response.mapper';
import { BotSkillResponseMapper } from './dtos/bot-skill-response.mapper';
import { ChatgptSignInResponseMapper } from './dtos/chatgpt-sign-in-response.mapper';
import { ModelProviderCredentialResponseMapper } from './dtos/model-provider-credential-response.mapper';
import { PersonMemoryResponseMapper } from './dtos/person-memory-response.mapper';
import { OpenAiChatgptAuthAdapter } from './infrastructure/openai-chatgpt-auth.adapter';
import { RelayBotHomeFilesAdapter } from './infrastructure/relay-bot-home-files.adapter';
import { StorageBotHomeBundlesAdapter } from './infrastructure/storage-bot-home-bundles.adapter';
import { FindBotHttpController } from './queries/find-bot/find-bot.http.controller';
import { FindBotQueryHandler } from './queries/find-bot/find-bot.query-handler';
import { FindBotComputerHttpController } from './queries/find-bot-computer/find-bot-computer.http.controller';
import { FindBotComputerQueryHandler } from './queries/find-bot-computer/find-bot-computer.query-handler';
import { FindBotComputerFileHttpController } from './queries/find-bot-computer-file/find-bot-computer-file.http.controller';
import { FindBotComputerFileQueryHandler } from './queries/find-bot-computer-file/find-bot-computer-file.query-handler';
import { FindBotDocumentQueryHandler } from './queries/find-bot-document/find-bot-document.query-handler';
import { FindBotDocumentRevisionsHttpController } from './queries/find-bot-document-revisions/find-bot-document-revisions.http.controller';
import { FindBotDocumentRevisionsQueryHandler } from './queries/find-bot-document-revisions/find-bot-document-revisions.query-handler';
import { FindBotDocumentsHttpController } from './queries/find-bot-documents/find-bot-documents.http.controller';
import { FindBotDocumentsQueryHandler } from './queries/find-bot-documents/find-bot-documents.query-handler';
import { FindBotGroupQueryHandler } from './queries/find-bot-group/find-bot-group.query-handler';
import { FindBotGroupsHttpController } from './queries/find-bot-groups/find-bot-groups.http.controller';
import { FindBotGroupsQueryHandler } from './queries/find-bot-groups/find-bot-groups.query-handler';
import { FindBotHomeHttpController } from './queries/find-bot-home/find-bot-home.http.controller';
import { FindBotHomeQueryHandler } from './queries/find-bot-home/find-bot-home.query-handler';
import { FindBotJobLogHttpController } from './queries/find-bot-job-log/find-bot-job-log.http.controller';
import { FindBotJobLogQueryHandler } from './queries/find-bot-job-log/find-bot-job-log.query-handler';
import { FindBotMemoryHttpController } from './queries/find-bot-memory/find-bot-memory.http.controller';
import { FindBotMemoryQueryHandler } from './queries/find-bot-memory/find-bot-memory.query-handler';
import { FindBotMemoryFactQueryHandler } from './queries/find-bot-memory-fact/find-bot-memory-fact.query-handler';
import { FindBotMemoryPageHttpController } from './queries/find-bot-memory-page/find-bot-memory-page.http.controller';
import { FindBotMemoryPageQueryHandler } from './queries/find-bot-memory-page/find-bot-memory-page.query-handler';
import { FindBotSkillQueryHandler } from './queries/find-bot-skill/find-bot-skill.query-handler';
import { FindBotSkillsHttpController } from './queries/find-bot-skills/find-bot-skills.http.controller';
import { FindBotSkillsQueryHandler } from './queries/find-bot-skills/find-bot-skills.query-handler';
import { FindBotsHttpController } from './queries/find-bots/find-bots.http.controller';
import { FindBotsQueryHandler } from './queries/find-bots/find-bots.query-handler';
import { FindModelProviderCredentialsHttpController } from './queries/find-model-provider-credentials/find-model-provider-credentials.http.controller';
import { FindModelProviderCredentialsQueryHandler } from './queries/find-model-provider-credentials/find-model-provider-credentials.query-handler';
import { FindPersonAboutHttpController } from './queries/find-person-about/find-person-about.http.controller';
import { FindPersonAboutQueryHandler } from './queries/find-person-about/find-person-about.query-handler';
import { FindPersonFactsHttpController } from './queries/find-person-facts/find-person-facts.http.controller';
import { FindPersonFactsQueryHandler } from './queries/find-person-facts/find-person-facts.query-handler';
import { FindSoleBotsByNameQueryHandler } from './queries/find-sole-bots-by-name/find-sole-bots-by-name.query-handler';
import { FindUtilityModelHttpController } from './queries/find-utility-model/find-utility-model.http.controller';
import { FindUtilityModelQueryHandler } from './queries/find-utility-model/find-utility-model.query-handler';

const httpControllers = [
  KeepBotHomeHttpController,
  FindBotHomeHttpController,
  FindBotsHttpController,
  CreateBotHttpController,
  DuplicateBotHttpController,
  FindBotHttpController,
  UpdateBotHttpController,
  AcknowledgeBotHttpController,
  DeleteBotHttpController,
  FindBotDocumentsHttpController,
  UpdateBotDocumentHttpController,
  FindBotDocumentRevisionsHttpController,
  RevertBotDocumentHttpController,
  FindBotMemoryHttpController,
  FindBotMemoryPageHttpController,
  FindPersonAboutHttpController,
  FindPersonFactsHttpController,
  UpdatePersonAboutHttpController,
  CreateBotMemoryFactHttpController,
  ClearBotMemoryHttpController,
  SaveBotMemoryHttpController,
  UpdateBotMemoryFactHttpController,
  DeleteBotMemoryFactHttpController,
  FindBotSkillsHttpController,
  FindBotComputerHttpController,
  FindBotComputerFileHttpController,
  FindBotJobLogHttpController,
  CreateBotSkillHttpController,
  UpdateBotSkillHttpController,
  DeleteBotSkillHttpController,
  FindBotGroupsHttpController,
  CreateBotGroupHttpController,
  UpdateBotGroupHttpController,
  DeleteBotGroupHttpController,
  FindModelProviderCredentialsHttpController,
  FindUtilityModelHttpController,
  UpdateUtilityModelHttpController,
  PutModelProviderCredentialHttpController,
  DeleteModelProviderCredentialHttpController,
  AddModelProviderKeyHttpController,
  ReplaceModelProviderKeyHttpController,
  DeleteModelProviderKeyHttpController,
  SetDefaultModelProviderHttpController,
  StartChatgptLoginHttpController,
  PollChatgptLoginHttpController,
];

const commandHandlers: Provider[] = [
  CreateBotCommandHandler,
  DuplicateBotCommandHandler,
  UpdateBotCommandHandler,
  AcknowledgeBotCommandHandler,
  DeleteBotCommandHandler,
  CreateBotGroupCommandHandler,
  UpdateBotGroupCommandHandler,
  DeleteBotGroupCommandHandler,
  UpdateBotDocumentCommandHandler,
  RecordBotHomeBackupCommandHandler,
  KeepBotHomeCommandHandler,
  RevertBotDocumentCommandHandler,
  CreateBotMemoryFactCommandHandler,
  UpdateBotMemoryFactCommandHandler,
  DeleteBotMemoryFactCommandHandler,
  ClearBotMemoryCommandHandler,
  SaveBotMemoryCommandHandler,
  UpdatePersonAboutCommandHandler,
  CreateBotSkillCommandHandler,
  UpdateBotSkillCommandHandler,
  DeleteBotSkillCommandHandler,
  PutModelProviderCredentialCommandHandler,
  DeleteModelProviderCredentialCommandHandler,
  AddModelProviderKeyCommandHandler,
  ReplaceModelProviderKeyCommandHandler,
  DeleteModelProviderKeyCommandHandler,
  SetDefaultModelProviderCommandHandler,
  StartChatgptLoginCommandHandler,
  PollChatgptLoginCommandHandler,
];

const queryHandlers: Provider[] = [
  FindBotsQueryHandler,
  FindSoleBotsByNameQueryHandler,
  FindBotQueryHandler,
  FindBotHomeQueryHandler,
  FindBotGroupsQueryHandler,
  FindBotGroupQueryHandler,
  FindBotDocumentsQueryHandler,
  FindBotDocumentQueryHandler,
  FindBotDocumentRevisionsQueryHandler,
  FindBotMemoryQueryHandler,
  FindBotMemoryPageQueryHandler,
  FindBotMemoryFactQueryHandler,
  FindPersonAboutQueryHandler,
  FindPersonFactsQueryHandler,
  FindBotSkillsQueryHandler,
  FindBotComputerQueryHandler,
  FindBotComputerFileQueryHandler,
  FindBotJobLogQueryHandler,
  FindBotSkillQueryHandler,
  FindModelProviderCredentialsQueryHandler,
  FindUtilityModelQueryHandler,
  UpdateUtilityModelCommandHandler,
];

/**
 * Bots: who a bot is, the sidebar groups, its soul and instructions with their
 * history, what it remembers, and the workspace's model provider keys it runs
 * on.
 */
@Module({
  imports: [
    CqrsModule,
    TypeOrmModule.forFeature([
      BotOrmEntity,
      BotGroupOrmEntity,
      BotDocumentOrmEntity,
      BotDocumentRevisionOrmEntity,
      BotMemoryFactOrmEntity,
      PersonMemoryOrmEntity,
      BotSkillOrmEntity,
      ModelProviderCredentialOrmEntity,
      UtilityModelSettingsOrmEntity,
    ]),
    AuthzKernelModule.forFeature([BotResource]),
    // A home host is one the caller may use, asked through the hosts module's port.
    HostsModule,
    // A document edit for a bot that works on its host is written there first.
    LinksModule,
  ],
  controllers: [...httpControllers],
  providers: [
    ...commandHandlers,
    ...queryHandlers,
    BotMapper,
    BotResponseMapper,
    BotGroupMapper,
    BotGroupResponseMapper,
    BotDocumentMapper,
    BotDocumentResponseMapper,
    BotMemoryFactMapper,
    BotMemoryFactResponseMapper,
    PersonMemoryMapper,
    PersonMemoryResponseMapper,
    BotSkillMapper,
    BotSkillResponseMapper,
    BotLookupResolver,
    BotHomeDocumentPolicy,
    BotComputerResolver,
    ModelProviderCredentialMapper,
    ModelProviderCredentialResponseMapper,
    ChatgptSignInResponseMapper,
    ModelProviderResolver,
    NewBotProviderResolver,
    ChatgptCredentialResolver,
    configKeySealer(PROVIDER_KEY_SEALER, {
      configKey: 'bots.providerKey',
      envName: 'BOTS_PROVIDER_KEY',
      keyOf: sealingKeyBytes,
    }),
    { provide: CHATGPT_AUTH, useClass: OpenAiChatgptAuthAdapter },
    TurnCredentialsResolver,
    UtilityLlmResolver,
    { provide: UTILITY_MODEL_SETTINGS_REPOSITORY, useClass: UtilityModelSettingsRepository },
    { provide: UTILITY_ENGINE, useFactory: () => createBotEngine() },
    { provide: UTILITY_LLM, useExisting: UtilityLlmResolver },
    { provide: TURN_CREDENTIALS, useExisting: TurnCredentialsResolver },
    {
      provide: MODEL_PROVIDER_CREDENTIAL_REPOSITORY,
      useClass: ModelProviderCredentialRepository,
    },
    { provide: BOT_REPOSITORY, useClass: BotRepository },
    { provide: BOT_NAME_READER, useExisting: BOT_REPOSITORY },
    { provide: BOT_GROUP_REPOSITORY, useClass: BotGroupRepository },
    { provide: BOT_DOCUMENT_REPOSITORY, useClass: BotDocumentRepository },
    { provide: BOT_MEMORY_FACT_REPOSITORY, useClass: BotMemoryFactRepository },
    { provide: BOT_MEMORY_REWRITE_REPOSITORY, useClass: BotMemoryRewriteRepository },
    { provide: BOT_CHAT_STATE_REPOSITORY, useClass: BotChatStateRepository },
    { provide: PERSON_MEMORY_REPOSITORY, useClass: PersonMemoryRepository },
    { provide: BOT_SKILL_REPOSITORY, useClass: BotSkillRepository },
    { provide: BOT_LOOKUP, useExisting: BotLookupResolver },
    { provide: BOT_TURN_READER, useExisting: BOT_REPOSITORY },
    { provide: BOT_HOME_READER, useExisting: BOT_REPOSITORY },
    { provide: BOT_DOCUMENT_READER, useExisting: BOT_DOCUMENT_REPOSITORY },
    { provide: BOT_MEMORY_FACT_READER, useExisting: BOT_MEMORY_FACT_REPOSITORY },
    { provide: MODEL_PROVIDER_KEY_READER, useExisting: MODEL_PROVIDER_CREDENTIAL_REPOSITORY },
    { provide: BOT_HOME_BUNDLES, useClass: StorageBotHomeBundlesAdapter },
    { provide: BOT_HOME_FILES, useClass: RelayBotHomeFilesAdapter },
    BotCopyRegistry,
    BotMemoryClearRegistry,
  ],
  // What the chat (`BotsChatModule`) reads a bot, its parts and its key through.
  exports: [
    BOT_LOOKUP,
    BOT_NAME_READER,
    BOT_REPOSITORY,
    BOT_DOCUMENT_REPOSITORY,
    BOT_MEMORY_FACT_REPOSITORY,
    BOT_MEMORY_REWRITE_REPOSITORY,
    BOT_CHAT_STATE_REPOSITORY,
    PERSON_MEMORY_REPOSITORY,
    BOT_SKILL_REPOSITORY,
    MODEL_PROVIDER_CREDENTIAL_REPOSITORY,
    PROVIDER_KEY_SEALER,
    TURN_CREDENTIALS,
    BOT_TURN_READER,
    BOT_HOME_READER,
    BOT_DOCUMENT_READER,
    BOT_MEMORY_FACT_READER,
    MODEL_PROVIDER_KEY_READER,
    // What a session's title and a pull request's brief run on.
    UTILITY_LLM,
    BotCopyRegistry,
    BotMemoryClearRegistry,
  ],
})
export class BotsModule implements NestModule {
  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly appConfig: ApplicationConfig,
  ) {}

  /** A home's bundle is read as raw bytes, up to the size a home can move with. */
  configure(): void {
    mountRawBodyParser(
      this.adapterHost,
      this.appConfig,
      KeepBotHomeHttpController,
      'keep',
      BOT_HOME_BUNDLE_MAX_BYTES,
    );
  }

  /**
   * The providers a module adds to copy what it keeps for a bot to the bot's
   * duplicate, inside the duplicate's insert:
   *
   * ```ts
   * providers: [...BotsModule.contributeCopy([BotPermissionCopyRepository])]
   * ```
   *
   * Built in the injector of the module that owns the rows.
   */
  static contributeCopy(contributions: Type<BotCopyRepositoryPort>[]): Provider[] {
    return [
      ...contributions,
      {
        provide: Symbol('BOT_COPY_CONTRIBUTION'),
        inject: [BotCopyRegistry, ...contributions],
        useFactory: (registry: BotCopyRegistry, ...contributed: BotCopyRepositoryPort[]) => {
          registry.registerAll(contributed);
          return contributed;
        },
      },
    ];
  }
  /**
   * The providers a module adds to drop what it keeps of a bot's memory when
   * the owner clears it, inside the clear, as `contributeCopy` does for a copy.
   */
  static contributeMemoryClear(contributions: Type<BotMemoryClearRepositoryPort>[]): Provider[] {
    return [
      ...contributions,
      {
        provide: Symbol('BOT_MEMORY_CLEAR_CONTRIBUTION'),
        inject: [BotMemoryClearRegistry, ...contributions],
        useFactory: (
          registry: BotMemoryClearRegistry,
          ...contributed: BotMemoryClearRepositoryPort[]
        ) => {
          registry.registerAll(contributed);
          return contributed;
        },
      },
    ];
  }
}
