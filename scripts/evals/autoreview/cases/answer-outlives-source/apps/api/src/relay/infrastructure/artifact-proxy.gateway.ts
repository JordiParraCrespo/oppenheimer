import { type IncomingMessage, request, type ServerResponse } from 'node:http';
import { Injectable } from '@nestjs/common';
import { LinkPortAgent } from './link-port.agent';

/** What a file on a host may say about itself to the browser. */
const PASSED_HEADERS = ['content-type', 'content-length', 'etag', 'last-modified'] as const;

/**
 * Serves a file a session published, straight from its host: the request goes
 * down the runner's link and the answer comes back through it. The caller has
 * already been authorized for the session.
 */
@Injectable()
export class ArtifactProxyGateway {
  constructor(private readonly agent: LinkPortAgent) {}

  serve(req: IncomingMessage, res: ServerResponse, artifactId: string): void {
    const upstream = request({
      agent: this.agent,
      method: 'GET',
      path: `/artifacts/${encodeURIComponent(artifactId)}`,
    });
    upstream.on('response', (answer) => {
      const headers: Record<string, string> = {
        'cache-control': 'private, no-cache',
        'content-disposition': 'attachment',
        'x-content-type-options': 'nosniff',
      };
      for (const name of PASSED_HEADERS) {
        const value = answer.headers[name];
        if (value) headers[name] = value;
      }
      res.writeHead(answer.statusCode ?? 502, headers);
      answer.pipe(res);
    });
    upstream.on('error', () => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end('The host did not answer.');
    });
    req.on('error', () => upstream.destroy());
    res.on('close', () => {
      if (!res.writableFinished) upstream.destroy();
    });
    upstream.end();
  }
}
