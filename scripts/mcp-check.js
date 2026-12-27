import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
const url = new URL(process.argv[2] || 'http://127.0.0.1:4317/mcp')
if (
  url.protocol !== 'https:' &&
  !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
)
  throw Error('Use HTTPS for remote MCP servers')
const token = process.env.TOMATO_KEY
const headers = token ? { Authorization: 'Bearer ' + token } : {}
const client = new Client({ name: 'tomato-check', version: '1.0' })
try {
  await client.connect(
    new StreamableHTTPClientTransport(url, { requestInit: { headers } }),
  )
  const { tools } = await client.listTools()
  console.log(
    token ? 'Team key' : 'Isolated guest requests',
    tools.map((t) => t.name),
  )
  for (const name of ['top_spending_team', 'trace_summary', 'refund_status']) {
    if (!tools.find((t) => t.name === name)) throw Error('Missing ' + name)
    const r = await client.callTool({ name, arguments: {} })
    if (r.isError || r.content[0]?.type !== 'text')
      throw Error('Tool failed ' + name)
    console.log(name, JSON.parse(r.content[0].text))
  }
} finally {
  await client.close()
}
