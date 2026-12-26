/**
 * Turns every runtime must play the same: the built package is handed in, the
 * model and the tools are deterministic and in memory. Run in Chromium
 * (`e2e/`) and by a consumer that installed the packed tarball, in Node
 * (`scripts/smoke-packed.mjs`). Plain JavaScript over standard Web APIs only,
 * so it loads in both unbuilt.
 */
const KEY = 'sk-conformance-1234567890';
const NO_TOKENS = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
const TOKENS = { inputTokens: 10, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0 };

const text = (value) => ({ type: 'text', text: value });
const call = (id, name, input = {}) => ({ type: 'tool_call', id, name, input });
const delta = (value) => ({ type: 'text.delta', text: value });

/** A finished answer: its text and its calls, as a `ModelProvider` streams it. */
function answer(...content) {
  const calls = content.some((part) => part.type === 'tool_call');
  return [
    ...content.filter((part) => part.type === 'text').map((part) => delta(part.text)),
    {
      type: 'done',
      reason: calls ? 'tool_use' : 'end_turn',
      message: { role: 'assistant', content },
      usage: TOKENS,
    },
  ];
}

const failure = (error) => ({
  type: 'done',
  reason: 'error',
  message: { role: 'assistant', content: [] },
  usage: NO_TOKENS,
  error,
});

/** A model that plays one answer per call and keeps what it was sent. */
function scripted(answers, requests = []) {
  return {
    id: 'memory',
    wire: 'anthropic-messages',
    capabilities() {
      throw new Error('A turn asks for none.');
    },
    async *stream(request, signal) {
      requests.push(request);
      for (const event of answers.shift() ?? answer(text('Out of script.'))) {
        if (event !== 'hold') yield event;
        else await new Promise((resolve) => signal.addEventListener('abort', resolve));
      }
    },
  };
}

const tool = (name, run) => ({
  name,
  description: name,
  inputSchema: { type: 'object' },
  run,
});

async function collect(events, stop) {
  const seen = [];
  for await (const event of events) {
    seen.push(event);
    if (event.type === stop?.on) stop.controller.abort();
  }
  return seen;
}

const TURN = { model: 'test-model', systemPrompt: 'Be brief.', history: [], message: 'Hello' };
const never = () => new AbortController().signal;
const done = (reason = 'completed') => ({ type: 'done', reason });
const usage = (calls) => ({
  type: 'usage',
  inputTokens: 10 * calls,
  outputTokens: 2 * calls,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  context: { tokens: 10, window: null },
});

/** Server-sent events of one Anthropic Messages answer, its text cut into `pieces`. */
export function sseOf(pieces) {
  return [
    { type: 'message_start', message: { usage: { input_tokens: 10, output_tokens: 0 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    ...pieces.map((piece) => ({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: piece },
    })),
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
    { type: 'message_stop' },
  ];
}

/** Each scenario plays a turn on `sdk` (the package's root) and says what it must report. */
export const SCENARIOS = {
  async 'a gateway model and a tool, with no key given'(sdk) {
    const requests = [];
    const model = scripted(
      [answer(text('Looking.'), call('c1', 'weather', { city: 'Paris' })), answer(text('18°C.'))],
      requests,
    );
    const weather = tool('weather', async ({ city }) => ({
      content: `18°C in ${city}`,
      data: { source: 'memory' },
    }));
    const actual = await collect(sdk.runBotTurn(TURN, { model, tools: [weather] }, never()));
    return {
      actual: [actual, requests[1].messages.at(-1)],
      expected: [
        [
          delta('Looking.'),
          { type: 'text.done', text: 'Looking.' },
          { type: 'tool.started', callId: 'c1', name: 'weather', input: { city: 'Paris' } },
          {
            type: 'tool.finished',
            callId: 'c1',
            name: 'weather',
            output: '18°C in Paris',
            isError: false,
            data: { source: 'memory' },
          },
          delta('18°C.'),
          { type: 'text.done', text: '18°C.' },
          usage(2),
          done(),
        ],
        { role: 'tool', callId: 'c1', name: 'weather', content: [text('18°C in Paris')] },
      ],
    };
  },

  async 'an account over the host’s transport, its key redacted when split across deltas'(sdk) {
    const sent = [];
    const transport = {
      kind: 'http',
      async send(request) {
        sent.push(request.headers.authorization);
        return {
          status: 200,
          header: (name) => (name === 'content-type' ? 'text/event-stream' : null),
          text: async () => '',
          async *events() {
            for (const event of sseOf(['key: ', KEY.slice(0, 9), KEY.slice(9), '.']))
              yield { event: event.type, data: JSON.stringify(event) };
          },
        };
      },
    };
    const events = await collect(
      sdk.runBotTurn(
        TURN,
        {
          account: { provider: 'glm', apiKey: KEY },
          models: { open: (account) => sdk.createModelProvider(account, transport) },
          tools: [],
        },
        never(),
      ),
    );
    const shown = events.filter((event) => event.type === 'text.delta');
    return {
      actual: [
        sent,
        shown.map((event) => event.text).join(''),
        JSON.stringify(events).includes(KEY),
      ],
      expected: [[`Bearer ${KEY}`], 'key: [redacted].', false],
    };
  },

  async 'a tool that throws, as an error the model reads'(sdk) {
    const model = scripted([answer(call('c1', 'mail')), answer(text('It failed.'))]);
    const mail = tool('mail', async () => {
      throw new Error('The mail server is down.');
    });
    const events = await collect(sdk.runBotTurn(TURN, { model, tools: [mail] }, never()));
    return {
      actual: [events[1], events.at(-1)],
      expected: [
        {
          type: 'tool.finished',
          callId: 'c1',
          name: 'mail',
          output: 'The mail server is down.',
          isError: true,
        },
        done(),
      ],
    };
  },

  async 'Stop while the model writes'(sdk) {
    const controller = new AbortController();
    const model = scripted([[delta('Once upon'), 'hold']]);
    return {
      actual: await collect(sdk.runBotTurn(TURN, { model, tools: [] }, controller.signal), {
        on: 'text.delta',
        controller,
      }),
      expected: [delta('Once upon'), done('cancelled')],
    };
  },

  async 'Stop as a tool starts: it never runs'(sdk) {
    const controller = new AbortController();
    let runs = 0;
    const send = tool('send', async () => {
      runs += 1;
      return { content: 'sent' };
    });
    const model = scripted([answer(call('c1', 'send')), answer(text('Sent.'))]);
    const actual = await collect(
      sdk.runBotTurn(TURN, { model, tools: [send] }, controller.signal),
      { on: 'tool.started', controller },
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    return {
      actual: [actual, runs],
      expected: [
        [{ type: 'tool.started', callId: 'c1', name: 'send', input: {} }, done('cancelled')],
        0,
      ],
    };
  },

  async 'a failure that showed nothing is sent again, one that showed text is not'(sdk) {
    const failover = new sdk.RetryFailoverPolicy({ baseDelayMs: 1 });
    const busy = () => new sdk.ModelError('overloaded', 'memory', 'busy');
    const quiet = scripted([[failure(busy())], answer(text('Back.'))]);
    const shown = scripted([[delta('Half'), failure(busy())], answer(text('Twice.'))]);
    const again = await collect(
      sdk.runBotTurn(TURN, { model: quiet, tools: [], failover }, never()),
    );
    const once = await collect(
      sdk.runBotTurn(TURN, { model: shown, tools: [], failover }, never()),
    );
    return {
      actual: [again[0], again.at(-1), once.at(-1)],
      expected: [
        { type: 'working' },
        done(),
        { type: 'done', reason: 'failed', error: 'busy', failure: 'unavailable' },
      ],
    };
  },

  async 'the loop guard stops a call that keeps answering the same'(sdk) {
    let runs = 0;
    const poll = tool('poll', async () => {
      runs += 1;
      return { content: 'still running' };
    });
    const answers = Array.from({ length: 12 }, (_, i) => answer(call(`c${i}`, 'poll', { id: 7 })));
    const model = scripted([...answers, answer(text('Giving up.'))]);
    const events = await collect(sdk.runBotTurn(TURN, { model, tools: [poll] }, never()));
    const refused = events.filter((event) => event.data?.[sdk.LOOP_GUARD_DATA_KEY] === 'refused');
    return { actual: [runs, refused.length, events.at(-1)], expected: [10, 2, done()] };
  },

  async 'a message sent meanwhile reaches the model after the call'(sdk) {
    const requests = [];
    const model = scripted([answer(call('c1', 'look')), answer(text('Rome.'))], requests);
    const steers = [[{ id: 'm1', text: 'Rome, not Paris.' }]];
    const events = await collect(
      sdk.runBotTurn(
        TURN,
        {
          model,
          tools: [tool('look', async () => ({ content: 'Paris' }))],
          steering: { take: async () => steers.shift() ?? [] },
        },
        never(),
      ),
    );
    return {
      actual: [events[2], requests[1].messages.at(-1)],
      expected: [
        { type: 'steered', callId: 'c1', steers: [{ id: 'm1', text: 'Rome, not Paris.' }] },
        { role: 'user', content: [text('Rome, not Paris.')] },
      ],
    };
  },
};

/** Plays them all: one `{ name, actual, expected }` each, as JSON can carry it. */
export async function playAll(sdk) {
  const played = [];
  for (const [name, play] of Object.entries(SCENARIOS)) {
    played.push(JSON.parse(JSON.stringify({ name, ...(await play(sdk)) })));
  }
  return played;
}
