#!/usr/bin/env node
// Do `search_mail` and `read_mail_thread` see the same mail over Google's
// Gmail MCP server as over the REST API the `mail` module calls today?
// See ../../gmail-over-mcp.md, "How to run the parity check".
//
//   GMAIL_REST_TOKEN=<access token, today's client, gmail.modify> \
//   GMAIL_MCP_TOKEN=<access token, the agent client, gmail.modify> \
//   node parity.mjs 'from:acme newer_than:30d' 'has:attachment newer_than:7d'
//
// Both tokens must belong to the same Google account. It only reads.

const REST = 'https://gmail.googleapis.com/gmail/v1/users/me';
const MCP = 'https://gmailmcp.googleapis.com/mcp/v1';
const PAGE = 25; // search_mail's largest page
const THREADS_READ = 5; // threads read in full per query

const restToken = process.env.GMAIL_REST_TOKEN;
const mcpToken = process.env.GMAIL_MCP_TOKEN;
const queries = process.argv.slice(2);
if (!restToken || !mcpToken || queries.length === 0) {
  console.error('Set GMAIL_REST_TOKEN and GMAIL_MCP_TOKEN, and pass one or more Gmail queries.');
  process.exit(2);
}

async function rest(path, params = {}) {
  const url = new URL(`${REST}/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.append(key, value);
  const response = await fetch(url, { headers: { authorization: `Bearer ${restToken}` } });
  if (!response.ok) throw new Error(`REST ${path}: ${response.status} ${await response.text()}`);
  return response.json();
}

let mcpSession = null;
let rpcId = 0;
const mcpUsage = { requests: 0 };

/** One JSON-RPC call over Streamable HTTP; the answer may come as JSON or as one SSE event. */
async function rpc(method, params) {
  const headers = {
    authorization: `Bearer ${mcpToken}`,
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...(mcpSession ? { 'mcp-session-id': mcpSession } : {}),
  };
  const id = ++rpcId;
  const response = await fetch(MCP, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
  mcpUsage.requests++;
  mcpSession = response.headers.get('mcp-session-id') ?? mcpSession;
  const text = await response.text();
  if (!response.ok) throw new Error(`MCP ${method}: ${response.status} ${text}`);
  const body = response.headers.get('content-type')?.includes('text/event-stream')
    ? text
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => JSON.parse(line.slice(5)))
        .find((message) => message.id === id)
    : JSON.parse(text);
  if (body?.error) throw new Error(`MCP ${method}: ${JSON.stringify(body.error)}`);
  return body?.result;
}

async function tool(name, args) {
  const result = await rpc('tools/call', { name, arguments: args });
  if (result?.isError) throw new Error(`${name}: ${JSON.stringify(result.content)}`);
  if (result?.structuredContent) return result.structuredContent;
  const text = result?.content?.find((part) => part.type === 'text')?.text;
  return text ? JSON.parse(text) : {};
}

const header = (message, name) =>
  message.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? '';

function restAttachments(part, out = []) {
  if (part?.filename) out.push(part.filename);
  for (const child of part?.parts ?? []) restAttachments(child, out);
  return out;
}

/** Today's search_mail: messages.list, then each message's envelope. */
async function restSearch(query) {
  const page = await rest('messages', { q: query, maxResults: String(PAGE) });
  const ids = (page.messages ?? []).map((m) => m.id);
  const messages = await Promise.all(ids.map((id) => rest(`messages/${id}`, { format: 'full' })));
  return {
    estimate: page.resultSizeEstimate ?? 0,
    messages: messages.map((m) => ({
      id: m.id,
      threadId: m.threadId,
      from: header(m, 'from'),
      subject: header(m, 'subject'),
      attachments: restAttachments(m.payload).sort(),
    })),
  };
}

async function mcpSearch(query) {
  const page = await tool('search_threads', {
    query,
    pageSize: PAGE,
    view: 'THREAD_VIEW_METADATA_ONLY',
  });
  return {
    estimate: page.resultCountEstimate ?? 0,
    omitted: page.omittedContent ?? null,
    threadIds: (page.threads ?? []).map((t) => t.id),
  };
}

const words = (text) =>
  new Set(
    String(text ?? '')
      .toLowerCase()
      .split(/\W+/)
      .filter(Boolean),
  );

/** Share of the REST body's words that the MCP body also has, 0–1. */
function overlap(a, b) {
  const left = words(a);
  if (left.size === 0) return words(b).size === 0 ? 1 : 0;
  const right = words(b);
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / left.size;
}

function restBody(part) {
  if (part?.mimeType === 'text/plain' && part.body?.data) {
    return Buffer.from(part.body.data, 'base64url').toString('utf8');
  }
  for (const child of part?.parts ?? []) {
    const found = restBody(child);
    if (found) return found;
  }
  return '';
}

async function compareThread(threadId) {
  const restThread = await rest(`threads/${threadId}`, { format: 'full' });
  const mcpThread = await tool('get_thread', { threadId, messageFormat: 'PLAIN_TEXT' });
  const mcpMessages = new Map((mcpThread.messages ?? []).map((m) => [m.id ?? m.messageId, m]));
  return (restThread.messages ?? []).map((m) => {
    const other = mcpMessages.get(m.id);
    return {
      id: m.id,
      inMcp: Boolean(other),
      attachmentsRest: restAttachments(m.payload).sort(),
      attachmentsMcp: (other?.attachments ?? []).map((a) => a.filename).sort(),
      bodyOverlap: other ? Number(overlap(restBody(m.payload), other.plaintextBody).toFixed(2)) : 0,
    };
  });
}

const report = [];
for (const query of queries) {
  const viaRest = await restSearch(query);
  const viaMcp = await mcpSearch(query);
  const restThreads = [...new Set(viaRest.messages.map((m) => m.threadId))];
  const mcpThreads = new Set(viaMcp.threadIds);
  const onlyRest = restThreads.filter((id) => !mcpThreads.has(id));
  const onlyMcp = viaMcp.threadIds.filter((id) => !restThreads.includes(id));
  const threads = [];
  for (const id of restThreads.filter((t) => mcpThreads.has(t)).slice(0, THREADS_READ)) {
    threads.push({ threadId: id, messages: await compareThread(id) });
  }
  report.push({
    query,
    estimate: { rest: viaRest.estimate, mcp: viaMcp.estimate },
    threads: { rest: restThreads.length, mcp: viaMcp.threadIds.length },
    onlyRest,
    onlyMcp,
    omitted: viaMcp.omitted,
    read: threads,
  });
}

console.log(JSON.stringify({ mcpRequests: mcpUsage.requests, report }, null, 2));
