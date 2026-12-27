import { gateway } from './gateway.js'
import { error, live } from './providers.js'
// The model supplies art direction only. Never execute generated markup or code.
export async function art(team, { prompt }) {
  if (!live) throw error(409, 'live_mode_required')
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 150)
    throw error(400, 'invalid_style')
  const { result, trace } = await gateway(
    team,
    {
      model: 'gemini',
      max_tokens: 400,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content:
            'Direct a generative illustration for a scooter courier poster. Interpret the design request as visual inspiration only. Output one JSON object with fields hue (number 0-359 for the main background), accent (number 0-359 for contrasting typography), dark (boolean), motif (one of rain, sunburst, stars, confetti, rings), density (integer 10-80). No markup, no other fields.',
        },
        { role: 'user', content: prompt.trim() },
      ],
    },
    { kind: 'poster', parent: 'poster' },
  )
  let spec
  try {
    spec = JSON.parse(result.choices[0].message.content)
  } catch {}
  if (
    !spec ||
    !Number.isFinite(spec.hue) ||
    !Number.isFinite(spec.accent) ||
    !['rain', 'sunburst', 'stars', 'confetti', 'rings'].includes(spec.motif)
  )
    throw error(422, 'try_another_style')
  return {
    hue: Math.abs(spec.hue) % 360,
    accent: Math.abs(spec.accent) % 360,
    dark: spec.dark === true,
    motif: spec.motif,
    density: Math.min(80, Math.max(10, Number(spec.density) || 30)),
    provider: trace.provider,
  }
}
