import { listTools, scopes } from '../mcp/contract.ts'

// Offline contract preview, independent of the transport's JSON-RPC envelope.
console.log(JSON.stringify({ tools: listTools(scopes) }, null, 2))
