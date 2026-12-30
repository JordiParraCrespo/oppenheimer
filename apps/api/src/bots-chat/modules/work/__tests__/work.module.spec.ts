import { MODULE_METADATA } from '@nestjs/common/constants';
import { Test } from '@nestjs/testing';
import type { BotToolArea } from '../../../application/tools/bot-tool.factory';
import {
  BOT_CONTRIBUTED_AREAS,
  BotToolAreaRegistry,
} from '../../../application/tools/bot-tool-area.registry';
import { BotWorkModule } from '../work.module';

/** The first tool of each area, which is what tells one area from another. */
const FIRST_TOOLS = {
  notices: 'notify',
  hosts: 'list_hosts',
  sessions: 'sessions_start',
  hostCommands: 'run_command',
  hostSettings: 'set_host_settings',
  terminals: 'open_terminal',
  computers: 'use_computer',
  browsers: 'use_browser',
  sessionFiles: 'show_session_file',
  watches: 'watch_session',
  plan: 'list_projects',
  planWatches: 'plan_watch',
  projects: 'create_project',
  github: 'list_repositories',
  pullRequests: 'comment_on_pull_request',
  pullRequestWatches: 'watch_pull_request',
  issues: 'list_issues',
};

describe('BotWorkModule', () => {
  // What breaks this: two areas exchanged. It compiles and starts, and moves the
  // tools within the prompt's list.
  it('contributes each area under its own name', async () => {
    const app = await Test.createTestingModule({
      providers: [
        ...Reflect.getMetadata(MODULE_METADATA.PROVIDERS, BotWorkModule),
        BotToolAreaRegistry,
      ],
    })
      // Listing the tools reads none of their dependencies.
      .useMocker(() => ({}))
      .compile();

    const registry = app.get(BotToolAreaRegistry);
    const first = (area: BotToolArea) => area.definitions()[0]?.name;
    const contributed = BOT_CONTRIBUTED_AREAS.filter((name) => name in FIRST_TOOLS);
    expect(
      Object.fromEntries(contributed.map((name) => [name, first(registry.get(name))])),
    ).toEqual(FIRST_TOOLS);
  });
});
