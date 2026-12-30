import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import express, { type Response } from 'express';

/**
 * An Express response over a socket nobody reads: Node's own response wearing
 * Express's methods, as Express dresses it per request, so a handler that
 * takes `@Res()` can be called directly and its answer read off the object.
 */
export function expressResponse(): Response {
  return Object.assign(new ServerResponse(new IncomingMessage(new Socket())), express.response);
}
