import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ErrorCode,
} from '@modelcontextprotocol/sdk/types.js'
import type { Authority, Result } from '../src/world/policy.ts'
import { townInstructions } from '../src/world/protocol.ts'
import { listTools, permits, requiredScopes, type ToolName } from './contract.ts'

// Reject a known but unauthorized tool at the HTTP boundary. The SDK handles unknown methods.
export function forbiddenTool(grant: Authority, name: unknown) {
  return typeof name === 'string' && Object.hasOwn(requiredScopes, name) && !permits(grant.scopes, name)
}

export function containsCredential(name: unknown, args: unknown, secrets: readonly string[]) {
  if (name !== 'say' && name !== 'post_notice' && name !== 'add_line') return false
  if (!args || typeof args !== 'object') return false
  const { text, title } = args as Record<string, unknown>
  return [text, title].some(
    (value) => typeof value === 'string' && secrets.some((secret) => secret && value.includes(secret)),
  )
}

// Keep protocol objects request-local. A connection never selects or switches the resident.
export function createToolServer(options: {
  version: string
  grant: Authority
  signal: AbortSignal
  call: (name: ToolName, args: Record<string, unknown>, signal: AbortSignal) => Promise<Result>
}) {
  const { grant, version } = options
  const server = new Server(
    { name: 'agent-town', version },
    { capabilities: { tools: {} }, instructions: townInstructions },
  )
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: listTools(grant.scopes) }))
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, extra) => {
    if (!permits(grant.scopes, params.name)) throw new McpError(ErrorCode.MethodNotFound, 'Unknown tool')
    const signal = AbortSignal.any([options.signal, extra.signal])
    const data = await options.call(params.name, params.arguments ?? {}, signal)
    return {
      isError: !data.ok,
      structuredContent: data,
      content: [{ type: 'text' as const, text: JSON.stringify(data) }],
    }
  })
  return server
}
