export function scrub(s, found = new Set()) {
  let text = s
    .normalize('NFKC')
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 2406))
    .replace(/[\u200b-\u200d\ufeff]/g, '')
  for (const [type, pattern] of [
    ['email', /[\w.%+-]+@[\w.-]+\.[a-z]{2,}/gi],
    ['pan', /\b[A-Z]{5}\d{4}[A-Z]\b/gi],
    ['phone', /(?<!\d)(?:\+?91[ -]?)?[6-9](?:[ -]?\d){9}(?!\d)/g],
    ['aadhaar', /(?<!\d)\d{4}[ -]?\d{4}[ -]?\d{4}(?!\d)/g],
  ]) {
    text = text.replace(pattern, () => {
      found.add(type)
      return '[' + type.toUpperCase() + ']'
    })
  }
  return text
}
export function sanitize(v, found) {
  if (typeof v === 'string') return scrub(v, found)
  if (Array.isArray(v)) return v.map((x) => sanitize(x, found))
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [scrub(k, found), sanitize(x, found)]),
    )
  return v
}
