import { type IncomingHttpHeaders, IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { SetMetadata, type Type } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { ExpressAdapter } from '@nestjs/platform-express';
import type { Request, Response } from 'express';

/**
 * Nest's own execution context over one HTTP exchange: what a guard, an
 * interceptor or a filter is handed. It is Nest's class rather than a literal
 * of its interface, so `switchToHttp().getRequest()` answers as it does in the
 * app.
 */
export function httpContext(
  request: object,
  options: {
    response?: object;
    controller?: Type<unknown>;
    handler?: (...args: never[]) => unknown;
  } = {},
): ExecutionContextHost {
  const { response = {}, controller = class Controller {}, handler = () => undefined } = options;
  const context = new ExecutionContextHost([request, response], controller, handler);
  context.setType('http');
  return context;
}

/**
 * A route handler carrying the metadata its decorators would write, for a guard
 * to read with Nest's own `Reflector`.
 */
export function routeDeclaring(metadata: Record<string, unknown>): () => void {
  const handler = () => undefined;
  for (const [key, value] of Object.entries(metadata)) SetMetadata(key, value)(handler);
  return handler;
}

/**
 * One request and its response as Express hands them to a controller. Express
 * makes them out of Node's own by swapping their prototypes, so they are taken
 * from an application that was handed a request; it listens on nothing.
 */
export function expressExchange(headers: IncomingHttpHeaders = {}): {
  req: Request;
  res: Response;
} {
  const exchanges: { req: Request; res: Response }[] = [];
  const express = new ExpressAdapter();
  express.use((req: Request, res: Response) => {
    exchanges.push({ req, res });
  });
  express.initHttpServer({});

  const message = new IncomingMessage(new Socket());
  message.method = 'GET';
  message.url = '/';
  message.headers = headers;
  express.getHttpServer().emit('request', message, new ServerResponse(message));

  const [exchange] = exchanges;
  if (!exchange) throw new Error('Express did not hand the request over');
  return exchange;
}
