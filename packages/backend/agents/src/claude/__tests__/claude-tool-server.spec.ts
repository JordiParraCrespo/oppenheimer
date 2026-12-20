/**
 * What Claude Code reads of our tools from the in-process MCP server. The
 * regression this holds: a tool that only reads, served without
 * `readOnlyHint`, so Claude Code runs a turn's lookups one after another
 * when the model asked for them all at once.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, it } from 'vitest';
import type { BotEngineTool } from '../../bot-engine';
import { ToolCallData } from '../../turn';
import { createToolServer } from '../claude-tool-server';

function tool(name: string, readOnly?: boolean): BotEngineTool {
  return {
    name,
    description: name,
    inputSchema: { properties: {} },
    ...(readOnly === undefined ? {} : { readOnly }),
    run: async () => ({ content: 'ok' }),
  };
}

async function listed(tools: BotEngineTool[]) {
  const server = createToolServer(
    tools,
    { signal: new AbortController().signal, apiKey: 'key' },
    new ToolCallData(),
  );
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'spec', version: '1.0.0' });
  await client.connect(clientSide);
  const { tools: served } = await client.listTools();
  await client.close();
  return new Map(served.map((each) => [each.name, each]));
}

describe('createToolServer', () => {
  it('marks a tool that only reads with readOnlyHint, so Claude Code may run several at once', async () => {
    const served = await listed([tool('get_session', true), tool('sessions_start')]);
    expect(served.get('get_session')?.annotations).toEqual({ readOnlyHint: true });
    expect(served.get('sessions_start')?.annotations).toBeUndefined();
  });
});
