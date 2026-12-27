// Keep this explicit. These are real, potentially billable requests to the named providers.
process.env.MODE = 'live'
process.env.DB_PATH = ':memory:'
const { send, providers, names } = await import('../lib/providers.js')
const requested = process.argv.slice(2)
const targets = requested.length ? requested : names
for (const name of targets) {
  if (!names.includes(name)) throw Error('Expected gemini or groq')
  if (!providers[name].key) {
    console.log(name, 'missing key')
    process.exitCode = 1
    continue
  }
  const fn = {
    name: 'lookup_order',
    description: 'Read an order from the simulated store',
    parameters: {
      type: 'object',
      properties: { order_id: { type: 'string' } },
      required: ['order_id'],
    },
  }
  let stage = 'chat'
  try {
    const chat = await send(name, {
      messages: [{ role: 'user', content: 'Reply with just the word READY.' }],
      max_tokens: 256,
    })
    if (!chat.choices?.[0]?.message?.content || !chat.usage?.total_tokens)
      throw Error('Incomplete chat')
    stage = 'streamed function call'
    let args = '', called = '', callId = ''
    const stream = await send(name, {
      messages: [{ role: 'user', content: 'Call lookup_order for order T-1042 now.' }],
      max_tokens: 512,
      tools: [{ type: 'function', function: fn }],
      tool_choice: { type: 'function', function: { name: fn.name } },
    }, event => {
      for (const t of event.choices[0]?.delta?.tool_calls || []) {
        callId ||= t.id
        called += t.function?.name || ''
        args += t.function?.arguments || ''
      }
    })
    if (!callId || called !== fn.name || JSON.parse(args).order_id !== 'T-1042' || !stream.usage?.total_tokens)
      throw Error('Incomplete streamed tool response')
    console.log(name, providers[name].model, 'chat, streaming, function call and usage verified')
  } catch (e) {
    console.error(name, stage, 'failed', e.status || 'network or unexpected response')
    process.exitCode = 1
  }
}
