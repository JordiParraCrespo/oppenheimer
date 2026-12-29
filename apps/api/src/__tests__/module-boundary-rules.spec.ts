/**
 * Proves the rules in `.dependency-cruiser.cjs`, each on imports that it has to refuse and on
 * imports that it has to let through, written into a scratch tree and cruised with the real rule
 * and options. The regressions: a rule whose path stops matching passes everything in silence, one
 * that matches too much sends people to its ledger, and a new one comes without a case.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { cruise, type IForbiddenRuleType, type IReporterOutput } from 'dependency-cruiser';
import extractTSConfig from 'dependency-cruiser/config-utl/extract-ts-config';
import { preProcessFile } from 'typescript';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const API_DIR = resolve(__dirname, '..', '..');
const TS_CONFIG = join(API_DIR, 'tsconfig.json');
/** Read once, because reading it lists every file of the API. */
const tsConfig = extractTSConfig(TS_CONFIG);

const config = createRequire(__filename)(join(API_DIR, '.dependency-cruiser.cjs')) as {
  forbidden: IForbiddenRuleType[];
  options: Record<string, unknown>;
};

/** A file by its path in the scratch tree, or a package by its name. `type` is an `import type`. */
type Target = string | { type: string };
/** What each file imports. */
type Imports = Record<string, Target | Target[]>;

/** The folder of a module of `src/`, of a file in it that is in no module inside that one. */
const MODULE_OF_A_FILE = /^src\/(?!config\/|database\/|__tests__\/)([^/]+)\/(?!modules\/)/;

/** The folders of a module that three of the rules list. */
const LAYERS = [
  'commands',
  'queries',
  'application',
  'dtos',
  'guards',
  'decorators',
  'interceptors',
];

/** The same imports in each of these folders of a module. */
const inEach = (folders: string[], imported: Target | Target[]): Imports =>
  Object.fromEntries(folders.map((folder) => [`src/slack/${folder}/account.ts`, imported]));

/** The same imports in each place where test code lives. */
const inTestsOf = (module: string, imported: Target | Target[]): Imports => ({
  [`src/${module}/application/__tests__/account.resolver.spec.ts`]: imported,
  [`src/${module}/__tests__/account-ports.spec-support.ts`]: imported,
  'src/__tests__/schema-rules.ts': imported,
});

/**
 * What each rule refuses and what it lets through. One of the refused is an `import type`, unless
 * the rule lets those through. Where a rule tells modules apart, one name begins the other (`bots`
 * and `bots-chat`, `auth` and `authz`), so a pattern that takes one for the other fails too.
 */
const CASES: { rule: string; refused: Imports; allowed: Imports }[] = [
  {
    rule: 'no-circular',
    refused: {
      'src/mail/domain/thread.entity.ts': 'src/mail/domain/message.entity.ts',
      'src/mail/domain/message.entity.ts': { type: 'src/mail/domain/thread.entity.ts' },
    },
    allowed: {
      // It leads into the circle and is no part of it.
      'src/mail/mail.mapper.ts': 'src/mail/domain/thread.entity.ts',
    },
  },
  {
    rule: 'domain-stays-pure',
    refused: {
      'src/mail/domain/mail.entity.ts': [
        '@nestjs/common',
        'typeorm',
        'oxide.ts',
        'express',
        '@oppenheimer/backend-core',
        'src/config/mail.config.ts',
      ],
      'src/mail/domain/events/mail-sent.domain-event.ts': {
        type: 'src/slack/application/account.port.ts',
      },
    },
    allowed: {
      'src/mail/domain/mail.policy.ts': [
        'src/mail/domain/mail.errors.ts',
        'src/slack/domain/account.types.ts',
        '@oppenheimer/backend-ddd/domain',
        '@oppenheimer/backend-authz',
        '@oppenheimer/shared',
        'node:crypto',
      ],
      'src/mail/commands/send-mail/send-mail.command-handler.ts': 'oxide.ts',
    },
  },
  {
    rule: 'only-a-cursor-policy-pages',
    refused: {
      'src/mail/domain/mail.entity.ts': '@oppenheimer/backend-ddd/paging',
      'src/mail/domain/cursor.policy.ts': { type: '@oppenheimer/backend-ddd/paging' },
    },
    allowed: {
      'src/mail/domain/mail-list-cursor.policy.ts': '@oppenheimer/backend-ddd/paging',
      'src/mail/application/mail-page.policy.ts': '@oppenheimer/backend-ddd/paging',
      'src/mail/domain/__tests__/mail.entity.spec.ts': '@oppenheimer/backend-ddd/paging',
    },
  },
  {
    rule: 'domain-does-no-io',
    refused: {
      'src/mail/domain/mail.policy.ts': [
        'node:fs/promises',
        'node:http',
        'node:net',
        'child_process',
      ],
    },
    allowed: {
      'src/mail/domain/mail.entity.ts': [
        'node:buffer',
        'node:crypto',
        'node:events',
        'node:path',
        'node:url',
        'node:util/types',
        'util',
        // A type loads nothing.
        { type: 'node:http' },
        '@oppenheimer/backend-ddd/domain',
      ],
      'src/bots-chat/domain/web/web-address.policy.ts': 'node:net',
      'src/mail/infrastructure/attachment-files.adapter.ts': 'node:fs',
      'src/mail/domain/__tests__/mail.policy.spec.ts': 'node:fs',
    },
  },
  {
    rule: 'domain-no-outward-imports',
    refused: {
      'src/mail/domain/mail.entity.ts': ['database', 'infrastructure', ...LAYERS].map(
        (layer) => `src/mail/${layer}/mail.ts`,
      ),
      'src/mail/domain/mail.factory.ts': { type: 'src/mail/database/mail.orm-entity.ts' },
    },
    allowed: {
      'src/mail/domain/mail.policy.ts': 'src/mail/domain/mail.errors.ts',
      'src/mail/application/mail.resolver.ts': 'src/mail/database/mail.repository.port.ts',
    },
  },
  {
    rule: 'application-knows-no-interface',
    refused: {
      'src/mail/application/mail.resolver.ts': [
        'src/mail/dtos/mail.response.dto.ts',
        'src/mail/guards/mail.guard.ts',
        'src/mail/interceptors/mail.interceptor.ts',
        { type: 'src/slack/decorators/account.decorator.ts' },
        { type: 'express' },
      ],
    },
    allowed: {
      'src/mail/application/mail.policy.ts': [
        'src/mail/domain/mail.policy.ts',
        'src/mail/database/mail.repository.port.ts',
      ],
      'src/sessions/application/session-response.factory.ts': {
        type: 'src/sessions/dtos/session.response.dto.ts',
      },
      'src/mail/queries/find-mail/find-mail.query-handler.ts': {
        type: 'src/mail/dtos/mail.response.dto.ts',
      },
      ...inTestsOf('mail', 'src/mail/guards/mail.guard.ts'),
    },
  },
  {
    rule: 'use-cases-are-the-outer-layer',
    refused: {
      'src/mail/application/mail.resolver.ts':
        'src/mail/commands/send-mail/send-mail.command-handler.ts',
      'src/mail/database/mail.repository.ts': 'src/mail/queries/find-mail/find-mail.request.dto.ts',
      'src/mail/infrastructure/gmail.gateway.ts':
        'src/mail/queries/find-mail/find-mail.http.controller.ts',
    },
    allowed: {
      'src/mail/application/mail.policy.ts': [
        'src/mail/commands/send-mail/send-mail.command.ts',
        'src/mail/queries/find-mail/find-mail.query.ts',
        // It names what the handler answers.
        { type: 'src/mail/queries/find-mail/find-mail.query-handler.ts' },
      ],
      'src/mail/mail.module.ts': 'src/mail/commands/send-mail/send-mail.command-handler.ts',
      ...inTestsOf('mail', 'src/mail/commands/send-mail/send-mail.command-handler.ts'),
    },
  },
  {
    rule: 'request-dto-stays-in-its-use-case',
    refused: {
      'src/mail/application/mail.resolver.ts':
        'src/mail/commands/send-mail/send-mail.request.dto.ts',
      'src/mail/database/mail.repository.port.ts': {
        type: 'src/mail/queries/find-mail/find-mail.request.dto.ts',
      },
      'src/mail/infrastructure/gmail.gateway.ts': {
        type: 'src/mail/queries/find-mail/find-mail.http.controller.ts',
      },
      'src/mail/dtos/mail-response.mapper.ts':
        'src/mail/commands/send-mail/send-mail.request.dto.ts',
      'src/mail/mail.mapper.ts': 'src/mail/commands/send-mail/send-mail.request.dto.ts',
    },
    allowed: {
      'src/mail/application/mail.policy.ts': [
        'src/mail/commands/send-mail/send-mail.command.ts',
        'src/mail/queries/find-mail/find-mail.query.ts',
        // The rule on handlers is `use-cases-are-the-outer-layer`, which lets a type through.
        { type: 'src/mail/queries/find-mail/find-mail.query-handler.ts' },
        // Another module's are refused by `no-cross-module-internals`.
        'src/slack/queries/find-account/find-account.request.dto.ts',
      ],
      'src/mail/queries/find-mail/find-mail.http.controller.ts':
        'src/mail/queries/find-mail/find-mail.request.dto.ts',
      ...inTestsOf('mail', { type: 'src/mail/queries/find-mail/find-mail.request.dto.ts' }),
    },
  },
  {
    rule: 'published-files-hand-out-no-error-class',
    refused: {
      'src/mail/application/mail-access.port.ts': 'src/mail/application/mail-errors.factory.ts',
      'src/mail/mail.di-tokens.ts': 'src/mail/application/mail-errors.factory.ts',
      'src/mail/mail.resource.ts': 'src/mail/application/mail-errors.factory.ts',
      'src/mail/dtos/mail.response.dto.ts': 'src/mail/application/mail-errors.factory.ts',
      'src/mail/commands/send-mail/send-mail.command.ts': {
        type: 'src/mail/application/mail-errors.factory.ts',
      },
      'src/mail/queries/find-mail/find-mail.query.ts':
        'src/mail/application/mail-errors.factory.ts',
      'src/admin/infrastructure/admin-auth.port.ts': 'src/admin/infrastructure/admin-error.util.ts',
      'src/organizations/organization.di-tokens.ts':
        'src/organizations/infrastructure/organization-error.util.ts',
      'src/profile/application/profile.port.ts': 'src/profile/infrastructure/profile-error.util.ts',
    },
    allowed: {
      'src/mail/commands/send-mail/send-mail.command-handler.ts': [
        'src/mail/application/mail-errors.factory.ts',
        'src/mail/application/mail-access.port.ts',
      ],
      'src/mail/domain/mail.policy.ts': 'src/mail/domain/mail.errors.ts',
    },
  },
  {
    rule: 'use-cases-know-no-route',
    refused: {
      'src/mail/commands/send-mail/send-mail.command.ts': [
        { type: 'src/mail/commands/send-mail/send-mail.request.dto.ts' },
        { type: 'express' },
        { type: 'express-serve-static-core' },
      ],
      'src/mail/queries/find-mail/find-mail.query-handler.ts': [
        'src/mail/queries/find-mail/find-mail.http.controller.ts',
        'src/auth/guards/api-auth.guard.ts',
        'src/auth/decorators/require-scopes.decorator.ts',
        'src/authz/interceptors/access-scope.interceptor.ts',
      ],
    },
    allowed: {
      'src/mail/commands/send-mail/send-mail.http.controller.ts': [
        'src/mail/commands/send-mail/send-mail.request.dto.ts',
        'src/auth/guards/api-auth.guard.ts',
      ],
      'src/mail/commands/send-mail/send-mail.command-handler.ts': [
        'src/mail/commands/send-mail/send-mail.command.ts',
        'src/mail/dtos/mail.response.dto.ts',
      ],
    },
  },
  {
    rule: 'handlers-depend-on-port-not-adapter',
    refused: {
      'src/mail/commands/send-mail/send-mail.command-handler.ts':
        'src/mail/database/mail.repository.ts',
      'src/mail/queries/find-mail/find-mail.query-handler.ts':
        'src/mail/infrastructure/gmail.gateway.ts',
      'src/mail/application/mail.resolver.ts': {
        type: 'src/mail/infrastructure/mail-cache.adapter.ts',
      },
    },
    allowed: {
      'src/mail/application/mail.policy.ts': 'src/mail/database/mail.repository.port.ts',
      'src/mail/mail.module.ts': 'src/mail/database/mail.repository.ts',
      ...inTestsOf('mail', 'src/mail/database/mail.repository.ts'),
    },
  },
  {
    rule: 'published-files-hand-out-no-adapter',
    refused: {
      'src/mail/mail.di-tokens.ts': { type: 'src/mail/database/mail.repository.ts' },
      'src/mail/infrastructure/mail-cache.port.ts': {
        type: 'src/mail/infrastructure/mail-cache.adapter.ts',
      },
      'src/mail/database/mail.repository.port.ts': 'src/mail/infrastructure/gmail.gateway.ts',
      'src/mail/mail.resource.ts': 'src/mail/database/mail.repository.ts',
      'src/mail/dtos/mail.response.dto.ts': 'src/mail/database/mail.repository.ts',
    },
    allowed: {
      'src/slack/slack.di-tokens.ts': { type: 'src/slack/database/account.repository.port.ts' },
      'src/mail/mail.module.ts': 'src/mail/database/mail.repository.ts',
    },
  },
  {
    rule: 'guards-depend-on-port-not-adapter',
    refused: {
      'src/mail/guards/mail.guard.ts': 'src/mail/database/mail.repository.ts',
      'src/mail/decorators/mail.decorator.ts': 'src/mail/infrastructure/gmail.gateway.ts',
      'src/mail/interceptors/mail.interceptor.ts': {
        type: 'src/mail/infrastructure/mail-cache.adapter.ts',
      },
    },
    allowed: {
      'src/slack/guards/account.guard.ts': [
        'src/slack/database/account.repository.port.ts',
        'src/slack/slack.di-tokens.ts',
      ],
      'src/mail/guards/__tests__/mail.guard.spec.ts': 'src/mail/database/mail.repository.ts',
    },
  },
  {
    rule: 'controllers-go-through-the-bus',
    refused: {
      'src/mail/commands/send-mail/send-mail.http.controller.ts': [
        'src/mail/database/mail.repository.ts',
        'src/mail/database/mail.repository.port.ts',
        'src/mail/database/mail.orm-entity.ts',
      ],
      'src/mail/probes/mail.probe.controller.ts': 'src/mail/database/mail.repository.port.ts',
    },
    allowed: {
      // It names what the port answers, and calls nothing.
      'src/mail/queries/find-mail/find-mail.http.controller.ts': {
        type: 'src/mail/database/mail.repository.port.ts',
      },
      'src/mail/queries/find-mail/find-mail.query-handler.ts':
        'src/mail/database/mail.repository.port.ts',
    },
  },
  {
    rule: 'controllers-call-no-handler',
    refused: {
      'src/mail/commands/send-mail/send-mail.http.controller.ts': [
        'src/mail/commands/send-mail/send-mail.command-handler.ts',
        'src/mail/queries/find-mail/find-mail.query-handler.ts',
      ],
      'src/mail/probes/mail.probe.controller.ts':
        'src/mail/queries/find-mail/find-mail.query-handler.ts',
    },
    allowed: {
      'src/mail/queries/find-mail/find-mail.http.controller.ts': [
        'src/mail/queries/find-mail/find-mail.query.ts',
        // It names what the handler answers, and calls nothing.
        { type: 'src/mail/queries/find-mail/find-mail.query-handler.ts' },
      ],
      'src/mail/mail.module.ts': 'src/mail/queries/find-mail/find-mail.query-handler.ts',
    },
  },
  {
    rule: 'controllers-inject-no-port',
    refused: {
      'src/profile/queries/find-sessions/find-sessions.http.controller.ts':
        'src/profile/profile.di-tokens.ts',
      'src/mail/probes/mail.probe.controller.ts': { type: 'src/slack/slack.di-tokens.ts' },
    },
    allowed: {
      'src/profile/queries/get-profile/get-profile.http.controller.ts':
        'src/profile/profile.di-tokens.ts',
      'src/mail/queries/find-mail/find-mail.query-handler.ts': 'src/mail/mail.di-tokens.ts',
    },
  },
  {
    rule: 'orm-entity-stays-in-database',
    refused: {
      ...inEach(['domain', ...LAYERS], { type: 'src/mail/database/mail.orm-entity.ts' }),
      'src/mail/application/own.resolver.ts': 'src/mail/database/mail.orm-entity.ts',
      'src/mail/database/mail.repository.port.ts': 'src/mail/database/mail.orm-entity.ts',
      'src/mail/infrastructure/mail-archive.port.ts': {
        type: 'src/mail/database/mail.orm-entity.ts',
      },
      'src/slack/application/__tests__/account.resolver.spec.ts':
        'src/mail/database/mail.orm-entity.ts',
    },
    allowed: {
      'src/slack/database/account.repository.ts': 'src/mail/database/mail.orm-entity.ts',
      'src/mail/infrastructure/mail-archive.adapter.ts': 'src/mail/database/mail.orm-entity.ts',
      'src/mail/mail.mapper.ts': 'src/mail/database/mail.orm-entity.ts',
      'src/mail/database/mail.mapper.ts': 'src/mail/database/mail.orm-entity.ts',
    },
  },
  {
    rule: 'database-knows-no-response',
    refused: {
      'src/mail/database/mail.mapper.ts': 'src/mail/dtos/mail.response.dto.ts',
      'src/mail/database/mail.repository.ts': {
        type: 'src/slack/dtos/account.response.dto.ts',
      },
    },
    allowed: {
      'src/mail/dtos/mail-response.mapper.ts': [
        'src/mail/dtos/mail.response.dto.ts',
        { type: 'src/mail/database/mail.repository.port.ts' },
      ],
      // Where a module's mappers are until they move into the layers they serve.
      'src/slack/slack.mapper.ts': 'src/slack/dtos/account.response.dto.ts',
      ...inTestsOf('mail', 'src/mail/dtos/mail.response.dto.ts'),
    },
  },
  {
    rule: 'typeorm-stays-in-the-adapters',
    refused: {
      ...inEach(['domain', ...LAYERS], ['typeorm', { type: '@nestjs/typeorm' }]),
      'src/slack/slack.mapper.ts': 'typeorm',
      'src/slack/database/account.mapper.ts': 'typeorm',
      'src/slack/slack.di-tokens.ts': '@nestjs/typeorm',
      'src/slack/slack.resource.ts': { type: 'typeorm' },
    },
    allowed: {
      'src/authz/database/principal.repository.ts': 'typeorm',
      'src/slack/slack.module.ts': '@nestjs/typeorm',
      'src/health/probes/readiness.indicator.ts': 'typeorm',
    },
  },
  {
    rule: 'only-adapters-do-io',
    refused: {
      ...inEach(LAYERS, ['node:fs/promises', 'ioredis']),
      'src/mail/commands/send-mail/send-mail.command-handler.ts': [
        'child_process',
        'node:net',
        'node:os',
        'better-auth',
      ],
      'src/mail/queries/find-mail/find-mail.http.controller.ts': 'node:http',
      'src/slack/slack.mapper.ts': 'node:fs',
      'src/slack/infrastructure/slack-message.mapper.ts': 'node:fs',
      'src/slack/slack.di-tokens.ts': 'ioredis',
      'src/slack/slack.resource.ts': 'pg',
    },
    allowed: {
      'src/mail/commands/send-mail/send-mail.http.controller.ts': [
        '@nestjs/common',
        'multer',
        'nestjs-zod',
        'oxide.ts',
        'rxjs',
        'zod',
        'node:buffer',
        'node:crypto',
        'node:path',
        'node:stream',
        'node:util/types',
        // A type loads nothing.
        { type: 'express' },
        { type: 'node:http' },
        '@oppenheimer/backend-cache',
        'src/mail/commands/send-mail/send-mail.command.ts',
      ],
      'src/bots-chat/application/turns/bot-completion.resolver.ts': 'node:fs/promises',
      'src/bots-chat/application/turns/bot-subagent-runner.factory.ts': 'node:fs/promises',
      'src/bots-chat/commands/run-bot-turn/run-bot-turn.command-handler.ts': 'node:fs/promises',
      'src/mail/infrastructure/mail-files.adapter.ts': ['node:fs', 'ioredis'],
      'src/mail/database/mail.repository.ts': 'pg',
      'src/mail/mail.module.ts': 'ioredis',
      'src/mail/probes/mail.indicator.ts': 'node:net',
      ...inTestsOf('mail', 'node:fs'),
    },
  },
  {
    rule: 'member-tables-have-one-writer',
    refused: {
      'src/sessions/database/session-mute.repository.ts': [
        'src/sessions/database/session-checkout.repository.ts',
        'src/sessions/database/session-cloud-run.repository.ts',
        'src/sessions/database/session-turn.repository.ts',
        { type: 'src/sessions/database/work-session-event.repository.ts' },
      ],
      'src/sessions/sessions.module.ts': 'src/sessions/database/session-turn.repository.ts',
    },
    allowed: {
      'src/sessions/database/work-session.repository.ts': [
        'src/sessions/database/session-checkout.repository.ts',
        'src/sessions/database/session-cloud-run.repository.ts',
        'src/sessions/database/session-turn.repository.ts',
        'src/sessions/database/work-session-event.repository.ts',
      ],
      'src/sessions/database/session-draft.repository.ts':
        'src/sessions/database/session-mute.repository.ts',
      ...inTestsOf('sessions', 'src/sessions/database/session-turn.repository.ts'),
    },
  },
  {
    rule: 'better-auth-stays-behind-an-adapter',
    refused: {
      'src/users/commands/ban-user/ban-user.command-handler.ts': { type: 'better-auth' },
      'src/users/queries/find-user/find-user.http.controller.ts':
        'src/auth/infrastructure/better-auth.config.ts',
      'src/users/guards/users.guard.ts': [
        'better-auth',
        '@better-auth/expo',
        '@thallesp/nestjs-better-auth',
        '@oppenheimer/auth',
      ],
      'src/users/users.module.ts': 'src/auth/infrastructure/better-auth.config.ts',
      // It reads what the library answers, and calls nothing of it.
      'src/admin/admin-user.mapper.ts': 'src/auth/infrastructure/better-auth.config.ts',
    },
    allowed: {
      'src/users/infrastructure/account-sessions.gateway.ts': [
        'better-auth',
        '@oppenheimer/auth',
        'src/auth/infrastructure/better-auth.config.ts',
      ],
      'src/auth/guards/api-auth.guard.ts': 'better-auth',
      'src/auth/auth.module.ts': 'src/auth/infrastructure/better-auth.config.ts',
      'src/app.module.ts': [
        '@thallesp/nestjs-better-auth',
        'src/auth/infrastructure/better-auth.config.ts',
      ],
      'src/database/seed.ts': 'src/auth/infrastructure/better-auth.config.ts',
      ...inTestsOf('users', 'better-auth'),
    },
  },
  {
    rule: 'bot-tools-are-made-in-bots-chat',
    refused: {
      'src/relay/application/relay-tools.factory.ts':
        'src/bots-chat/application/tools/bot-tool.factory.ts',
    },
    allowed: {
      'src/bots-chat/application/mail/bot-mail-tools.factory.ts':
        'src/bots-chat/application/tools/bot-tool.factory.ts',
      'src/bots-chat/modules/places/application/bot-places-tools.factory.ts':
        'src/bots-chat/application/tools/bot-tool.factory.ts',
      ...inTestsOf('relay', 'src/bots-chat/application/tools/bot-tool.factory.ts'),
    },
  },
  {
    rule: 'better-auth-toolkit-is-for-adapters',
    refused: {
      'src/users/application/user.resolver.ts': 'src/auth/infrastructure/better-auth.util.ts',
      'src/users/commands/ban-user/ban-user.command-handler.ts': {
        type: 'src/auth/infrastructure/better-auth.util.ts',
      },
      'src/users/user.mapper.ts': 'src/auth/infrastructure/better-auth.util.ts',
      'src/users/guards/users.guard.ts': 'src/auth/infrastructure/better-auth.util.ts',
    },
    allowed: {
      'src/admin/admin-user.mapper.ts': 'src/auth/infrastructure/better-auth.util.ts',
      'src/organizations/organization.mapper.ts': 'src/auth/infrastructure/better-auth.util.ts',
      'src/users/infrastructure/account-sessions.gateway.ts':
        'src/auth/infrastructure/better-auth.util.ts',
      'src/auth/guards/api-auth.guard.ts': 'src/auth/infrastructure/better-auth.util.ts',
      ...inTestsOf('users', 'src/auth/infrastructure/better-auth.util.ts'),
    },
  },
  {
    rule: 'agent-sdks-live-in-agents',
    refused: {
      'src/bots-chat/infrastructure/bot-engine.adapter.ts': [
        '@anthropic-ai/sdk',
        '@anthropic-ai/claude-agent-sdk',
        '@openai/agents',
        { type: 'openai' },
      ],
    },
    allowed: { 'src/bots-chat/bots-chat.module.ts': '@oppenheimer/backend-agents' },
  },
  {
    rule: 'auth-is-a-kernel',
    refused: {
      'src/auth/application/credential-scope.resolver.ts': [
        'src/api-tokens/api-tokens.di-tokens.ts',
        { type: 'src/authz/domain/principal.types.ts' },
      ],
      'src/auth/auth.module.ts': 'src/roles/roles.module.ts',
    },
    allowed: {
      'src/auth/guards/api-auth.guard.ts': [
        'src/auth/domain/auth.errors.ts',
        'src/config/app.config.ts',
      ],
      'src/auth/commands/complete-sign-up/complete-sign-up.command-handler.ts':
        'src/roles/commands/assign-default-role/assign-default-role.command.ts',
      'src/authz/application/scope.resolver.ts': 'src/roles/roles.di-tokens.ts',
      ...inTestsOf('auth', 'src/users/user.di-tokens.ts'),
    },
  },
  {
    rule: 'no-cross-slice-imports',
    refused: {
      'src/mail/commands/send-mail/send-mail.command-handler.ts': [
        'src/mail/commands/archive-mail/archive-mail.command-handler.ts',
        { type: 'src/mail/queries/find-mail/find-mail.request.dto.ts' },
      ],
      'src/mail/queries/count-mail/count-mail.query-handler.ts':
        'src/mail/queries/find-mail/find-mail.http.controller.ts',
    },
    allowed: {
      'src/mail/commands/send-mail/send-mail.http.controller.ts': [
        'src/mail/commands/send-mail/send-mail.request.dto.ts',
        'src/mail/commands/archive-mail/archive-mail.command.ts',
        'src/mail/queries/find-mail/find-mail.query.ts',
      ],
      'src/mail/queries/find-mail/find-mail.http.controller.ts':
        'src/mail/queries/find-mail/find-mail.request.dto.ts',
    },
  },
  {
    rule: 'only-wiring-imports-a-module',
    refused: {
      'src/bots/application/bot.resolver.ts': 'src/bots-chat/bots-chat.module.ts',
      'src/slack/infrastructure/account.adapter.ts': { type: 'src/mail/mail.module.ts' },
      'src/slack/commands/connect/connect.command-handler.ts': 'src/mail/mail.module.ts',
      'src/shop/application/order.resolver.ts': 'src/shop/modules/cart/cart.module.ts',
      'src/shop/modules/cart/application/cart.resolver.ts': [
        'src/shop/shop.module.ts',
        'src/shop/modules/cart-rules/cart-rules.module.ts',
      ],
    },
    allowed: {
      'src/slack/slack.module.ts': 'src/mail/mail.module.ts',
      'src/shop/shop.module.ts': 'src/shop/modules/cart/cart.module.ts',
      'src/app.module.ts': 'src/mail/mail.module.ts',
      'src/slack/application/token.resolver.ts': 'src/mail/mail.di-tokens.ts',
      ...inTestsOf('slack', 'src/mail/mail.module.ts'),
    },
  },
  {
    rule: 'no-module-imports-the-root',
    refused: {
      'src/mail/queries/find-mail/find-mail.query-handler.ts': 'src/shared-parts.ts',
      'src/config/mail.config.ts': { type: 'src/app.module.ts' },
    },
    allowed: {
      'src/main.ts': 'src/app.module.ts',
      ...inTestsOf('mail', 'src/app.module.ts'),
    },
  },
  {
    rule: 'config-imports-no-module',
    refused: {
      'src/config/mail.config.ts': 'src/mail/mail.di-tokens.ts',
      'src/config/typed.config.ts': { type: 'src/mail/mail.module.ts' },
    },
    allowed: {
      'src/config/app.config.ts': 'src/config/env.ts',
      ...inTestsOf('config', 'src/mail/mail.module.ts'),
    },
  },
  {
    rule: 'reporter-starts-before-nest',
    refused: {
      'src/config/instrument.ts': [
        'src/config/inbox.config.ts',
        'express',
        'pg',
        'ioredis',
        'bullmq',
        { type: 'typeorm' },
      ],
      'src/config/inbox.config.ts': '@nestjs/config',
    },
    allowed: {
      // It loads Nest, and may: only what starts the reporter may not reach it.
      'src/config/mail.config.ts': '@nestjs/config',
    },
  },
  {
    rule: 'no-cross-module-internals',
    refused: {
      'src/bots/application/bot.resolver.ts': [
        'src/bots-chat/bots-chat.mapper.ts',
        'src/bots-chat/database/bot-turn.mapper.ts',
        'src/bots-chat/dtos/bot-turn-response.mapper.ts',
        'src/bots-chat/application/bot-turn-context.resolver.ts',
        'src/bots-chat/commands/run-bot-turn/run-bot-turn.command-handler.ts',
        'src/bots-chat/database/bot-turn.repository.ts',
        'src/bots-chat/infrastructure/bot-engine.adapter.ts',
        'src/bots-chat/queries/find-bot-turns/find-bot-turns.http.controller.ts',
        { type: 'src/bots-chat/queries/find-bot-turns/find-bot-turns.request.dto.ts' },
        'src/auth/infrastructure/device-cookies.util.ts',
        'src/roles/application/role-grant.policy.ts',
      ],
      // The module around another and the ones beside it keep theirs to themselves too.
      'src/shop/application/order.resolver.ts': 'src/shop/modules/cart/cart.mapper.ts',
      'src/shop/modules/cart/application/cart.resolver.ts': [
        'src/shop/shop.mapper.ts',
        'src/shop/application/order.resolver.ts',
        'src/shop/modules/cart-rules/database/cart-rule.repository.ts',
      ],
      'src/bots/infrastructure/bot-orders.adapter.ts': 'src/shop/modules/cart/cart.mapper.ts',
    },
    allowed: {
      'src/bots/application/bot-access.policy.ts': [
        'src/bots-chat/bots-chat.di-tokens.ts',
        'src/bots-chat/bots-chat.resource.ts',
        'src/bots-chat/application/bot-wakes.port.ts',
        'src/bots-chat/application/tools/bot-tool-catalog.port.ts',
        'src/bots-chat/commands/run-bot-turn/run-bot-turn.command.ts',
        'src/bots-chat/database/bot-turn.repository.port.ts',
        'src/bots-chat/domain/bot-turn.types.ts',
        'src/bots-chat/infrastructure/bot-engine.port.ts',
        'src/bots-chat/queries/find-bot-turns/find-bot-turns.query.ts',
        'src/config/bots.config.ts',
        'src/roles/application/ability.factory.ts',
        'src/roles/application/missing-system-role.factory.ts',
      ],
      'src/bots-chat/modules/places/application/bot-places-tools.factory.ts':
        'src/bots-chat/application/tools/bot-tool.factory.ts',
      'src/bots/queries/find-bot/find-bot.http.controller.ts': [
        'src/bots-chat/decorators/bot-turn.decorator.ts',
        'src/bots-chat/dtos/bot-turn.response.dto.ts',
        'src/bots-chat/guards/bot-turn.guard.ts',
        'src/bots-chat/interceptors/bot-turn.interceptor.ts',
      ],
      'src/bots/database/bot.repository.ts': 'src/bots-chat/database/bot-turn.orm-entity.ts',
      'src/bots/infrastructure/bot-sessions.gateway.ts': [
        'src/auth/infrastructure/better-auth.config.ts',
        'src/auth/infrastructure/better-auth.util.ts',
      ],
      'src/bots/bots.module.ts': [
        'src/bots/database/bot.repository.ts',
        'src/bots-chat/bots-chat.module.ts',
      ],
      'src/shop/application/order-price.policy.ts': [
        'src/shop/shop.mapper.ts',
        'src/shop/modules/cart/application/cart-prices.port.ts',
        'src/shop/modules/cart/domain/cart.entity.ts',
      ],
      'src/shop/modules/cart/cart.module.ts': [
        'src/shop/modules/cart/cart.mapper.ts',
        'src/shop/domain/order.entity.ts',
        'src/shop/modules/cart-rules/database/cart-rule.repository.port.ts',
      ],
      'src/app.module.ts': 'src/bots-chat/infrastructure/bot-engine.adapter.ts',
      'src/database/seed.ts': 'src/roles/database/role.repository.ts',
      ...inTestsOf('bots', 'src/bots-chat/bots-chat.mapper.ts'),
    },
  },
];

const nameOf = (target: Target) => (typeof target === 'string' ? target : target.type);
const isFile = (name: string) => name.startsWith('src/');

/** Whether the patterns of `rule` name `module`, which then has to stay where it is. */
const isNamedBy = (rule: IForbiddenRuleType, module: string) =>
  new RegExp(`\\b${module}\\b`).test(JSON.stringify({ ...rule, name: '', comment: '' }));

/** Where the second tree has the modules of the first. */
const AROUND = 'gallery/modules';

/** The same imports, with each module that the rule does not name inside another one. */
const movedInside = (rule: IForbiddenRuleType, imports: Imports): Imports => {
  const moved = (path: string) =>
    path.replace(MODULE_OF_A_FILE, (whole, module) =>
      isNamedBy(rule, module) ? whole : `src/${AROUND}/${module}/`,
    );
  const movedTarget = (target: Target): Target =>
    typeof target === 'string' ? moved(target) : { type: moved(target.type) };
  return Object.fromEntries(
    Object.entries(imports).map(([file, imported]) => [
      moved(file),
      [imported].flat().map(movedTarget),
    ]),
  );
};

const ruleOf = (name: string) => {
  const rule = config.forbidden.find((candidate) => candidate.name === name);
  if (!rule) throw new Error(`${name} is not in .dependency-cruiser.cjs`);
  return rule;
};

const INSIDE = 'inside another module';

/** Each case as it is written, and again with its modules inside another one. */
const TREES = CASES.flatMap(({ rule: name, refused, allowed }) => {
  const rule = ruleOf(name);
  return [
    { name, rule, where: 'in src/', refused, allowed },
    {
      name,
      rule,
      where: INSIDE,
      refused: movedInside(rule, refused),
      allowed: movedInside(rule, allowed),
    },
  ];
});

/** The source of `file`, which holds its imports and nothing else. */
const sourceOf = (file: string, imported: Target | Target[] = []) =>
  [imported]
    .flat()
    .map((target) => {
      const name = nameOf(target);
      const path = isFile(name) ? `./${relative(dirname(file), name).replace(/\.ts$/, '')}` : name;
      const clause = typeof target === 'string' ? '' : 'type {} from ';
      return `import ${clause}'${path}';\n`;
    })
    .join('');

const edgesOf = (imports: Imports) =>
  Object.entries(imports)
    .flatMap(([from, imported]) => [imported].flat().map((to) => `${from} -> ${nameOf(to)}`))
    .sort();

describe.each(TREES)('$name, of modules $where', ({ rule, refused, allowed }) => {
  const imports = { ...refused, ...allowed };
  let scratch = '';

  beforeAll(() => {
    // Inside the API, so a package resolves through its own node_modules.
    const cache = join(API_DIR, 'node_modules', '.cache');
    mkdirSync(cache, { recursive: true });
    scratch = mkdtempSync(join(cache, 'module-boundary-'));
    const imported = Object.values(imports).flat().map(nameOf).filter(isFile);
    for (const path of [...Object.keys(imports), ...imported]) {
      mkdirSync(dirname(join(scratch, path)), { recursive: true });
      writeFileSync(join(scratch, path), sourceOf(path, imports[path]));
    }
  });

  afterAll(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  it('refuses what crosses the boundary and nothing else', async () => {
    const { output } = (await cruise(
      ['src'],
      {
        ...config.options,
        baseDir: scratch,
        tsConfig: { fileName: TS_CONFIG },
        ruleSet: { forbidden: [rule] },
        validate: true,
      },
      undefined,
      { tsConfig },
    )) as IReporterOutput;
    if (typeof output === 'string') throw new Error('dependency-cruiser answered a report');

    const found = output.modules
      .filter(({ source }) => isFile(source))
      .flatMap(({ source, dependencies }) => dependencies.map((to) => ({ from: source, to })))
      .filter(({ to }) => !to.couldNotResolve);
    // A package goes by the name it was imported by, and not by where it is installed.
    const names = new Map(
      found.map(({ to: { resolved, module, protocol = '' } }) => [
        resolved,
        isFile(resolved) ? resolved : `${protocol}${module}`,
      ]),
    );
    const edge = (from: string, to: string) => `${from} -> ${names.get(to)}`;
    // An import that leads nowhere passes every rule.
    expect(found.map(({ from, to }) => edge(from, to.resolved)).sort()).toEqual(edgesOf(imports));

    // One import, or each step of a circle or of the way to what may not be reached.
    const steps = output.summary.violations.flatMap(({ from, to, cycle, via }) => {
      const way = [from, ...(cycle ?? via ?? [{ name: to }]).map((step) => step.name)];
      return way.slice(1).map((step, index) => edge(way[index], step));
    });
    expect([...new Set(steps)].sort()).toEqual(edgesOf(refused));
    // A case that refuses nothing says nothing of a rule that matches nothing.
    expect(edgesOf(refused)).not.toEqual([]);
  });
});

// What breaks this: a move that finds no module, so that the second tree is the first one again and
// a rule that knows one place only passes. The one rule left over is about a file in no module.
it('tries every rule on modules inside another one', () => {
  const inPlace = TREES.filter(
    ({ where, refused }) =>
      where === INSIDE && !edgesOf(refused).some((edge) => edge.includes(`src/${AROUND}/`)),
  );
  expect(inPlace.map(({ name }) => name)).toEqual(['reporter-starts-before-nest']);
});

/** Rules with a test of their own, which tries more ways round them than a case here does. */
const TRIED_ELSEWHERE = {
  'domain-loads-ddd-domain': 'apps/api/src/__tests__/domain-ddd-entrypoint.spec.ts',
  'production-imports-no-tests': 'scripts/check-api-structure.test.mjs',
};

it('has a case for every rule, here or in a test of its own', () => {
  const tried = [...CASES.map(({ rule }) => rule), ...Object.keys(TRIED_ELSEWHERE)];
  expect(tried.sort()).toEqual(config.forbidden.map(({ name }) => name).sort());
  for (const [rule, path] of Object.entries(TRIED_ELSEWHERE)) {
    const test = readFileSync(join(API_DIR, '..', '..', path), 'utf8');
    expect(test.includes(`'${rule}'`), `${path} names ${rule}`).toBe(true);
  }
});

// What breaks this: a rule of another severity, whose breaches `arch` prints and lets pass.
it('has every rule fail the check', () => {
  const lenient = config.forbidden.filter(({ severity }) => severity !== 'error');
  expect(lenient.map(({ name }) => name)).toEqual([]);
});

// `reporter-starts-before-nest` holds what the error reporter loads, and no rule sees the order of
// the imports beside it. What breaks this: an import above it in `main.ts`, and the traces lose
// their spans while everything else works.
it('has main.ts load the error reporter before anything else', () => {
  const main = preProcessFile(readFileSync(join(API_DIR, 'src', 'main.ts'), 'utf8'));
  expect(main.importedFiles[0]?.fileName).toBe('./config/instrument');
});
