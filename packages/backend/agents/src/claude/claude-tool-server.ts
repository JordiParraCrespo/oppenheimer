import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { BotEngineTool } from '../bot-engine';
import type { ToolCallData } from '../turn';
import { TOOL_SERVER_NAME, type ToolTurn, toolCaller, toolListing } from './claude-tool-call';

/** Where Claude Code names, in a call's `_meta`, the tool use the call answers. */
const TOOL_USE_ID_META = 'claudecode/toolUseId';

/** Our tools as an in-process MCP server, for Claude Code run by this process. */
export function createToolServer(
  tools: BotEngineTool[],
  turn: ToolTurn,
  made: ToolCallData,
): McpServer {
  const mcp = new McpServer(
    { name: TOOL_SERVER_NAME, version: '1.0.0' },
    { capabilities: { tools: {} } },
  );
  const serve = toolCaller(tools, turn, made);
  mcp.server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: toolListing(tools).map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      // Claude Code runs a turn's calls side by side only when every one of
      // them says it only reads; without the hint it runs them one by one.
      ...(tool.readOnly ? { annotations: { readOnlyHint: true } } : {}),
      // A tool that may not wait is loaded up front; the rest Claude Code may
      // defer behind its tool search (`claudeToolSearch`).
      ...(tool.alwaysLoad ? { _meta: { 'anthropic/alwaysLoad': true } } : {}),
    })),
  }));
  mcp.server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const answer = await serve(
      request.params.name,
      request.params.arguments ?? {},
      request.params._meta?.[TOOL_USE_ID_META],
      extra.signal,
    );
    return {
      content: [
        { type: 'text' as const, text: `${answer.text}${answer.steered}` },
        ...answer.images.map((image) => ({
          type: 'image' as const,
          data: image.data,
          mimeType: image.mimeType,
        })),
      ],
      isError: answer.isError,
    };
  });
  return mcp;
}
