import 'dotenv/config'
import { id } from './db.js'
export const live = process.env.MODE === 'live'
export const providers = {
  groq: {
    model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
    reserveModel:
      process.env.GROQ_RESERVE_ENABLED === 'false'
        ? null
        : 'openai/gpt-oss-20b',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    key: process.env.GROQ_API_KEY,
    input: +(process.env.GROQ_INPUT || 0.33),
    output: +(process.env.GROQ_OUTPUT || 0.71),
  },
  gemini: {
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    key: process.env.GEMINI_API_KEY,
    input: +(process.env.GEMINI_INPUT || 0.3),
    output: +(process.env.GEMINI_OUTPUT || 2.5),
  },
}
export const names = Object.keys(providers)
export function price(p, input, output, model = providers[p].model) {
  const rates =
    p === 'groq' &&
    model === providers.groq.reserveModel &&
    model !== providers.groq.model
      ? {
          input: Number(process.env.GROQ_RESERVE_INPUT || 0.17),
          output: Number(process.env.GROQ_RESERVE_OUTPUT || 0.36),
        }
      : providers[p]
  return (
    ((rates.input * input + rates.output * output) *
      Number(process.env.USD_INR || 85)) /
    1e6
  )
}
export function error(status, message) {
  return Object.assign(new Error(message), { status })
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
export function completion(model, message, usage) {
  return {
    id: 'chatcmpl-' + id(),
    created: Math.floor(Date.now() / 1000),
    object: 'chat.completion',
    model,
    choices: [
      {
        index: 0,
        message,
        finish_reason: message.tool_calls ? 'tool_calls' : 'stop',
      },
    ],
    usage,
  }
}
export const chunk = (r, delta, finish_reason = null) => ({
  id: r.id,
  created: r.created,
  model: r.model,
  object: 'chat.completion.chunk',
  choices: [{ index: 0, delta, finish_reason }],
})
async function simulation(model, b, emit) {
  const last = b.messages.at(-1),
    tool =
      b.tool_choice?.function?.name ||
      (b.tool_choice !== 'none' &&
        last.role !== 'tool' &&
        b.tools?.[0]?.function.name)
  const text = String(last.content),
    args = { order_id: text.match(/T-\d+/)?.[0] || 'T-1042' }
  const message = {
    role: 'assistant',
    content: b.response_format
      ? JSON.stringify({ decision: 'review', reason_code: 'unverified' })
      : last.role === 'tool'
        ? 'The order check is complete.'
        : /refund/i.test(text)
          ? 'For this demo, eligible refunds return to the original payment method within 5–7 business days.'
          : 'This is a simulated reply. Ask about a refund or try the incident lab.',
  }
  if (tool) {
    message.content = null
    message.tool_calls = [
      {
        id: 'call_' + id(),
        type: 'function',
        function: { name: tool, arguments: JSON.stringify(args) },
      },
    ]
  }
  const a = Math.ceil(JSON.stringify(b.messages).length / 4),
    z = Math.ceil(JSON.stringify(message).length / 4)
  const r = completion('sim-' + model, message, {
    prompt_tokens: a,
    completion_tokens: z,
    total_tokens: a + z,
  })
  if (process.env.FAST_SIM !== 'true') await wait(120 + Math.random() * 110)
  if (emit) {
    emit(chunk(r, { role: 'assistant' }))
    if (tool)
      emit(chunk(r, { tool_calls: [{ index: 0, ...message.tool_calls[0] }] }))
    else
      for (const word of message.content.match(/\S+\s*/g)) {
        emit(chunk(r, { content: word }))
        await wait(4)
      }
    emit(chunk(r, {}, r.choices[0].finish_reason))
  }
  return r
}
export async function send(p, b, emit, model = providers[p].model) {
  const { url, key } = providers[p]
  if (!live) return simulation(model, b, emit)
  if (!key) throw error(503, 'provider_unconfigured')
  const payload = { ...b, model, stream: !!emit }
  if (p === 'groq' && model.startsWith('openai/gpt-oss-')) {
    payload.reasoning_effort = 'low'
    if (payload.max_tokens) {
      payload.max_completion_tokens = payload.max_tokens
      delete payload.max_tokens
    }
  }
  if (emit) payload.stream_options = { include_usage: true }
  else delete payload.stream_options
  const res = await fetch(url, {
    method: 'POST',
    body: JSON.stringify(payload),
    headers: {
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(25000),
  })
  if (!res.ok) {
    await res.body?.cancel()
    throw error(res.status, 'provider_' + res.status)
  }
  if (!emit) {
    const answer = await res.json()
    for (const item of answer.choices || [])
      if (item.message?.tool_calls?.length && item.finish_reason === 'stop')
        item.finish_reason = 'tool_calls'
    return answer
  }
  const toolChoices = new Set()
  let buf = '',
    usage,
    done = false,
    completionId,
    created
  for await (const part of res.body.pipeThrough(new TextDecoderStream())) {
    buf += part
    const lines = buf.split('\n')
    buf = lines.pop()
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') {
        done = true
        break
      }
      const event = JSON.parse(data)
      if (event.error) throw error(502, 'upstream_stream_error')
      completionId ??= event.id
      created ??= event.created
      if (event.usage) usage = event.usage
      for (const choice of event.choices || []) {
        if (choice.delta?.tool_calls?.length) toolChoices.add(choice.index)
        if (choice.finish_reason === 'stop' && toolChoices.has(choice.index))
          choice.finish_reason = 'tool_calls'
      }
      if (event.choices?.length) emit(event)
    }
    if (done) break
  }
  if (!done) throw error(502, 'incomplete_stream')
  return { usage, model, id: completionId, created }
}
