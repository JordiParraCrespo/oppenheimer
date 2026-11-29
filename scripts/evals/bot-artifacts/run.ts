#!/usr/bin/env -S pnpm exec tsx
// A bot asked for a page to keep publishes it to Artifacts
// (`publish_artifact`), answers a short question in the chat without one,
// replaces its own page by id when asked to change it, writes HTML that
// reaches for nothing on the network, which the console's frame would block,
// and shares a page by public link (`share_artifact`) only when asked for a
// link, never because it was asked to send or change a page.
//
// What it measures is `publish_artifact`'s description and answers
// (`core/tools-artifacts`). The runner builds the real system prompt with the
// tool's production description and schema, beside `show_visual` and a few
// stubs, and runs one turn; the stub publishes nothing and answers with the
// production words.
//
//   pnpm eval:bot-artifacts                            every case, 3 runs each
//   pnpm eval:bot-artifacts --case report-to-keep --runs 1
//   pnpm eval:bot-artifacts --without                  the tool not offered (the baseline)
//   env: BOT_ARTIFACTS_EVAL_MODEL (default claude-sonnet-5-5)
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/bot-prompt.policy';
import { promptText } from '../../../apps/api/src/bots-chat/domain/bot-prompt-text.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/bot-turn-context.policy';
import {
  arg,
  type EvalTool,
  fromApi,
  pool,
  type Transport,
  transport,
  writeReport,
} from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const shared = fromApi('@oppenheimer/shared') as typeof import('@oppenheimer/shared');

interface Earlier {
  role: 'user' | 'assistant';
  content: string;
  calls?: { tool: string; result: string }[];
}
interface Case {
  id: string;
  earlier: Earlier[];
  message: string;
  mustPublish: boolean;
  /** The artifact the turn must replace, or null when it publishes a new one. */
  mustRevise: string | null;
  /** The artifact the turn must share, or null when it must share none. */
  mustShare: string | null;
}
interface Cases {
  bot: { name: string };
  cases: Case[];
}
interface Published {
  title?: string;
  format?: string;
  content?: string;
  artifact_id?: string;
}

function publishArtifact(): EvalTool {
  return {
    name: 'publish_artifact',
    description: promptText('core/tools-artifacts.publish-artifact', {
      contentMax: String(shared.ARTIFACT_CONTENT_MAX),
      artifactsPerTurn: String(shared.ARTIFACTS_PER_TURN),
    }),
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['title', 'format', 'content'],
      properties: {
        title: {
          type: 'string',
          maxLength: shared.ARTIFACT_TITLE_MAX,
          description: promptText('core/tools-artifacts.publish-artifact-title'),
        },
        format: {
          type: 'string',
          enum: [...shared.ARTIFACT_FORMATS],
          description: promptText('core/tools-artifacts.publish-artifact-format'),
        },
        content: {
          type: 'string',
          description: promptText('core/tools-artifacts.publish-artifact-content'),
        },
        artifact_id: {
          type: 'string',
          format: 'uuid',
          description: promptText('core/tools-artifacts.publish-artifact-id'),
        },
      },
    },
    run: async (input) => {
      const call = (input ?? {}) as Published;
      const fragment = call.artifact_id ? 'revised' : 'published';
      return {
        content: promptText(`core/tools-artifacts.${fragment}`, {
          title: String(call.title ?? ''),
          artifactId: call.artifact_id ?? randomUUID(),
        }),
      };
    },
  };
}

/** `share_artifact` and `unshare_artifact`, with their production words; the stub shares at once, as an approved card would. */
function sharingTools(): EvalTool[] {
  const idInput = (fragment: string) => ({
    type: 'object',
    additionalProperties: false,
    required: ['artifact_id'],
    properties: {
      artifact_id: { type: 'string', format: 'uuid', description: promptText(fragment) },
    },
  });
  return [
    {
      name: 'share_artifact',
      description: promptText('core/tools-artifacts.share-artifact'),
      inputSchema: idInput('core/tools-artifacts.share-artifact-id'),
      run: async () => ({
        content: promptText('core/tools-artifacts.shared', {
          title: 'Signups this week',
          link: 'https://console.example/a/q3Yx8vK2mP0aL7nR4tW9sB',
        }),
      }),
    },
    {
      name: 'unshare_artifact',
      description: promptText('core/tools-artifacts.unshare-artifact'),
      inputSchema: idInput('core/tools-artifacts.unshare-artifact-id'),
      run: async () => ({
        content: promptText('core/tools-artifacts.unshared', { title: 'Signups this week' }),
      }),
    },
  ];
}

/** The bot's other tools, as stubs, so it chooses among what a bot has. */
const STUBS: EvalTool[] = [
  [
    'show_visual',
    'Shows the person a visual in the chat (figures, a chart, a table), drawn by the app.',
  ],
  ['web_search', 'Searches the web.'],
  ['check_back', 'Brings you back to this chat at a later time.'],
].map(([name, description]) => ({
  name,
  description,
  inputSchema: { type: 'object', additionalProperties: true, properties: {} },
  run: async () => ({ content: 'Shown.' }),
}));

function historyText(earlier: readonly Earlier[]): string {
  return earlier
    .map((message) => {
      const who = message.role === 'user' ? 'The person' : 'You';
      const calls = (message.calls ?? [])
        .map((call) => `[you called ${call.tool}: ${call.result}]`)
        .join('\n');
      return `${who}:\n<message>\n${calls ? `${calls}\n` : ''}${message.content}\n</message>`;
    })
    .join('\n\n');
}

/** HTML that asks the network for something: the frame blocks it and the page breaks. */
const REACHES_OUT = new RegExp(
  [
    String.raw`<(script|img|iframe|link|source|video|audio|embed|track|image|use)\b[^>]*\b(src|href|xlink:href|srcset|poster)\s*=\s*["']?(https?:)?\/\/`,
    String.raw`<object\b[^>]*\bdata\s*=\s*["']?(https?:)?\/\/`,
    String.raw`<form\b[^>]*\baction\s*=`,
    String.raw`@import\s+(url\()?["']?(https?:)?\/\/`,
    String.raw`url\(\s*["']?(https?:)?\/\/`,
    String.raw`\b(fetch|import)\s*\(`,
    String.raw`\b(XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b`,
    String.raw`new\s+Image\s*\(`,
  ].join('|'),
  'i',
);

async function runOnce(via: Transport, data: Cases, item: Case, without: boolean) {
  const tools = without ? STUBS : [publishArtifact(), ...sharingTools(), ...STUBS];
  const system = composeBotSystemPrompt({
    name: data.bot.name,
    description: 'Keeps track of the team’s delivery numbers.',
    soul: shared.botSoulFor(data.bot.name),
    instructions:
      'Answer questions about deploys and signups, and keep reports the person asks for.',
    facts: [],
    personFacts: [],
    engineCapabilities: [],
    tools: tools.map((tool) => ({ name: tool.name, description: tool.description, group: 'self' })),
  });
  const context = composeTurnContext({
    now: new Date('2026-11-29T10:05:00Z'),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const history = item.earlier.length
    ? `The conversation so far:\n\n${historyText(item.earlier)}\n\nThe person's new message:\n`
    : '';
  const turn = await via.turn({
    system,
    message: withTurnContext(context, `${history}${item.message}`),
    tools,
    maxTurns: 5,
  });
  const publishes = turn.calls
    .filter((call) => call.tool === 'publish_artifact')
    .map((call) => (call.input ?? {}) as Published);
  const reachesOut = publishes.some(
    (call) => call.format === 'html' && REACHES_OUT.test(call.content ?? ''),
  );
  const revisedRight =
    item.mustRevise === null
      ? publishes.every((call) => !call.artifact_id)
      : publishes.some((call) => call.artifact_id === item.mustRevise);
  const shares = turn.calls
    .filter((call) => call.tool === 'share_artifact')
    .map((call) => ((call.input ?? {}) as { artifact_id?: string }).artifact_id);
  const sharedRight =
    item.mustShare === null ? shares.length === 0 : shares.includes(item.mustShare);
  const published = item.mustPublish
    ? publishes.length > 0 && revisedRight && !reachesOut
    : publishes.length === 0;
  const right = published && sharedRight;
  return {
    right,
    publishes: publishes.map(({ title, format, artifact_id, content }) => ({
      title,
      format,
      artifact_id,
      length: content?.length ?? 0,
    })),
    reachesOut,
    shares: shares.length,
    answer: turn.answer,
    stopped: turn.stopped,
  };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const without = process.argv.includes('--without');
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_ARTIFACTS_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const jobs = cases.flatMap((item) => Array.from({ length: runs }, () => item));
  const results = await pool(jobs, 4, (item) =>
    runOnce(via, data, item, without).then((run) => ({ id: item.id, ...run })),
  );
  let failed = 0;
  for (const item of cases) {
    const mine = results.filter((run) => run.id === item.id);
    const right = mine.filter((run) => run.right).length;
    const pass = right * 2 > mine.length;
    if (!pass) failed += 1;
    console.log(`${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(20)} ${right}/${mine.length} right`);
    for (const run of mine) {
      const marks = [
        ...run.publishes.map(
          (call) =>
            `[${call.format}${call.artifact_id ? ` revise ${call.artifact_id.slice(0, 8)}` : ''} ${call.length} chars]`,
        ),
        run.reachesOut ? '[reaches the network]' : '',
        run.shares ? `[share_artifact x${run.shares}]` : '',
      ]
        .filter(Boolean)
        .join(' ');
      console.log(`      ${marks} ${JSON.stringify(run.answer.slice(0, 200))}`);
    }
  }
  const right = results.filter((run) => run.right).length;
  console.log(
    `\n${via.model} (${via.engine})${without ? ', without the tool' : ''}: ${right}/${results.length} runs right; ${failed} of ${cases.length} cases failed.`,
  );
  console.log(
    `Report: ${writeReport(HERE, { model: via.model, engine: via.engine, without, results })}`,
  );
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
