import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenAiCompatibleSpeechGateway } from '../openai-compatible-speech.gateway';
import { OpenAiCompatibleSpeechSynthesisGateway } from '../openai-compatible-speech-synthesis.gateway';

/**
 * How both speech directions carry a call, against offline `fetch` doubles
 * that honour the request's signal the way the platform's does: the deadline
 * covers the body as well as the headers, the answer is read no further than
 * its cap, and whatever goes wrong is the direction's own `unavailable` code
 * with its slot handed back. Each direction keeps its own deadline, cap,
 * answer format and codes.
 */

const MiB = 1024 * 1024;

function config(values: Record<string, string>): ConfigService {
  return new ConfigService({ 'voice.ttsVoice': 'alloy', ...values });
}

interface Direction {
  name: string;
  timeoutMs: number;
  maxBytes: number;
  maxInFlight: number;
  unavailable: string;
  /** The detail a refusal answered as JSON gets, in this direction's own words. */
  refusal: string;
  contentType: string;
  call: () => Promise<unknown>;
  /** An answer body exactly `size` bytes long that the direction accepts. */
  answerOf: (size: number) => Uint8Array;
  accepted: (size: number) => unknown;
}

function transcriptOfSize(size: number): Uint8Array {
  const shell = '{"text":""}';
  return new TextEncoder().encode(`{"text":"${'a'.repeat(size - shell.length)}"}`);
}

const transcription = (): Direction => {
  const gateway = new OpenAiCompatibleSpeechGateway(
    config({ 'voice.sttBaseUrl': 'https://stt.example/v1', 'voice.sttModel': 'm' }),
  );
  return {
    name: 'transcription',
    timeoutMs: 60_000,
    maxBytes: MiB,
    maxInFlight: 8,
    unavailable: 'VOICE_006',
    refusal: 'The speech-to-text server answered 500 (as application/json).',
    contentType: 'application/json',
    call: () => gateway.transcribe({ data: Buffer.from('RIFF'), language: 'en' }),
    answerOf: transcriptOfSize,
    accepted: (size) => 'a'.repeat(size - '{"text":""}'.length),
  };
};

const synthesis = (): Direction => {
  const gateway = new OpenAiCompatibleSpeechSynthesisGateway(
    config({ 'voice.ttsBaseUrl': 'https://tts.example', 'voice.ttsModel': 'm' }),
  );
  return {
    name: 'synthesis',
    timeoutMs: 30_000,
    maxBytes: MiB,
    maxInFlight: 4,
    unavailable: 'VOICE_009',
    refusal: 'The text-to-speech server answered 500 (application/json).',
    contentType: 'audio/ogg',
    call: () => gateway.synthesize('Hi.'),
    answerOf: (size) => new Uint8Array(size).fill(7),
    accepted: (size) => Buffer.alloc(size, 7),
  };
};

/** The deadlines asked for, each one a signal the test fires by hand. */
function deadlines(): { asked: number[]; fire: () => void } {
  const controllers: AbortController[] = [];
  const asked: number[] = [];
  vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
    asked.push(ms);
    const controller = new AbortController();
    controllers.push(controller);
    return controller.signal;
  });
  return {
    asked,
    fire: () => {
      for (const c of controllers)
        c.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    },
  };
}

/** A body that sends its first bytes and then nothing, erroring when the request is aborted. */
function stalledBody(signal: AbortSignal, onCancel: () => void): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('{"te'));
      signal.addEventListener('abort', () => controller.error(signal.reason));
    },
    cancel: onCancel,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each([
  ['transcription', transcription],
  ['synthesis', synthesis],
])('%s transport', (_name, make) => {
  // What breaks this: one direction's answer read or parsed wrong after the shared read.
  it('answers what the provider sent, under its own deadline', async () => {
    const { asked } = deadlines();
    const direction = make();
    const body = direction.answerOf(64);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { headers: { 'content-type': direction.contentType } })),
    );
    await expect(direction.call()).resolves.toEqual(direction.accepted(64));
    expect(asked).toEqual([direction.timeoutMs]);
  });

  // What breaks this: the shared read folding one direction's refusal wording into the other's.
  it('answers a refusal with its own code and wording, never the body', async () => {
    const direction = make();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('{"error":"secret echo"}', {
            status: 500,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          }),
      ),
    );
    const error = await direction.call().catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: direction.unavailable, detail: direction.refusal });
  });

  // What breaks this: the network error's own words, which can quote the request, in the public answer.
  it('says only that the provider could not be reached, and keeps why as the cause', async () => {
    const failure = new TypeError('connect to secret.internal failed for key sk-1');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(failure));
    const error = await make()
      .call()
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({
      detail: expect.stringMatching(/^The [a-z-]+ server could not be reached\.$/),
      cause: failure,
    });
  });

  // What breaks this: a provider that never answers holding the request past the deadline as a raw abort.
  it('answers its unavailable code when the deadline fires before the headers', async () => {
    const { fire } = deadlines();
    const direction = make();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise<Response>((_, reject) =>
            init.signal?.addEventListener('abort', () => reject(init.signal?.reason)),
          ),
      ),
    );
    const call = direction.call();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    fire();
    await expect(call).rejects.toMatchObject({
      code: direction.unavailable,
      detail: expect.stringContaining('could not be reached'),
      cause: expect.objectContaining({ name: 'TimeoutError' }),
    });
  });

  // What breaks this: a body read outside the guarded call, so a stall past the deadline escapes as a 500.
  it('answers its unavailable code when the body stalls past the deadline', async () => {
    const { fire } = deadlines();
    const direction = make();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (_url: string, init: RequestInit) =>
          new Response(
            stalledBody(init.signal as AbortSignal, () => undefined),
            {
              headers: { 'content-type': direction.contentType },
            },
          ),
      ),
    );
    const call = direction.call();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    fire();
    await expect(call).rejects.toMatchObject({
      code: direction.unavailable,
      detail: expect.stringContaining('could not be reached'),
      cause: expect.objectContaining({ name: 'TimeoutError' }),
    });
  });

  // What breaks this: an off-by-one at the cap, refusing a full answer or accepting one byte past it.
  it('accepts an answer of exactly its cap and refuses one byte more', async () => {
    const direction = make();
    const sizes = [direction.maxBytes, direction.maxBytes + 1];
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(direction.answerOf(sizes.shift() as number), {
            headers: { 'content-type': direction.contentType },
          }),
      ),
    );
    const answer = await direction.call();
    const expected = direction.accepted(direction.maxBytes);
    // A megabyte compared with `equals`, not `toEqual`'s element walk, which outlasts the timeout under load.
    expect(
      Buffer.from(answer as string | Buffer).equals(Buffer.from(expected as string | Buffer)),
    ).toBe(true);
    await expect(direction.call()).rejects.toMatchObject({ code: direction.unavailable });
  });

  // What breaks this: a faulty server's endless body buffered into the API's memory before it is refused.
  it('stops reading a stream past its cap and cancels the rest', async () => {
    const direction = make();
    let pulled = 0;
    let cancelled = false;
    // Forty chunks, ten times the cap: finite, so a read that does not stop still ends and fails here.
    const oversized = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(256 * 1024).fill(0x61));
        if (pulled === 40) controller.close();
      },
      cancel() {
        cancelled = true;
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(oversized, { headers: { 'content-type': direction.contentType } }),
      ),
    );
    await expect(direction.call()).rejects.toMatchObject({ code: direction.unavailable });
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(10);
  });

  // What breaks this: a failed read keeping its slot, so a few stalls lock the provider out for good.
  it('hands every slot back after stalled calls fail, so the next call goes out', async () => {
    const { fire } = deadlines();
    const direction = make();
    const fetch = vi.fn(
      async (_url: string, init: RequestInit) =>
        new Response(
          stalledBody(init.signal as AbortSignal, () => undefined),
          {
            headers: { 'content-type': direction.contentType },
          },
        ),
    );
    vi.stubGlobal('fetch', fetch);
    const stalled = Array.from({ length: direction.maxInFlight }, () =>
      direction.call().catch((error: unknown) => error),
    );
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(direction.maxInFlight));
    const queued = direction.call();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetch).toHaveBeenCalledTimes(direction.maxInFlight);

    fetch.mockImplementation(
      async () =>
        new Response(direction.answerOf(64), {
          headers: { 'content-type': direction.contentType },
        }),
    );
    fire();
    for (const error of await Promise.all(stalled)) {
      expect(error).toMatchObject({ code: direction.unavailable });
    }
    await expect(queued).resolves.toEqual(direction.accepted(64));
  });
});

describe('transcription answer decoding', () => {
  // What breaks this: decoding the capped bytes differently from `response.text()`, which drops a UTF-8 BOM.
  it('reads a transcript a server sends behind a byte-order mark', async () => {
    const direction = transcription();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('{"text":"hi"}')]),
            {
              headers: { 'content-type': 'application/json' },
            },
          ),
      ),
    );
    await expect(direction.call()).resolves.toBe('hi');
  });
});
