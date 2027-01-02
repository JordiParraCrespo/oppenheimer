import { Controller, Get, Ip } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { trustProxyHops } from '../trust-proxy';

@Controller('ip')
class IpController {
  @Get()
  ip(@Ip() ip: string): string {
    return ip;
  }
}

/** The address a token's IP allowlist is checked against, for a request that claims to be forwarded. */
describe('trustProxyHops', () => {
  let app: NestExpressApplication;

  afterEach(() => app.close());

  async function addressSeen(hops: number, forwardedFor: string): Promise<string> {
    const module = await Test.createTestingModule({ controllers: [IpController] }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    trustProxyHops(app, hops);
    await app.listen(0, '127.0.0.1');
    const answer = await fetch(`${await app.getUrl()}/ip`, {
      headers: { 'X-Forwarded-For': forwardedFor },
    });
    return answer.text();
  }

  it('believes no header with no proxy in front, or a client would name its own address', async () => {
    expect(await addressSeen(0, '203.0.113.7')).toBe('127.0.0.1');
  });

  it('takes the address the one proxy added, and not the one the client sent before it', async () => {
    expect(await addressSeen(1, '198.51.100.1, 203.0.113.7')).toBe('203.0.113.7');
  });

  it('counts two proxies as two, and not the inner one as the client', async () => {
    expect(await addressSeen(2, '198.51.100.1, 203.0.113.7, 10.0.0.2')).toBe('203.0.113.7');
  });
});
