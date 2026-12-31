import { lookup } from 'node:dns/promises';
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { Injectable } from '@nestjs/common';
import { Duration, untilAborted } from '@oppenheimer/backend-core';
import { causeOf } from '../../../domain/messages/bot-step-cause.policy';
import { promptText } from '../../../domain/tools/bot-prompt-text.policy';
import { isPublicAddress, refuseUrl } from '../domain/web-address.policy';
import { readPage } from '../domain/web-page-text.policy';
import type { WebMiss } from '../domain/web-reason.policy';
import { structuredDataOf } from './product-structured-data.util';
import type { WebImageResult, WebPageMiss, WebPagePort, WebPageResult } from './web-page.port';

/** Redirects followed before giving up. */
const MAX_REDIRECTS = 5;
/** One fetch, redirects included. */
const FETCH_TIMEOUT_MS = 15_000;
/** The most of a page's body that is read; the rest is cut. */
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const PAGE_ACCEPT = 'text/html, text/plain, application/json, */*;q=0.5';
const IMAGE_ACCEPT = 'image/png, image/jpeg, image/gif, image/webp, image/*;q=0.8';
const USER_AGENT = 'OppenheimerBot/1.0 (+https://oppenheimer.dev/bots)';

const TEXT_TYPES = /^(text\/|application\/(json|xml|xhtml\+xml|[\w.+-]+\+(json|xml))\b)/i;

/**
 * `web_fetch` over Node's own HTTP client, so the address checked is the
 * address connected to: a host name is resolved here, every answer must be
 * public (`isPublicAddress`), and the connection is pinned to the first one
 * (no second lookup an attacker's DNS could answer differently). Redirects
 * are followed by hand and each is checked again. No cookies, no auth, no
 * proxy, a fixed user agent; 15 s and 2 MB at most for a page, and for an
 * image the size its caller takes.
 *
 * Budget: the web is not one system with one limit, so
 * the bound is ours: `web_fetch` allows a turn ten calls, `show_image` eight
 * images, and a turn at most one call at a time.
 */
@Injectable()
export class GuardedWebPageAdapter implements WebPagePort {
  async fetch(url: string, signal: AbortSignal): Promise<WebPageResult> {
    const result = await this.follow(url, PAGE_ACCEPT, MAX_PAGE_BYTES, signal);
    return result.kind === 'response' ? this.page(result.url, result.response) : result;
  }

  async fetchImage(url: string, maxBytes: number, signal: AbortSignal): Promise<WebImageResult> {
    // One byte over the limit is read, so an image of exactly the limit is whole.
    const result = await this.follow(url, IMAGE_ACCEPT, maxBytes + 1, signal);
    if (result.kind !== 'response') return result;
    const { response } = result;
    if (response.status < 200 || response.status >= 300) {
      const status = String(response.status);
      return {
        kind: 'failed',
        reason: promptText('web/tools.fetch-image-answered', { status }),
        cause: causeOf('addressAnswered', { status }),
      };
    }
    if (response.truncated) {
      return {
        kind: 'refused',
        reason: promptText('web/tools.fetch-image-reason', { maxBytes: String(maxBytes) }),
        cause: causeOf('imageTooLarge'),
      };
    }
    return { kind: 'image', image: { url: result.url.toString(), bytes: response.body } };
  }

  /** The answer at `url` once redirects are followed, every address on the way checked. */
  private async follow(
    url: string,
    accept: string,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<{ kind: 'response'; url: URL; response: Response } | WebPageMiss> {
    let current: URL;
    try {
      current = new URL(url);
    } catch {
      return {
        kind: 'refused',
        reason: promptText('web/tools.refused-not-a-url'),
        cause: causeOf('urlInvalid'),
      };
    }
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(FETCH_TIMEOUT_MS)]);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const refusal = refuseUrl(current);
      if (refusal) return { kind: 'refused', ...refusal };
      let pinned: Awaited<ReturnType<GuardedWebPageAdapter['resolve']>>;
      try {
        pinned = await untilAborted(
          () => this.resolve(current.hostname.replace(/^\[|\]$/g, '')),
          deadline,
        );
      } catch {
        return { kind: 'failed', ...networkMiss(null, deadline) };
      }
      if ('reason' in pinned) return { kind: 'refused', ...pinned };
      let response: Response;
      try {
        response = await this.get(current, pinned, { accept, maxBytes }, deadline);
      } catch (error) {
        return { kind: 'failed', ...networkMiss(error, deadline) };
      }
      if (response.status >= 300 && response.status < 400 && response.location) {
        current = new URL(response.location, current);
        continue;
      }
      return { kind: 'response', url: current, response };
    }
    const max = String(MAX_REDIRECTS);
    return {
      kind: 'failed',
      reason: promptText('web/tools.too-many-redirects', { max }),
      cause: causeOf('tooManyRedirects', { max }),
    };
  }

  /** The address to connect to, every one the name resolves to having been checked. */
  private async resolve(host: string): Promise<{ address: string; family: number } | WebMiss> {
    if (isIP(host)) return { address: host, family: isIP(host) };
    let addresses: { address: string; family: number }[];
    try {
      addresses = await lookup(host, { all: true, verbatim: true });
    } catch {
      return {
        reason: promptText('web/tools.resolve-reason-name-does-resolve', { host }),
        cause: causeOf('nameUnresolved', { host }),
      };
    }
    if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
      return {
        reason: promptText('web/tools.resolve-reason-address-public-internet'),
        cause: causeOf('addressPrivate'),
      };
    }
    return addresses[0];
  }

  private get(
    url: URL,
    pinned: { address: string; family: number },
    body: { accept: string; maxBytes: number },
    signal: AbortSignal,
  ): Promise<Response> {
    const pin: LookupFunction = (_hostname, options, callback) => {
      if (options.all) callback(null, [pinned]);
      else callback(null, pinned.address, pinned.family);
    };
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    return new Promise((resolve, reject) => {
      const outgoing = send(
        url,
        {
          method: 'GET',
          lookup: pin,
          agent: false,
          signal,
          headers: {
            'user-agent': USER_AGENT,
            accept: body.accept,
          },
        },
        (incoming) => readBody(incoming, body.maxBytes).then(resolve, reject),
      );
      outgoing.on('error', reject);
      outgoing.end();
    });
  }

  private page(url: URL, response: Response): WebPageResult {
    const type = (response.contentType ?? '').split(';')[0].trim();
    const contentType = type || 'unknown';
    if (!TEXT_TYPES.test(contentType)) {
      return {
        kind: 'refused',
        reason: promptText('web/tools.page-reason', { contentType }),
        cause: type ? causeOf('pageNotText', { type }) : causeOf('pageNoType'),
      };
    }
    const body = response.body.toString('utf8');
    return {
      kind: 'page',
      page: {
        url: url.toString(),
        status: response.status,
        contentType,
        ...readPage(body, contentType),
        structuredData: /html/i.test(contentType) ? structuredDataOf(body) : [],
        truncated: response.truncated,
      },
    };
  }
}

interface Response {
  status: number;
  location: string | null;
  contentType: string | null;
  body: Buffer;
  truncated: boolean;
}

function readBody(incoming: IncomingMessage, maxBytes: number): Promise<Response> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let truncated = false;
    const done = () =>
      resolve({
        status: incoming.statusCode ?? 0,
        location: typeof incoming.headers.location === 'string' ? incoming.headers.location : null,
        contentType: incoming.headers['content-type'] ?? null,
        body: Buffer.concat(chunks),
        truncated,
      });
    incoming.on('data', (chunk: Buffer) => {
      if (truncated) return;
      const room = maxBytes - size;
      chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
      size += Math.min(chunk.length, room);
      if (size >= maxBytes) {
        truncated = true;
        incoming.destroy();
        done();
      }
    });
    incoming.on('end', done);
    incoming.on('error', (error) => (truncated ? undefined : reject(error)));
  });
}

function networkMiss(error: unknown, signal: AbortSignal): WebMiss {
  if (signal.aborted) {
    const seconds = String(Duration.milliseconds(FETCH_TIMEOUT_MS).toSeconds());
    return {
      reason: promptText('web/tools.no-answer', { seconds }),
      cause: causeOf('webNoAnswer', { seconds }),
    };
  }
  const code = (error as { code?: string }).code;
  return code
    ? {
        reason: promptText('web/tools.connection-failed-code', { code }),
        cause: causeOf('connectionFailedCode', { code }),
      }
    : { reason: promptText('web/tools.connection-failed'), cause: causeOf('connectionFailed') };
}
