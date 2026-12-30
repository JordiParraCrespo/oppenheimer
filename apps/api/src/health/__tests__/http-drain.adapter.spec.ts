/**
 * What a stop does to the requests an application is serving, over a real
 * socket: one being answered is finished, an event stream is not waited for,
 * and nothing holds the stop past the limit.
 */
import { setTimeout as delay } from 'node:timers/promises';
import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpDrainAdapter } from '../infrastructure/http-drain.adapter';

let finish: () => void = () => {};
let started: () => void = () => {};

/** Two bare routes: `/slow` answers once `finish()` is called, `/stream` never ends. */
function mountRoutes(app: INestApplication): void {
  const http = app.getHttpAdapter();
  http.get('/slow', async (_request: Request, response: Response) => {
    started();
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    response.json({ answered: true });
  });
  http.get('/stream', (_request: Request, response: Response) => {
    response.setHeader('content-type', 'text/event-stream; charset=utf-8');
    response.write('data: ready\n\n');
  });
}

describe('HttpDrainAdapter', () => {
  let app: INestApplication;
  let url: string;
  const closed: string[] = [];

  beforeEach(async () => {
    closed.length = 0;
    const moduleRef = await Test.createTestingModule({
      providers: [
        HttpDrainAdapter,
        {
          provide: 'DATABASE',
          useValue: { onApplicationShutdown: () => closed.push('database') },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ forceCloseConnections: true });
    mountRoutes(app);
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });

  afterEach(async () => {
    finish();
    vi.restoreAllMocks();
  });

  /** A request the application is now answering. */
  async function slowRequest(): Promise<Promise<globalThis.Response>[]> {
    const reached = new Promise<void>((resolve) => {
      started = resolve;
    });
    const response = fetch(`${url}/slow`);
    response.catch(() => undefined);
    await reached;
    // In an array, so the caller awaits the arrival and not the answer.
    return [response];
  }

  it('finishes a request being answered before anything it needs is closed', async () => {
    const [response] = await slowRequest();

    const closing = app.close();
    await delay(100);
    expect(closed).toEqual([]);
    await expect(fetch(`${url}/slow`)).rejects.toThrow();

    finish();
    expect(await (await response).json()).toEqual({ answered: true });
    await closing;
    expect(closed).toEqual(['database']);
  });

  it('does not wait for an open event stream', async () => {
    const stream = await fetch(`${url}/stream`);
    const startedAt = performance.now();

    await app.close();

    expect(performance.now() - startedAt).toBeLessThan(2_000);
    await expect(stream.text()).rejects.toThrow();
  });

  it('cuts a request that outlasts the limit, and says how many', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const [response] = await slowRequest();

    await app.close();

    await expect(response).rejects.toThrow();
    expect(closed).toEqual(['database']);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ requests: 1 }));
    // The four seconds pass for real: the socket needs its own timers.
  }, 10_000);
});
