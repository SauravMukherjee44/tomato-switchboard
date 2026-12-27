const origin = location.origin
const endpoint = origin + '/mcp'
const sdk = origin + '/v1'
const docs = 'https://github.com/SauravMukherjee44/tomato-switchboard'
const snippets = {
  cURL: `curl -N "${sdk}/chat/completions" \\
  -H "Authorization: Bearer $TOMATO_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"auto","stream":true,"messages":[{"role":"user","content":"How long do refunds take?"}]}'`,
  Python: `# pip install openai
import os
from openai import OpenAI

client = OpenAI(
    base_url="${sdk}",
    api_key=os.environ["TOMATO_KEY"]
)
stream = client.chat.completions.create(
    model="auto", stream=True,
    messages=[{"role": "user", "content": "How long do refunds take?"}]
)
for event in stream:
    if event.choices:
        print(event.choices[0].delta.content or "", end="", flush=True)`,
  'Node.js': `// npm install openai · save as chat.mjs
import OpenAI from "openai"

const client = new OpenAI({
  baseURL: "${sdk}",
  apiKey: process.env.TOMATO_KEY
})
const stream = await client.chat.completions.create({
  model: "auto", stream: true,
  messages: [{ role: "user", content: "How long do refunds take?" }]
})
for await (const frame of stream) {
  process.stdout.write(frame.choices[0]?.delta.content ?? "")
}`,
  MCP: `// npm install @modelcontextprotocol/sdk · save as report.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"

const client = new Client({ name: "orders", version: "1.0" })
const transport = new StreamableHTTPClientTransport(
  new URL("${endpoint}"),
  { requestInit: { headers: {
    Authorization: "Bearer " + process.env.TOMATO_KEY
  } } }
)
await client.connect(transport)
try {
  console.log(await client.listTools())
  console.log(await client.callTool({
    name: "trace_summary", arguments: {}
  }))
} finally {
  await client.close()
}`,
}
const $ = (q) => document.querySelector(q)
let language = 'cURL',
  seq = 0
async function rpc(method, params, team, version) {
  const notification = method.startsWith('notifications/')
  const res = await fetch('/mcp', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'x-team': team,
      ...(version ? { 'mcp-protocol-version': version } : {}),
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      ...(!notification ? { id: ++seq } : {}),
      method,
      params,
    }),
    signal: AbortSignal.timeout(20000),
  })
  if (!res.ok)
    throw Error('MCP returned HTTP ' + res.status + '. Please retry.')
  if (notification) return
  const data = await res.json()
  if (data.error || data.result?.isError)
    throw Error('The tool could not complete. Refresh and retry.')
  return data.result
}
export function developerPage({ esc, btn, icon, team }) {
  return `<div class="dev">
 <article class="card devStart">
 <div class="between wrap"><div class="line"><span class="ico">${icon('key-round')}</span><div><h2>Connect your app</h2><p class="small">Current team · ${esc(team)}</p></div></div>
 <div class="line wrap">${btn('Teams & keys', 'teams', 'key-round')}${btn('New team & key', 'new', 'plus', 'primary')}</div></div>
 <p>Save your team key as <code>TOMATO_KEY</code> on your server. Use it for both endpoints. A new team gets its own budget and traces.</p>
 <div class="devEndpoints">${[
   ['OpenAI base URL', sdk],
   ['MCP · Streamable HTTP', endpoint],
 ]
   .map(
     ([name, val]) =>
       `<div><small>${name}</small><div class="between"><code>${esc(val)}</code><button class="ghost" data-copy-dev aria-label="Copy ${name}">${icon('copy')}</button></div></div>`,
   )
   .join('')}</div></article>
 <div class="devCols">
 <article class="card devExamples"><h2>Quickstart</h2>
 <div class="line devLang" role="group" aria-label="Code example">${Object.keys(
   snippets,
 )
   .map((x) => `<button data-lang="${x}">${x}</button>`)
   .join('')}</div>
 <div class="snippet"><div class="between"><span id="fileLabel"></span><button data-copy-dev>${icon('copy')} Copy</button></div><pre><code id="example"></code></pre></div>
 <p class="small" id="exampleHint"></p>
 <div class="line wrap">${btn('Try in Playground', 'play', 'square-terminal')}<a class="red" href="${docs}#contract" target="_blank" rel="noopener">API reference ↗</a></div></article>
 <article class="card devTools"><div class="between wrap"><h2>MCP explorer</h2><span class="tag good">Read only</span></div>
 <p>Check the tools in this workspace using your browser session. No model calls or key required.</p>
 <label>Tool<select id="toolChoice" disabled><option>Discovering tools…</option></select></label>
 <p id="toolDescription" class="small"></p>
 <div class="line wrap"><button id="callTool" class="primary" disabled>${icon('play')} Run tool</button><button id="discoverTools">${icon('refresh-cw')} Refresh</button></div>
 <small id="mcpStatus" role="status">Connecting…</small><pre id="toolResult" aria-live="polite" hidden></pre>
 <p class="small">External clients use a team key. Browser reports can compare teams inside this workspace.</p></article>
 </div>
 <article class="card devFooter"><h2>Integration notes</h2><details><summary>Routing and outage testing</summary><p>Choose <code>auto</code> to use team policy or request <code>groq</code> or <code>gemini</code>. Add <code>X-Tomato-Chaos: fail-provider=groq</code> to a request with Groq as primary. Check Traces to see the fallback.</p></details>
 <details><summary>HTTP errors and limits</summary><p>401 means your team key is missing or revoked. For 403, check blocked topics. For 429, read the error message before retrying. A token or spend cap needs a settings change. For 503, inspect provider attempts in Traces.</p></details>
 <details><summary>Connect an MCP client</summary><p>Choose Streamable HTTP, copy the MCP URL above and set the Authorization header to Bearer followed by your team key. Keep the key in the client’s secret store. Select MCP in Quickstart for a complete Node example.</p></details></article></div>`
}
export function bindDevelopers(team) {
  const status = $('#mcpStatus'),
    select = $('#toolChoice'),
    run = $('#callTool'),
    retry = $('#discoverTools'),
    output = $('#toolResult')
  const activate = (k) => {
    language = k
    document
      .querySelectorAll('[data-lang]')
      .forEach((b) =>
        b.setAttribute('aria-pressed', String(k === b.dataset.lang)),
      )
    $('#fileLabel').textContent = {
      cURL: 'Terminal',
      Python: 'chat.py',
      'Node.js': 'chat.mjs',
      MCP: 'report.mjs',
    }[k]
    $('#example').textContent = snippets[k]
    $('#exampleHint').textContent =
      k === 'MCP'
        ? 'Use Node 22. This script discovers tools and reads the last 24 hours of traffic.'
        : 'Run on your server. Streaming ends with [DONE]. Check Traces for the provider and estimated spend.'
  }
  activate(language)
  document
    .querySelectorAll('[data-lang]')
    .forEach((b) => (b.onclick = () => activate(b.dataset.lang)))
  document.querySelectorAll('[data-copy-dev]').forEach(
    (b) =>
      (b.onclick = async () => {
        const node =
          b.closest('.snippet')?.querySelector('code') ||
          b.parentElement.querySelector('code')
        try {
          await navigator.clipboard.writeText(node.textContent)
          b.classList.add('copied')
          b.title = 'Copied'
          const msg =
            b.closest('.snippet')?.querySelector('#fileLabel') ||
            b.parentElement.previousElementSibling
          const prev = msg.textContent
          msg.textContent = 'Copied'
          b.disabled = true
          setTimeout(() => {
            if (msg.textContent === 'Copied') msg.textContent = prev
            b.disabled = false
            b.classList.remove('copied')
          }, 1300)
        } catch {
          getSelection().selectAllChildren(node)
          b.title = 'Copy the selected text'
        }
      }),
  )
  let tools = [],
    version
  const describe = () => {
    output.hidden = true
    $('#toolDescription').textContent =
      tools.find((t) => t.name === select.value)?.description || ''
    status.textContent = tools.length + ' tools available'
  }
  select.onchange = describe
  async function discover() {
    retry.disabled = run.disabled = select.disabled = true
    status.textContent = 'Connecting…'
    output.hidden = true
    try {
      const init = await rpc(
        'initialize',
        {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'switchboard-ui', version: '1.0' },
        },
        team,
      )
      version = init.protocolVersion
      await rpc('notifications/initialized', {}, team, version)
      tools = (await rpc('tools/list', {}, team, version)).tools
      if (!select.isConnected) return
      select.replaceChildren(...tools.map((t) => new Option(t.name, t.name)))
      select.value = 'trace_summary'
      describe()
      run.disabled = select.disabled = false
    } catch (e) {
      status.textContent = e.message
      select.replaceChildren(new Option('Connection failed'))
    } finally {
      retry.disabled = false
    }
  }
  retry.onclick = discover
  run.onclick = async () => {
    run.disabled = retry.disabled = select.disabled = true
    status.textContent = 'Running ' + select.value + '…'
    output.hidden = true
    try {
      const result = await rpc(
        'tools/call',
        { name: select.value, arguments: {} },
        team,
        version,
      )
      output.textContent = JSON.stringify(
        JSON.parse(result.content[0].text),
        null,
        2,
      )
      output.hidden = false
      status.textContent = select.value + ' · completed'
    } catch (e) {
      status.textContent = e.message
    } finally {
      run.disabled = retry.disabled = select.disabled = false
    }
  }
  discover()
}
