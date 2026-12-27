// Draw only aggregate values and the synthetic order identifier. No chat or key data.
export async function makePoster(run, style = 'day') {
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1350
  const c = canvas.getContext('2d')
  const spec = typeof style === 'object' ? style : null,
    dark = spec ? spec.dark : style === 'night',
    ink = dark ? '#fff5e6' : '#1f1920',
    accent = spec
      ? 'hsl(' + spec.accent + ' 85% ' + (dark ? '75%' : '33%') + ')'
      : dark
        ? '#ff737b'
        : '#d72237'
  const text = (s, x, y, sz, color = ink, weight = 750, family = 'Inter') => {
    c.font = weight + ' ' + sz + 'px ' + family + ',sans-serif'
    c.fillStyle = color
    c.fillText(s, x, y, 940)
  }
  const line = (y) => {
    c.fillStyle = dark ? '#534657' : '#e0c8b9'
    c.fillRect(66, y, 948, 2)
  }
  await document.fonts.ready
  c.fillStyle = spec
    ? 'hsl(' + spec.hue + ' 57% ' + (dark ? '13%' : '94%') + ')'
    : dark
      ? '#1d192a'
      : '#fff2df'
  c.fillRect(0, 0, 1080, 1350)
  c.save()
  c.transform(1, 0, -0.16, 1, 0, 0)
  text('tomato', 86, 104, 67, accent, 900)
  c.restore()
  text('SWITCHBOARD', 362, 95, 26, ink, 800)
  line(145)
  const fail = run?.steps?.some((s) => s.fallback)
  text(
    run ? 'Order ' + run.order : 'The ₹349 incident',
    66,
    258,
    92,
    ink,
    800,
    'Jakarta',
  )
  text(
    !run
      ? 'What if AI goes down?'
      : run.decision
        ? run.decision
        : run.prior
          ? 'Duplicate stopped.'
          : run.lost
            ? 'Confirmation lost.'
            : fail
              ? 'Outage handled.'
              : 'Refund complete.',
    66,
    367,
    87,
    accent,
    800,
    'Jakarta',
  )
  if (spec) {
    c.save()
    c.beginPath()
    c.rect(0, 395, 1080, 497)
    c.clip()
    const glow = c.createRadialGradient(550, 680, 10, 550, 680, 590)
    glow.addColorStop(0, accent)
    glow.addColorStop(1, 'transparent')
    c.globalAlpha = 0.46
    c.fillStyle = glow
    c.fillRect(0, 395, 1080, 497)
    c.strokeStyle = accent
    c.fillStyle = accent
    for (let i = 0; i < spec.density; i++) {
      const x = Math.random() * 1080,
        y = 395 + Math.random() * 490
      c.lineWidth = 2 + Math.random() * 5
      c.beginPath()
      c.globalAlpha = 0.22 + Math.random() * 0.5
      if (spec.motif === 'sunburst') {
        const a = (i * 2 * Math.PI) / spec.density
        c.moveTo(535, 680)
        c.lineTo(535 + 710 * Math.cos(a), 680 + 710 * Math.sin(a))
      } else if (spec.motif === 'rings') {
        c.globalAlpha = 0.18
        c.lineWidth = 2
        c.arc(555, 720, (720 * i) / spec.density, 0, Math.PI * 2)
      } else if (spec.motif === 'rain') {
        c.moveTo(x, y)
        c.lineTo(x - 21, y + 48)
      } else if (spec.motif === 'stars') {
        const r = 4 + 12 * Math.random()
        c.moveTo(x - r, y)
        c.quadraticCurveTo(x, y, x, y - r * 1.65)
        c.quadraticCurveTo(x, y, x + r, y)
        c.quadraticCurveTo(x, y, x, y + r * 1.65)
        c.quadraticCurveTo(x, y, x - r, y)
        c.fill()
      } else {
        c.save()
        c.translate(x, y)
        c.rotate(i)
        c.fillStyle = i % 2 ? accent : ink
        c.fillRect(-5, -12, 10, 24)
        c.restore()
      }
      c.stroke()
    }
    c.restore()
  }
  const img = new Image()
  img.src = '/rider.svg'
  await img.decode()
  c.drawImage(img, 10, 395, 1070, 497)
  line(930)
  const rows = run
    ? [
        ['Provider route', run.steps.map((s) => s.provider).join('  →  ')],
        [
          'New mock payment',
          run.decision || run.prior ? '₹0' : '₹' + run.amount,
        ],
        [
          'Gateway usage',
          run.steps.reduce((n, s) => n + s.tokens, 0) + ' tokens',
        ],
        [
          'Estimated inference cost',
          '₹' + run.steps.reduce((n, s) => n + s.cost, 0).toFixed(5),
        ],
      ]
    : [
        ['Provider A', 'Google Gemini'],
        ['Provider B', 'Groq'],
        ['Failure test', 'Provider outage'],
        ['Goal', 'One refund only'],
      ]
  rows.forEach(([label, value], i) => {
    const y = 997 + i * 67
    text(label, 66, y, 32, ink, 500)
    c.textAlign = 'right'
    text(value, 1014, y, 32, i === 1 ? accent : ink, 780)
    c.textAlign = 'left'
  })
  line(1242)
  text(
    'TOMATO   /   ' +
      (run
        ? (run.steps[0].live ? 'LIVE PROVIDERS' : 'SIMULATED PROVIDERS') +
          '   /   MOCK ORDER'
        : 'INCIDENT LAB'),
    66,
    1305,
    23,
    ink,
    700,
  )
  return canvas.toDataURL('image/png')
}
