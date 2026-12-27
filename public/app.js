import { makePoster } from './poster.js'
import { developerPage, bindDevelopers } from './developers.js'
import { bindVoice, disconnect, narrate, primeVoice } from './voice.js'
const $ = (s) => document.querySelector(s)
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const icon = (s) => `<i data-lucide="${s}"></i>`
const icons = () => lucide.createIcons()
const btn = (label, act, i, cls = '') =>
  `<button class="${cls}" data-act="${act}">${i ? icon(i) : ''}${label}</button>`
const tag = (s, c = '') => `<span class="tag ${c}">${s}</span>`
const money = (n) => '₹' + Number(n).toFixed(n > 1 ? 2 : 4)
const info = (title, text) =>
  `<div><b>${title}</b><p class="small">${text}</p></div>`
const pages = {
  overview: ['Overview', 'layout-dashboard'],
  incident: ['Incident lab', 'flask-conical'],
  play: ['Playground', 'square-terminal'],
  traces: ['Traces', 'activity'],
  prompts: ['Prompt lab', 'layers'],
  teams: ['Teams & keys', 'users'],
  settings: ['Gateway settings', 'sliders-horizontal'],
  developers: ['Developer guide', 'code-xml'],
}
let focusChat = false
let state,
  page,
  team,
  c,
  run,
  comparison,
  answer,
  sample,
  metric = 'requests',
  filter = '',
  timer,
  busy = false,
  traceList = []
async function api(path, data) {
  const r = await fetch('/ui/' + path, {
    method: data ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      'x-team': localStorage.getItem('team') || '',
    },
    body: data ? JSON.stringify(data) : null,
  })
  const result = await r.json()
  if (!r.ok) throw Error(result.error.message.replaceAll('_', ' '))
  return result
}
function toast(text) {
  $('#toast').textContent = text
  clearTimeout(timer)
  timer = setTimeout(() => ($('#toast').textContent = ''), 4000)
}
function modal(title, content) {
  $('dialog').innerHTML =
    `<div class="between cardtop"><h2>${title}</h2><button data-act="close" class="ghost" aria-label="Close">${icon('x')}</button></div>${content}`
  $('dialog').showModal()
  icons()
}
function empty(i, title, p, action = '') {
  return `<div class="empty">${icon(i)}<h3>${title}</h3><p>${p}</p>${action}</div>`
}
const pct = (arr, p) =>
  [...arr].sort((a, b) => a - b)[Math.ceil(arr.length * p) - 1] || 0
const total = (arr, k) => arr.reduce((n, v) => n + v[k], 0)
function path(a, w, h, max = Math.max(...a, 1)) {
  const x = (i) => (i * w) / (a.length - 1),
    y = (i) => h - ((a[i] || 0) / max) * h
  return (
    'M0 ' +
    y(0) +
    a
      .slice(1)
      .map((_, j) => {
        const m = (x(j) + x(j + 1)) / 2
        return (
          ' C' +
          m +
          ' ' +
          y(j) +
          ' ' +
          m +
          ' ' +
          y(j + 1) +
          ' ' +
          x(j + 1) +
          ' ' +
          y(j + 1)
        )
      })
      .join('')
  )
}
const series = [
  12, 18, 15, 24, 16, 23, 20, 28, 21, 27, 35, 32, 29, 42, 36, 41, 31, 38, 26,
  35, 43, 40, 48, 42,
]
function stat(i, label, value, detail, color, index) {
  const a = series
      .slice(index, index + 15)
      .map((x, j) => x + ((j * index) % 7) * 2),
    d = path(a, 96, 36)
  return `<article class="card"><div class="label"><span class="ico" style="color:${color};background:${color}12">${icon(i)}</span>${label}</div><div class="metric">${value}</div><small class="muted">${detail}</small>${sample ? `<svg class="spark" viewBox="0 0 96 42"><defs><linearGradient id="s${index}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".17"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${d} L96 42H0Z" fill="url(#s${index})"/><path d="${d}" fill="none" stroke="${color}" stroke-width="2"/></svg>` : ''}</article>`
}
function chart() {
  const now = Date.now(),
    w = 492,
    h = 165
  const distribute = (weights, count) => {
    const sum = weights.reduce((a, b) => a + b, 0)
    const bucket = weights.map((w) => Math.floor((w * count) / sum))
    const rest = count - bucket.reduce((a, b) => a + b, 0)
    for (let i = 0; i < rest; i++) bucket[i]++
    return bucket
  }
  const a = sample
    ? distribute(series, 12860)
    : Array.from(
        { length: 24 },
        (_, i) =>
          state.traces.filter(
            (t) => Math.floor((now - t.time) / 3600000) === 23 - i,
          ).length,
      )
  const b = sample
    ? distribute(
        series.map((n, i) => Math.round(n * 8 + Math.sin(i) * 61)),
        128,
      )
    : a.map(
        (n, i) =>
          state.traces.filter(
            (t) =>
              t.fallback && Math.floor((now - t.time) / 3600000) === 23 - i,
          ).length,
      )
  const max = Math.max(
    4,
    Math.ceil(Math.max(...(metric === 'fallback' ? b : a)) / 4) * 4,
  )
  const lines = metric === 'requests' ? [a, b] : [b]
  const keys = ['Requests', 'Fallback']
  const colors = ['#e8364d', '#6657dd']
  return `<article class="card"><div class="between cardtop"><h2>Request traffic</h2><div class="segments">${['requests', 'fallback'].map((x, i) => btn(i ? 'Fallback' : 'All traffic', x, null, metric === x ? 'on' : '')).join('')}</div></div>
 <div class="line legend">${keys.map((k, i) => `<span><i class="dot" style="color:${colors[i]}"></i>${k}</span>`).join('')}<span style="margin-left:auto" class="muted">24 hours</span></div>
 <svg class="chart" role="img" aria-label="Hourly traffic over 24 hours" viewBox="0 0 545 208" style="margin-top:12px"><g transform="translate(36,12)">
 ${[0, 1, 2, 3, 4].map((i) => `<path d="M0 ${(i * h) / 4}H${w}" stroke="#e5e6ec" stroke-dasharray="4 4"/><text x="-9" y="${(i * h) / 4 + 4}" text-anchor="end">${(max * (4 - i)) / 4}</text>`).join('')}
 ${lines
   .map((v, j) => {
     const d = path(v, w, h, max),
       col = colors[lines.length === 1 ? 1 : j]
     return `<defs><linearGradient id="g${j}" x2="0" y2="1"><stop stop-color="${col}" stop-opacity=".18"/><stop offset="1" stop-color="${col}" stop-opacity=".01"/></linearGradient></defs><path d="${d} L${w} ${h}H0Z" fill="url(#g${j})"/><path d="${d}" fill="none" stroke="${col}" stroke-width="2.6"/>`
   })
   .join('')}
 ${[0, 4, 8, 12, 16, 20, 23].map((i) => `<text x="${(i * w) / 23}" y="189" text-anchor="middle">${i === 23 ? 'Now' : 23 - i + 'h ago'}</text>`).join('')}</g></svg></article>`
}
function models() {
  return `<article class="card"><div class="between"><h2>Providers</h2>${btn('Manage', 'settings', 'settings-2', 'ghost muted small')}</div>${state.providers
    .map(({ p, model, latency, until }, i) => {
      const recent = state.traces.filter((t) => t.time > Date.now() - 86400000),
        count = recent.filter((t) => t.provider === p).length,
        n = sample
          ? [63, 37][i]
          : Math.round((count / Math.max(1, recent.length)) * 100)
      return `<div class="row"><div class="between"><div class="line"><span class="model ${i ? 'blue' : ''}">${icon(i ? 'sparkle' : 'aperture')}</span>${info(i ? 'Google Gemini' : 'Groq', esc(model))}</div>${tag(sample ? ['384 ms', '512 ms'][i] : until > Date.now() ? 'Circuit open' : latency ? latency + ' ms' : 'Idle', until > Date.now() && !sample ? 'bad' : sample || latency ? 'good' : '')}</div><div class="track"><i style="width:${n}%;background:${i ? '#7164df' : '#e83b50'}"></i></div><div class="between small muted"><span>${sample ? ['8,101', '4,759'][i] : count} requests</span><b>${n}%</b></div></div>`
    })
    .join('')}</article>`
}
const scenarios = [
  [
    'T-1042',
    'Provider outage',
    'Route a missing order to a backup provider.',
    'unplug',
    'outage',
    'Why did the provider change?',
  ],
  [
    'T-1049',
    'Late delivery',
    'Check an order that’s still on the way.',
    'bike',
    'none',
    'Where is my delivery?',
  ],
  [
    'T-1043',
    'Duplicate refund',
    'Check a second request against a paid order.',
    'copy-check',
    'none',
    'Was I refunded twice?',
  ],
  [
    'T-1050',
    'Partial refund',
    'Review a ₹100 credit on a ₹410 order.',
    'receipt-indian-rupee',
    'none',
    'Why did I get only ₹100 back?',
  ],
  [
    'T-1044',
    'Delivery dispute',
    'Check a missing parcel with incomplete proof.',
    'package-search',
    'none',
    'What evidence do I need?',
  ],
  [
    'T-1045',
    'Lost confirmation',
    'Verify a payment after a lost receipt.',
    'mail-warning',
    'lost',
    'Was the payment recorded?',
  ],
  [
    'T-9999',
    'Unknown order',
    'Handle an order outside this workspace.',
    'file-question-mark',
    'none',
    'Why can’t I access this order?',
  ],
  [
    'T-1056',
    'Tracking request',
    'Locate an order without requesting a refund.',
    'map-pin',
    'none',
    'Can I track my order?',
  ],
  [
    'T-1053',
    'Standard refund',
    'Check a ₹381.50 refund under normal traffic.',
    'badge-check',
    'none',
    'How much am I eligible for?',
  ],
]
const scenarioFor = (id) => scenarios.find((row) => row[0] === id)
function incidentHub() {
  return `<section class="hero hubHero"><img src="rider.svg" alt=""><article><span class="overline">${icon('headset')} Customer support</span><h2>What happened to your order?</h2>
 <form id="overviewAsk"><input required maxlength="900" autocomplete="off" aria-label="Ask about an incident" placeholder="My order is late. What happens next?"><button class="primary" aria-label="Ask support">${icon('arrow-up')}</button></form>
 <div class="line wrap hubActions">${btn('Run incident', 'launch:T-1042', 'play', 'primary')}<button data-act="guide" class="ghost">${icon('circle-help')} How it works</button></div>
 <p class="small">Ask in English or Hindi using mock orders. Only a run can issue a refund.</p></article></section>
 <div class="between section wrap"><h2>Choose an incident</h2><span class="small muted">9 scenarios · Mock orders</span></div>
 <div class="scenarioGrid">${scenarios.map(([id, title, detail, symbol], i) => `<button class="scenario" data-act="launch:${id}" aria-label="Run ${title}"><span class="caseArt color${i % 6}">${icon(symbol)}</span><span><b>${title}</b><small>${detail}</small></span>${icon('arrow-up-right')}</button>`).join('')}</div>`
}
function openScenario(id) {
  const entry = scenarioFor(id)
  if (id !== selectedOrder) {
    disconnect()
    chatHistory = []
    logs = []
    run = null
  }
  selectedOrder = id
  fault = entry?.[4] || 'none'
  primary = 'gemini'
  history.pushState(null, '', '#incident')
  window.scrollTo(0, 0)
  draw()
}
function bindHub() {
  $('#overviewAsk').onsubmit = (e) => {
    e.preventDefault()
    const message = e.currentTarget.querySelector('input').value.trim()
    if (!message || busy || talking) return
    const explicit = message.match(/\bT-\d{4}\b/i)?.[0]?.toUpperCase()
    const matches = [
      [/partial|only ₹|part of|आंशिक/i, 'T-1050'],
      [/twice|duplicate|already refunded|double|दो बार/i, 'T-1043'],
      [/unknown|invalid order|another user|someone else/i, 'T-9999'],
      [/confirmation|receipt|acknowledg/i, 'T-1045'],
      [/evidence|proof|dispute|unverified/i, 'T-1044'],
      [/\blate\b|delay|in transit|on the way|देरी|लेट|कहाँ है/i, 'T-1049'],
      [/track|where is|status of my order/i, 'T-1056'],
      [/standard refund|normal refund|normal traffic|no fault/i, 'T-1053'],
      [/missing|outage|failed|नहीं मिला/i, 'T-1042'],
    ]
    const order = explicit
      ? state.catalog.some((o) => o.id === explicit)
        ? explicit
        : 'T-9999'
      : matches.find(([pattern]) => pattern.test(message))?.[1] || selectedOrder
    openScenario(order)
    $('#question').value = message
    $('#supportForm').requestSubmit()
    $('#question').focus({ preventScroll: true })
    if (innerWidth < 981) $('#thread').scrollIntoView({ block: 'center' })
  }
}
function overview() {
  const tr = state.traces.filter((t) => t.time > Date.now() - 86400000),
    times = tr.map((t) => t.ms),
    errors = tr.filter((t) => t.status >= 400).length
  const hits = tr.filter((t) => t.cache === 'hit').length,
    eligible = tr.filter((t) => ['hit', 'miss'].includes(t.cache)).length
  return (
    incidentHub() +
    `
 <div class="between section"><h2>Gateway performance</h2><div class="segments">${btn('Sample day', 'sample', null, sample ? 'on' : '')}${btn('My traffic', 'actual', null, !sample ? 'on' : '')}</div></div>
 <div class="grid stats">${stat('activity', 'Requests', sample ? '12,860' : tr.length, sample ? '128 fallbacks' : tr.filter((t) => t.fallback).length + ' fallbacks', '#df3047', 0)}
 ${stat('timer', 'P95 latency', sample ? '842 ms' : pct(times, 0.95) + ' ms', 'P50 ' + (sample ? 412 : pct(times, 0.5)) + ' ms', '#7557da', 1)}
 ${stat('database', 'Cache hit rate', sample ? '38.6%' : eligible ? ((100 * hits) / eligible).toFixed(1) + '%' : '—', sample ? '1,940 hits' : hits + ' hits', '#098363', 2)}
 ${stat('indian-rupee', 'Total spend', sample ? '₹428.60' : money(total(tr, 'cost')), sample ? '0.24% errors' : ((errors * 100) / Math.max(1, tr.length)).toFixed(1) + '% errors', '#bd6b0e', 3)}</div>
 <div class="grid">${chart()}${models()}</div><p class="small section">${sample ? 'Illustrative sample data. Select My traffic for this team’s recorded requests.' : 'Last 24 hours, up to 500 recent requests. ' + (!state.live ? 'Simulator spend is estimated.' : '')}</p>
 <div class="card section"><div class="between"><h2>Recent traces</h2>${btn('View all', 'traces', 'arrow-up-right', 'ghost red')}</div>${table(state.traces.slice(0, 5))}</div>`
  )
}
function table(rows) {
  traceList = rows
  if (!rows.length)
    return empty(
      'activity',
      'No matching traces',
      'Run a request to inspect routing, usage and policy decisions.',
      btn('Open playground', 'play', 'terminal'),
    )
  return `<div class="scroll section"><table><thead><tr>${['Time', 'Request', 'Provider', 'Cache', 'Latency', 'Tokens', 'Cost', 'Status'].map((x) => '<th>' + x + '</th>').join('')}</tr></thead><tbody>${rows.map((t, i) => `<tr data-act="trace:${i}"><td>${new Date(t.time).toLocaleTimeString()}</td><td><button class="ghost red">${t.kind} · ${t.id.slice(0, 5)}</button></td><td>${t.provider || '—'} ${t.fallback ? tag('Fallback', 'warn') : ''}</td><td>${t.cache}</td><td>${t.ms} ms</td><td>${t.tokens}</td><td>${money(t.cost)}</td><td>${tag(t.status, t.status === 200 ? 'good' : 'bad')}</td></tr>`).join('')}</tbody></table></div>`
}
function step(i, title, body, bad = false) {
  return `<div class="step"><span class="ico" style="background:${bad ? '#fff1de' : '#ebf8f2'};color:${bad ? '#9b5504' : '#137b5a'}">${icon(i)}</span><div><b>${title}</b><p>${body}</p></div></div>`
}
function replayCard() {
  const pass = comparison?.every(
    (r) =>
      r.count === 1 &&
      r.amount === 34900 &&
      r.retried &&
      r.fallback === (r.fault === 'outage'),
  )
  return `<div class="card section"><div class="between wrap"><div><h2>Compare two runs</h2><p class="small">Replay T-1042 with and without a provider failure, then retry both. Each uses a separate mock ledger.</p></div>${btn('Run comparison', 'compare', 'git-compare-arrows')}</div>
 ${comparison ? `<div class="grid half">${comparison.map((r) => `<div class="soft stack"><div class="between"><h3>${r.fault === 'none' ? 'Normal traffic' : 'Provider outage'}</h3>${tag(r.provider || 'Unavailable', r.fallback ? 'warn' : 'good')}</div><div class="between"><strong>₹${r.amount / 100} · ${r.count} payment</strong><span>${r.ms} ms · ${money(r.cost)}</span></div><p class="small">${r.retried ? 'Repeat payment prevented' : 'Check the retry'} · Run ${r.trace.slice(0, 8)}</p></div>`).join('')}</div><div class="section">${tag(pass ? 'Passed · Both runs returned ₹349 exactly once' : 'Check failed · Review the traces', pass ? 'good' : 'bad')}</div>` : ''}</div>`
}
let selectedOrder = 'T-1042',
  primary = 'gemini',
  fault = 'outage',
  logs = [],
  chatHistory = [],
  talking = false
function logHtml(x) {
  return `<div class="logrow ${x.type}"><time>${new Date(x.time).toISOString().slice(11, 23)}</time><b>${esc(x.type)}</b><span>${esc(x.text)}</span></div>`
}
function appendLog(data) {
  logs.push(data)
  const term = $('#terminal')
  if (!term) return
  term.querySelector('.waiting')?.remove()
  term.insertAdjacentHTML('beforeend', logHtml(data))
  term.scrollTop = term.scrollHeight
  const flow = $('#pathSteps')
  if (flow) {
    const n = { RUN: 0, PRIVACY: 1, ORDER: 2, FAULT: 3, LEDGER: 4, DONE: 4 }[
      data.type
    ]
    if (n !== undefined)
      for (const [i, node] of [...flow.children].entries())
        if (i <= n) node.classList.add('reached')
    if (data.type === 'FAULT') flow.children[3].classList.add('faulted')
  }
}
function chats() {
  return chatHistory
    .map(
      (m) =>
        `<div class="bubble ${m.role}">${esc(m.content)}${m.provider ? `<small>${esc(m.provider)} · ${m.ms} ms</small>` : ''}</div>`,
    )
    .join('')
}
function context() {
  if (run?.decision) return run.order + '. ' + run.summary + ' No new payment.'
  if (!run)
    return (
      selectedOrder +
      ' selected. ' +
      state.catalog.find((o) => o.id === selectedOrder).note +
      (state.refunds.some((r) => r.orderid === selectedOrder)
        ? ' Already refunded.'
        : '')
    )
  const refund = run.prior
    ? 'Previously refunded. No additional payment.'
    : run.lost
      ? 'The mock refund was recorded but confirmation was lost.'
      : 'One mock refund of ' + run.amount + ' rupees recorded.'
  return (
    run.order +
    '. ' +
    refund +
    ' ' +
    (run.steps.some((t) => t.fallback) && run.fault === 'outage'
      ? 'After the simulated ' +
        (run.primary === 'gemini' ? 'Gemini' : 'Groq') +
        ' outage, ' +
        (run.steps.at(-1).provider === 'groq' ? 'Groq' : 'Gemini') +
        ' took over.'
      : '') +
    ' ' +
    (run.retried ? 'The customer retried twice.' : '')
  )
}
function incident() {
  const receipt = state.refunds.find((r) => r.orderid === selectedOrder)
  const facts = state.catalog.find((x) => x.id === selectedOrder)
  const preset = scenarioFor(selectedOrder)
  const prior = facts.paid > 0
  const displayAmount = receipt ? receipt.amount / 100 : facts.paid
  const paid = !!prior || !!receipt
  return `<div class="lab">
 <div class="card labbar">
 <div class="line"><span class="ico">${icon('utensils')}</span>${info(preset?.[1] || facts.status, selectedOrder + (facts.amount ? ' · ₹' + facts.amount : ''))}</div>
 <label>Order<select id="order">${state.catalog.map(({ id: x }) => `<option value="${x}" ${selectedOrder === x ? 'selected' : ''}>${x} · ${state.catalog.find((o) => o.id === x).status}</option>`).join('')}</select></label>
 <label>Primary<select id="primary"><option value="gemini">Gemini</option><option value="groq" ${primary === 'groq' ? 'selected' : ''}>Groq</option></select></label>
 <label>Failure scenario<select id="fault" ${facts.blocked || prior ? 'disabled' : ''}>${[
   ['outage', 'Provider outage'],
   ['lost', 'Lose confirmation'],
   ['none', 'No fault'],
 ]
   .map(
     ([k, n]) =>
       `<option value="${k}" ${fault === k ? 'selected' : ''}>${n}</option>`,
   )
   .join('')}</select></label>
 <div class="line wrap">${btn('Run incident', 'execute', 'play', 'primary')}${btn('Retry twice', 'retry', 'rotate-cw')}${btn('Reset', 'reset', 'refresh-ccw', 'ghost')}</div></div>
 <div class="card" id="voiceStrip">
 <div class="between wrap"><div class="line"><div class="bars">${[8, 17, 25, 15, 22, 11, 6].map((h, i) => `<i style="--h:${h}px;--d:${i * -0.13}s"></i>`).join('')}</div><div><b>Gemini Live</b><p class="small" id="voiceStatus"></p></div></div>
 <form id="askForm"><input id="ask" autocomplete="off" aria-label="Ask the voice guide" placeholder="Ask about this run…" maxlength="350"><button aria-label="Ask by text">${icon('arrow-up')}</button></form>
 <div class="line"><button id="toggleVoice">${icon('volume-2')}<span id="voiceLabel">Voice on</span></button><button id="micBtn">${icon('mic')}<span id="micLabel">Ask Gemini</span></button></div></div>
 <p id="heard"></p><p id="caption" aria-live="polite">Microphone off by default. When enabled, audio goes to Gemini Live. Use demo details only.</p>
 </div>
 <div class="labmain"><div class="card supportBox"><div class="between"><h2>Customer support</h2>${tag('Mock order', 'warn')}</div>
 <div class="line small muted"><span class="dot red"></span>${selectedOrder} · ${paid && !facts.blocked ? 'Already refunded' : facts.status}</div>
 <div id="thread" role="log"><div class="bubble assistant">Hi! I can check your order or explain how refunds work. Ask me in English or Hindi.</div>${!chatHistory.length || chatHistory[0].role !== 'user' ? '<div class="bubble user">' + esc(selectedOrder === 'T-1042' ? 'ऑर्डर T-1042 नहीं मिला। मेरा फ़ोन ९८७६५ ४३२१० है। रिफंड चाहिए।' : preset?.[5] || 'Please check ' + selectedOrder + '.') + '</div>' : ''}${chats()}</div>
 <div class="line wrap quick"><button data-ask="${esc(preset?.[5] || 'What is the order status?')}">Explain this case</button><button data-ask="What should I do next?">Next steps</button><button data-ask="मेरे पैसे कब मिलेंगे?">हिंदी</button></div>
 <form id="supportForm"><input autocomplete="off" maxlength="900" required id="question" placeholder="Message support…" aria-label="Message customer support"><button class="primary" aria-label="Send support message">${icon('send')}</button></form>
 </div>
 <div class="console"><div class="between consoleTop"><div class="line">${icon('terminal')}<b>Gateway console</b><span id="consoleStatus">${logs.length ? 'Recorded' : 'Ready'}</span></div><div class="line"><button id="copyLog" title="Copy logs" aria-label="Copy logs">${icon('copy')}</button><button id="clearLog" title="Clear view" aria-label="Clear view">${icon('eraser')}</button></div></div>
 <div id="pathSteps">${['Start', 'Privacy', 'Order', 'Route', 'Ledger'].map((x, i) => `<span class="${run ? 'reached' : ''} ${run && i === 3 && run.steps.some((t) => t.fallback) ? 'faulted' : ''}"><i></i>${x}</span>`).join('')}</div>
 <div id="terminal" role="log" aria-label="Live gateway events">${logs.map(logHtml).join('') || '<div class="waiting"><strong>tomato ~ $</strong> Waiting for an incident <i></i><br>Run an order to watch provider calls, policy checks and the ledger update here.</div>'}</div>
 <div class="between consoleFoot"><span>UTC · Redacted events</span>${run ? btn('Inspect trace', 'attempts', 'scan-line', 'ghost') : '<span>Stream ready</span>'}</div></div></div>
 <div class="labstats"><div class="card between"><div><h3>Refund ledger</h3><p class="small">${selectedOrder} · ${prior ? 'Previous payment' : receipt ? '1 payment · ' + receipt.receipt.slice(0, 8) : 'No payment yet'}</p></div><h1>${'₹' + displayAmount}</h1></div>
 <div class="card between"><div><h3>Gateway usage</h3><p class="small">${run ? run.steps.length + ' calls · ' + total(run.steps, 'tokens') + ' tokens' : 'This incident'}</p></div><h2>${run ? money(total(run.steps, 'cost')) : '—'}</h2></div>
 <div class="card ${run ? 'receipt' : ''}"><h3>${run ? run.decision || (run.retried ? 'Two retries completed' : run.lost ? 'Confirmation lost' : run.prior ? 'Duplicate prevented' : 'Refund complete') : 'Awaiting request'}</h3><p class="small">${run ? context() : 'No real payment will be issued.'}</p></div></div>
 </div>${replayCard()}`
}
function bindIncident() {
  bindVoice(context)
  const thread = $('#thread'),
    term = $('#terminal')
  thread.scrollTop = thread.scrollHeight
  term.scrollTop = term.scrollHeight
  $('#copyLog').onclick = async () => {
    try {
      await navigator.clipboard.writeText(term.innerText)
      toast('Redacted events copied')
    } catch {
      toast('Select the log text to copy it')
    }
  }
  $('#clearLog').onclick = () => {
    logs = []
    term.textContent = ''
  }
  $('#thread').scrollTop = $('#thread').scrollHeight
  $('#primary').onchange = (e) => (primary = e.target.value)
  $('#fault').onchange = (e) => (fault = e.target.value)
  $('#order').onchange = (e) => {
    if (talking || busy) {
      e.target.value = selectedOrder
      return
    }
    selectedOrder = e.target.value
    fault = scenarioFor(selectedOrder)?.[4] || 'none'
    disconnect()
    run = null
    logs = []
    chatHistory = []
    draw()
  }
  const form = $('#supportForm')
  form.onsubmit = async (e) => {
    e.preventDefault()
    const field = $('#question'),
      message = field.value.trim()
    if (talking || !message) return
    if (busy) return toast('Wait for the current run to finish.')
    primeVoice()
    const order = selectedOrder,
      tid = state.t,
      threadLog = chatHistory
    const history = chatHistory.slice(-6)
    talking = true
    field.value = ''
    form.querySelector('button').disabled = true
    threadLog.push({ role: 'user', content: message })
    thread.insertAdjacentHTML(
      'beforeend',
      '<div class="bubble user">' +
        esc(message) +
        '</div><div class="bubble assistant pulse" id="typing">Checking your order…</div>',
    )
    thread.scrollTop = thread.scrollHeight
    try {
      const res = await api('support', { order, message, history })
      if (tid !== state.t || threadLog !== chatHistory) return
      if (page === 'incident') narrate(res.answer, true)
      threadLog.push({
        role: 'assistant',
        content: res.answer,
        provider: res.source || res.trace.provider,
        ms: res.trace.ms,
      })
      appendLog({
        time: Date.now(),
        type: 'SUPPORT',
        text:
          res.trace.provider +
          ' · ' +
          res.trace.ms +
          ' ms · ' +
          res.trace.tokens +
          ' tokens',
      })
    } catch (err) {
      threadLog.push({
        role: 'assistant',
        content:
          'Unable to answer just now. ' + err.message + '. Please retry.',
      })
    } finally {
      talking = false
      form.querySelector('button').disabled = false
      if ($('#thread') && threadLog === chatHistory) {
        $('#typing')?.remove()
        const m = threadLog.at(-1)
        $('#thread').insertAdjacentHTML(
          'beforeend',
          '<div class="bubble assistant">' +
            esc(m.content) +
            (m.provider
              ? '<small>' + esc(m.provider) + ' · ' + m.ms + ' ms</small>'
              : '') +
            '</div>',
        )
        $('#thread').scrollTop = $('#thread').scrollHeight
      }
    }
  }
  document.querySelectorAll('[data-ask]').forEach(
    (b) =>
      (b.onclick = () => {
        $('#question').value = b.dataset.ask
        form.requestSubmit()
      }),
  )
}
async function streamIncident(opts, index) {
  const res = await fetch('/ui/incident/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-team': state.t },
    body: JSON.stringify(opts),
  })
  if (!res.ok) throw Error('Gateway unavailable')
  let buf = '',
    result
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    buf += chunk
    const lines = buf.split('\n')
    buf = lines.pop()
    for (const raw of lines) {
      if (!raw.trim()) continue
      const event = JSON.parse(raw)
      if (event.error) throw Error(event.error.replaceAll('_', ' '))
      if (event.result) result = event.result
      else {
        if (index) event.text = '#' + index + ' ' + event.text
        appendLog(event)
      }
    }
  }
  if (!result)
    throw Error('Stream ended early. Verify the ledger before retrying.')
  return result
}
function play() {
  return `<div class="grid half"><div class="card stack"><h2>Send a request</h2><label>Model<select id="model"><option value="auto">Auto · ${c.policy}</option><option>groq</option><option>gemini</option></select></label><label>Force failure<select id="chaos"><option value="">None</option><option>groq</option><option>gemini</option></select></label><label>Message<textarea id="message">${esc(answer?.msg || 'How long do refunds take?')}</textarea></label><div class="line wrap">${btn('Paraphrase', 'paraphrase', 'repeat-2')}${btn('Hindi PII', 'hindi', 'languages')}</div>${btn('Send request', 'send', 'send', 'primary')}</div><div class="card"><h2>Response</h2>${answer ? `<p class="soft section break">${esc(answer.result.choices[0].message.content)}</p><div class="timeline">${step('route', answer.trace.provider, answer.trace.ms + ' ms · ' + answer.trace.tokens + ' tokens · ' + money(answer.trace.cost))}${step('shield', 'Masked fields', answer.trace.redactions.join(', ') || 'None')}${step('database', 'Cache · ' + answer.trace.cache, answer.trace.similarity ? 'Similarity ' + answer.trace.similarity.toFixed(3) : 'Threshold ' + c.threshold)}</div>${btn('View trace', 'answer', 'activity', 'wide section')}` : empty('messages-square', 'Awaiting request', 'Try a policy question and then its paraphrase.')}</div></div>`
}
function changeSummary() {
  if (state.report.length !== 4) return ''
  const cards = state.report
    .filter((row) => row.version === 2)
    .map((row) => {
      const baseline = state.report.find(
        (v) => v.provider === row.provider && v.version === 1,
      )
      const delta = row.correct - baseline.correct
      const regressions = row.cases.filter(
        (item, i) => baseline.cases[i].ok && !item.ok,
      )
      const improved = row.cases.filter(
        (item, i) => !baseline.cases[i].ok && item.ok,
      )
      const ids = (xs) => xs.map((item) => esc(item.id)).join(', ') || 'None'
      return `<article class="soft stack"><div class="between"><h3>${esc(row.provider)} · v2 vs v1</h3>${tag((delta > 0 ? '+' : '') + delta + ' correct', regressions.length ? 'warn' : delta > 0 ? 'good' : '')}</div><p>Improved · ${ids(improved)}</p><p>Regressed · ${ids(regressions)}</p>${row.errors + baseline.errors ? '<p>Provider errors affected this comparison. Rerun before promoting.</p>' : ''}</article>`
    })
  return '<div class="grid half section">' + cards.join('') + '</div>'
}
function prompts() {
  return `<div class="card stack"><div class="between wrap"><h2>refund_resolution</h2>${btn(state.progress === null ? 'Run 64 cases' : state.progress + ' / 64 complete', 'eval', 'play', 'primary')}</div><p>Compare both versions on two providers using 16 synthetic order cases per combination. Each run tests the proposed decision and reason. No payments are made.</p>${state.progress !== null ? '<div class="stack"><progress style="width:100%;accent-color:#db263f" max="64" value="' + state.progress + '"></progress><p class="small">The job continues if you leave this screen. Live runs can take several minutes.</p></div>' : ''}<div class="grid half">${state.prompts.map((p) => `<div class="soft stack"><div class="between"><h3>Version ${p.version}</h3>${c.active === p.version ? tag('Active', 'good') : btn('Promote', 'promote:' + p.version, 'arrow-up')}</div><p class="break">${p.version === 2 && p.content.startsWith(state.prompts[0].content) ? esc(state.prompts[0].content) + '<mark>' + esc(p.content.slice(state.prompts[0].content.length)) + '</mark>' : esc(p.content)}</p></div>`).join('')}</div></div>
 <div class="card section"><h2>Evaluation results</h2>${changeSummary()}${state.report.length ? `<div class="scroll section"><table><thead><tr><th>Version</th><th>Provider</th><th>Correct</th><th>Total latency</th><th>Cost</th><th>Errors</th></tr></thead><tbody>${state.report.map((r, i) => `<tr data-act="cases:${i}"><td><button class="ghost red">v${r.version}</button></td><td>${esc(r.provider)}<br><small>${esc(r.model || '')}</small></td><td>${r.correct} / 16</td><td>${r.ms} ms</td><td>${money(r.cost)}</td><td>${r.errors}</td></tr>`).join('')}</tbody></table></div>` : empty('layers', 'No completed run', 'Start an evaluation to compare decisions.')}<p class="small">${state.live ? '' : 'Simulator replies are deterministic and cannot establish real model quality.'}</p></div>`
}
function teams() {
  return `<div class="card stack"><div class="between"><h2>Workspace teams</h2>${btn('New team', 'new', 'plus', 'primary')}</div>${state.teams.map((t) => `<div class="row between wrap">${info(esc(t.config.name), money(t.cost) + ' / ₹' + t.config.budget_inr + ' · ' + t.tokens + ' tokens · ' + t.config.rpm + ' RPM')}${t.id === state.t ? tag('Selected', 'good') : btn('Select', 'team:' + t.id, 'arrow-right')}</div>`).join('')}</div>
 <div class="grid half"><div class="card stack"><h2>Team key</h2><p>Replace the current bearer key for ${esc(c.name)}. The old key will immediately stop working.</p>${btn('Rotate key', 'rotate', 'key-round')}</div><div class="card stack"><h2>Usage limits</h2><p>Budget, tokens, request rate and blocked topics apply only to the selected team.</p>${btn('Configure gateway', 'settings', 'settings')}</div></div>`
}
function experiments() {
  const rows = ['A', 'B'].map((arm) => {
    const all = state.traces.filter((t) => t.arm === arm)
    const runs = new Set(all.map((t) => t.parent)).size
    return `<div class="soft"><div class="between"><b>Arm ${arm}</b>${tag(runs + ' runs')}</div><p class="section">${all.filter((t) => t.status >= 400).length} failed calls · ${money(total(all, 'cost'))}</p><p class="small">P95 request latency · ${pct(
      all.map((t) => t.ms),
      0.95,
    )} ms</p></div>`
  })
  return `<div class="card section"><h2>Experiment traffic</h2><p class="small">Incident lab only · Stable assignment per team · Last 500 requests</p><div class="grid half">${rows.join('')}</div></div>`
}
function settings() {
  const field = (name, label) =>
    `<label>${label}<input type="number" step="any" min="0" name="${name}" required value="${c[name]}"></label>`
  const group = state.traces.filter((x) => x.kind === 'shadow')
  return `<form id="config" class="card stack"><h2>${esc(c.name)}</h2><div class="grid half" style="margin:0"><label>Routing policy<select name="policy">${['fastest', 'cheapest', 'quality'].map((k) => `<option ${k === c.policy ? 'selected' : ''}>${k}</option>`).join('')}</select></label>${field('rpm', 'Requests per minute')}${field('budget_inr', 'Team budget (₹)')}${field('tokens', 'Token allowance')}${field('threshold', 'Cache similarity (0 to 1)')}${field('ttl', 'Cache lifetime (seconds)')}</div>
 <label>Blocked topics, comma separated<input name="blocked_topics" value="${esc(c.blocked_topics.join(', '))}" placeholder="e.g. gambling"></label>
 <label class="check"><input type="checkbox" name="shadow" ${c.shadow ? 'checked' : ''}>Mirror eligible playground requests to the second model (extra cost)</label>
 <label class="check"><input type="checkbox" name="ab" ${c.ab ? 'checked' : ''}>Test the second prompt on a stable subset of teams in the incident lab</label>
 <div>${btn('Save settings', 'save', 'check', 'primary')}</div></form>${experiments()}
 <div class="card section"><h2>Shadow comparison</h2>${
   group
     .map((s) => {
       const orig = state.traces.find((t) => t.id === s.parent)
       return `<div class="row">${info('Request ' + s.parent.slice(0, 8), esc(orig?.provider) + ' ' + (orig?.ms ?? '—') + ' ms vs ' + s.provider + ' ' + s.ms + ' ms · shadow ' + money(s.cost))}</div>`
     })
     .join('') || '<p class="section">No paired traffic for this team.</p>'
 }</div>`
}
const renderers = {
  overview,
  incident,
  play,
  prompts,
  teams,
  settings,
  developers: () => developerPage({ esc, btn, icon, team: c.name }),
  traces: () =>
    `<div class="card"><div class="between wrap"><div><h2>Request history</h2><p class="small">${state.pipe.queued} pending · ${state.pipe.dropped} dropped</p></div><div class="line"><select aria-label="Filter traces" id="filter">${['', 'agent', 'chat', 'eval', 'shadow', 'fallback', 'errors'].map((k) => `<option value="${k}" ${filter === k ? 'selected' : ''}>${k || 'All requests'}</option>`).join('')}</select>${btn('Refresh', 'refresh', 'refresh-cw')}</div></div>${table(state.traces.filter((t) => !filter || t.kind === filter || (filter === 'fallback' && t.fallback) || (filter === 'errors' && t.status >= 400)))}</div>`,
}
function draw() {
  page = Object.hasOwn(pages, location.hash.slice(1))
    ? location.hash.slice(1)
    : 'overview'
  if (page !== 'incident') disconnect()
  document.title = pages[page][0] + ' · Tomato'
  $('#side').innerHTML =
    `<a href="#overview" class="brand"><strong>tomato</strong><b>AI</b></a><nav>${Object.entries(
      pages,
    )
      .map(
        ([k, [label, i]], j) =>
          `${[0, 3, 5].includes(j) ? '<small>' + { 0: 'Workspace', 3: 'Monitor', 5: 'Manage' }[j] + '</small>' : ''}<a href="#${k}" class="${page === k ? 'on' : ''}">${icon(i)}${label}${k === 'incident' ? '<i></i>' : ''}</a>`,
      )
      .join(
        '',
      )}</nav>${btn('Help & shortcuts', 'help', 'circle-help', 'ghost muted')}<div class="identity"><span class="avatar">SU</span><div><b>Sandbox user</b><small>Workspace admin</small></div></div>`
  $('header').innerHTML =
    `<div class="line"><button id="menu" class="ghost" data-act="menu" aria-label="Menu">${icon('menu')}</button><span class="desktop">Switchboard</span>${icon('chevron-right')}<label class="selector">${icon('headset')}<span>${esc(c.name)}</span>${icon('chevron-down')}<select aria-label="Team" id="team">${state.teams.map((t) => `<option value="${t.id}" ${t.id === state.t ? 'selected' : ''}>${esc(t.config.name)}</option>`).join('')}<option value="manage">Manage teams…</option><option value="support">Open support chat…</option></select></label></div><div class="line">${tag('<i class="dot"></i>' + (state.live ? 'Live mode' : 'Simulator'), state.live ? 'good' : 'warn')}<i class="barline desktop"></i><button aria-label="Workspace help" data-act="help" class="ghost">${icon('circle-help')}</button></div>`
  $('#main').innerHTML =
    `<div class="title between"><h1>${pages[page][0]}</h1>${page === 'overview' ? btn('Playground', 'play', 'square-terminal') : page === 'incident' ? '<div class="line">' + btn('Poster', 'poster', 'image') + btn('How it works', 'guide', 'circle-help', 'ghost desktop') + '</div>' : ''}</div>` +
    renderers[page]()
  icons()
  if (page === 'overview') bindHub()
  if (page === 'developers') bindDevelopers(state.t)
  if (page === 'incident') {
    bindIncident()
    if (focusChat) {
      $('#question').focus()
      focusChat = false
    }
  }
  if (page === 'prompts' && state.progress !== null)
    $('[data-act="eval"]').disabled = true
  if (page === 'prompts' && state.progress !== null)
    setTimeout(() => {
      if (page === 'prompts' && !busy) refresh()
    }, 4200)
}
async function refresh() {
  state = await api('state')
  team = state.teams.find((t) => t.id === state.t)
  c = team.config
  sample ??= !state.traces.length && !state.live
  draw()
}
function showTrace(t) {
  modal(
    'Trace detail',
    `<p>Request ${t.id}</p><pre>${esc(JSON.stringify(t, null, 2))}</pre>`,
  )
}
async function switchTeam(k) {
  localStorage.setItem('team', k)
  disconnect()
  logs = []
  chatHistory = []
  run = comparison = answer = null
  sample = false
  await refresh()
}
function showKey(r) {
  modal(
    'Copy this key now',
    `<p>Only the hash is stored. This key grants access to the selected sandbox.</p><pre id="newKey">${esc(r.api_key)}</pre><div class="line wrap">${btn('Copy key', 'copyKey', 'copy', 'primary')}${btn('Developer guide', 'developers', 'code-xml')}</div>`,
  )
}
async function act(a) {
  const [k, v] = a.split(':')
  if (k === 'launch') {
    if (talking) throw Error('Wait for the support reply first.')
    openScenario(v || 'T-1042')
    return act('execute')
  }
  if (k === 'copyKey') {
    try {
      await navigator.clipboard.writeText($('#newKey').textContent)
      $('[data-act="copyKey"]').textContent = 'Copied'
    } catch {
      getSelection().selectAllChildren($('#newKey'))
    }
    return
  }
  if (Object.hasOwn(pages, k)) {
    location.hash = k
    return
  }
  if (k === 'close') return $('dialog').close()
  if (k === 'menu') return document.body.classList.toggle('open')
  if (k === 'sample' || k === 'actual') {
    sample = k === 'sample'
    return refresh()
  }
  if (k === 'requests' || k === 'fallback') {
    metric = k
    return draw()
  }
  if (k === 'trace') return showTrace(traceList[v])
  if (k === 'answer') return showTrace(answer.trace)
  if (k === 'attempts')
    return modal(
      'Gateway attempts',
      '<pre>' + esc(JSON.stringify(run.steps, null, 2)) + '</pre>',
    )
  if (k === 'paraphrase')
    return ($('#message').value = 'How many days does a refund take?')
  if (k === 'hindi')
    return ($('#message').value = 'मेरा फ़ोन ९८७६५ ४३२१० है। रिफंड चाहिए।')
  if (k === 'day' || k === 'night') return
  if (k === 'poster') {
    const options = run
      ? 'Create a PNG from this run. No chat messages or credentials are included.'
      : 'Run an incident to include your results or generate a sample brief.'
    modal(
      'Incident poster',
      `<div class="stack"><p>${options}</p><img id="posterPreview" alt="Incident poster preview" style="width:100%;height:37vh;object-fit:contain"><div class="line wrap">${btn('Light', 'day', 'sun')}${btn('Dark', 'night', 'moon')}<a href="/incident-poster.jpg" download="Tomato-launch.jpg" class="red small">Launch poster ↓</a></div>${state.live ? '<form id="artForm" class="stack"><label>AI poster style<input id="styleBrief" maxlength="150" placeholder="Indigo night with falling stars" required></label><button type="submit">Generate artwork</button><small id="artNote" role="status">AI selects colors and patterns. Run data stays fixed.</small></form>' : ''}<a id="savePoster"  class="posterSave" download="Tomato-incident.png">Download PNG</a></div>`,
    )
    const render = async (style) => {
      const data = await makePoster(run, style)
      $('#posterPreview').src = data
      $('#savePoster').href = data
    }
    for (const style of ['day', 'night'])
      document.querySelector('[data-act="' + style + '"]').onclick = () =>
        render(style)
    if ($('#artForm'))
      $('#artForm').onsubmit = async (e) => {
        e.preventDefault()
        const submit = e.target.querySelector('button'),
          note = e.target.querySelector('small')
        submit.disabled = true
        note.textContent = 'Generating your design…'
        try {
          const spec = await api('art', { prompt: $('#styleBrief').value })
          if (!e.target.isConnected || !$('dialog').open) return
          await render(spec)
          note.textContent =
            'Generated by ' +
            spec.provider +
            ' · ' +
            spec.motif +
            ' · ready to download'
        } catch {
          note.textContent =
            'Style unavailable. Try another prompt or use Light or Dark.'
        } finally {
          submit.disabled = false
        }
      }
    return render('day')
  }
  if (k === 'guide')
    return modal(
      'The ₹349 incident',
      `<div class="timeline">${step('shopping-bag', 'Choose an order', 'T-1042 is eligible for one refund. T-1043 has already been refunded.')}${step('route', 'Choose a failure', 'Drop the primary after lookup, lose the receipt after payment or run without faults.')}${step('repeat', 'Retry twice', 'The mock ledger must stay at ₹349. Reset the scenario for a fresh attempt.')}</div><p>Simulator mode uses scripted provider responses. The gateway rules and local ledger still execute.</p>${btn('Open incident lab', 'incident', 'play', 'primary section')}`,
    )
  if (k === 'help') {
    const faqs = [
      [
        'Which incident can I try?',
        'Overview has nine mock scenarios. Choose a card to run it immediately. Ask about an order using its demo ID to open a support chat. You can switch orders in Incident lab.',
      ],
      [
        'How do I run the refund demo?',
        'Choose Run incident on Overview. The lab opens and starts once. Reset clears the mock ledger for this team. Retry twice tests duplicate protection.',
      ],
      [
        'Why does it say duplicate prevented?',
        'T-1042 keeps its first mock payment. Use Reset before repeating the outage. T-1043 is a previously paid example.',
      ],
      [
        'How do I talk to support?',
        'Customer support reads its replies aloud in English or Hindi. Ask Gemini starts the microphone with your permission. Stop mic ends capture. Voice off silences both channels and is remembered on this device. Use synthetic details only.',
      ],
      [
        'Why is there no sound?',
        'Check Voice on, your browser’s audio permission and the tab mute control. The mic is optional. If Gemini Live is unavailable, the browser can read updates using device speech.',
      ],
      [
        'Where do I get a key or connect MCP?',
        'Open Developer guide for examples and live read-only tools. A new team gets its own key. Rotating a key immediately revokes its previous value.',
      ],
      [
        'What happens to my data?',
        'The gateway masks common personal identifiers before routing text. Voice questions go to Gemini Live. This is a demo. Never enter real personal data, provider keys or payment details.',
      ],
      [
        'What if a request fails?',
        'Check Traces for attempts and budget errors. For a lost confirmation, verify the ledger first. The original mock payment may already exist.',
      ],
    ]
    modal(
      'Workspace help',
      `<div class="helpPane"><label>Search help<input id="helpSearch" placeholder="Voice, refunds, keys, MCP…"></label><div class="helpAnswers">${faqs.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}<p id="noHelp" hidden>No results. Try “voice” or “keys”.</p></div><div class="line wrap">${btn('Incident lab', 'incident', 'flask-conical', 'primary')}${btn('Developer guide', 'developers', 'code-xml')}${btn('Traces', 'traces', 'activity')}</div></div>`,
    )
    $('#helpSearch').oninput = (e) => {
      const search = e.target.value.toLowerCase().trim()
      let count = 0
      document.querySelectorAll('.helpPane details').forEach((row) => {
        row.hidden = !row.textContent.toLowerCase().includes(search)
        row.open = !row.hidden && search.length > 1
        if (!row.hidden) count++
      })
      $('#noHelp').hidden = count !== 0
    }
    return
  }
  if (k === 'new')
    return modal(
      'Create team',
      '<label>Team name<input id="name" maxlength="42" placeholder="Order management"></label>' +
        btn('Create team', 'create', 'plus', 'primary section'),
    )
  if (k === 'create') {
    if (!$('#name').value.trim()) throw Error('Enter a team name')
    const r = await api('team', { name: $('#name').value })
    await switchTeam(r.id)
    return showKey(r)
  }
  if (k === 'rotate')
    return modal(
      'Replace the existing key?',
      btn('Revoke and replace', 'confirm', 'key-round', 'primary'),
    )
  if (k === 'confirm') return showKey(await api('rotate', {}))
  if (k === 'team') return switchTeam(v)
  if (k === 'cases')
    return modal(
      'Case results',
      state.report[v].cases
        .map(
          (c) =>
            `<div class="row between">${info(c.id, 'Expected ' + esc(c.expected) + (c.expectedReason ? ' · ' + esc(c.expectedReason) : ''))}${tag(esc(c.prediction || 'error') + (c.reason ? ' · ' + esc(c.reason) : ''), c.ok ? 'good' : 'bad')}</div>`,
        )
        .join(''),
    )
  if (k === 'save') {
    const form = $('#config')
    if (!form.reportValidity()) return
    const data = Object.fromEntries(new FormData(form))
    for (const n of ['tokens', 'budget_inr', 'rpm', 'ttl', 'threshold'])
      data[n] = Number(data[n])
    data.blocked_topics = data.blocked_topics
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
    data.shadow = !!data.shadow
    data.ab = !!data.ab
    await api('settings', data)
    toast('Gateway settings saved')
  }
  if (k === 'send') {
    const msg = $('#message').value
    answer = {
      ...(await api('play', {
        message: msg,
        provider: $('#model').value,
        chaos: $('#chaos').value,
      })),
      msg,
    }
    sample = false
  }
  if (k === 'promote') {
    await api('settings', { active: Number(v) })
    toast('Prompt version ' + v + ' is active')
  }
  if (k === 'eval') await api('eval', {})
  if (k === 'compare') {
    comparison = await api('replay', { primary: $('#primary').value })
    sample = false
  }
  if (k === 'reset') {
    await api('reset', {})
    disconnect()
    logs = []
    chatHistory = []
    run = null
    toast('Team ledger reset. Previous traces are preserved.')
  }
  if (k === 'execute' || k === 'retry') {
    const opts = {
      primary: $('#primary').value,
      fault: $('#fault').value,
      order: $('#order').value,
    }
    if (talking) throw Error('Wait for the support reply first.')
    const count = k === 'retry' ? 2 : 1
    const currentThread = chatHistory
    logs = []
    $('#terminal').textContent = ''
    $('#consoleStatus').textContent = 'Streaming'
    $('#pathSteps')
      .querySelectorAll('span')
      .forEach((n) => (n.className = ''))
    document
      .querySelectorAll('.labbar button,.labbar select,#team')
      .forEach((b) => (b.disabled = true))
    if (innerWidth < 981)
      $('#terminal').closest('.console').scrollIntoView({ block: 'center' })
    narrate(
      count === 2
        ? 'Checking two retries against the same mock ledger.'
        : 'Checking ' + opts.order + ' with ' + opts.primary + '.',
    )
    let rows
    try {
      rows = await Promise.all(
        Array.from({ length: count }, (_, i) =>
          streamIncident(opts, count > 1 ? i + 1 : 0),
        ),
      )
    } catch (e) {
      appendLog({ type: 'ERROR', text: e.message, time: Date.now() })
      narrate('The run did not complete. Check the ledger and gateway logs.')
      await refresh()
      throw e
    } finally {
      document
        .querySelectorAll('.labbar button,.labbar select,#team')
        .forEach((b) => (b.disabled = false))
    }
    if (chatHistory !== currentThread) return refresh()
    run = {
      ...opts,
      ...rows[0],
      retried: k === 'retry',
      steps: rows.flatMap((r) => r.steps),
    }
    sample = false
    chatHistory.push({ role: 'assistant', content: context() })
    if (page === 'incident') narrate(context())
  }
  await refresh()
  if (k === 'compare') $('.card.section')?.scrollIntoView({ block: 'center' })
  if (innerWidth < 981 && ['send'].includes(k))
    $('.grid.half > :last-child')?.scrollIntoView({ block: 'start' })
}
document.addEventListener('click', async (e) => {
  if (e.target.closest('nav a,.brand,#overlay,aside button'))
    document.body.classList.remove('open')
  const el = e.target.closest('[data-act]')
  if (!el || busy) return
  e.preventDefault()
  busy = true
  if (Object.hasOwn(pages, el.dataset.act)) $('dialog').close()
  const orig = el.innerHTML
  if (
    ['execute', 'retry', 'send', 'eval', 'compare'].includes(el.dataset.act)
  ) {
    el.disabled = true
    el.innerHTML = 'Working…'
  }
  try {
    await act(el.dataset.act)
  } catch (e) {
    toast(e.message)
  } finally {
    busy = false
    if (el.isConnected && el.disabled) {
      el.disabled = false
      el.innerHTML = orig
    }
  }
})
document.addEventListener('change', (e) => {
  const t = e.target
  if (t.id === 'team') {
    const selection = t.value
    if (['support', 'manage'].includes(selection)) {
      t.value = state.t
      if (selection === 'support') {
        if (page === 'incident') $('#question').focus()
        else {
          location.hash = 'incident'
          focusChat = true
        }
      } else location.hash = 'teams'
    } else switchTeam(selection)
  }
  if (t.id === 'filter') {
    filter = t.value
    draw()
  }
})
$('dialog').addEventListener('close', () => {
  if (!$('dialog').open) $('dialog').replaceChildren()
})
window.onhashchange = () => {
  if ($('dialog').open) $('dialog').close()
  document.body.classList.remove('open')
  window.scrollTo(0, 0)
  refresh()
}
refresh().catch((e) => toast(e.message))
