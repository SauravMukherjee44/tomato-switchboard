// The hosted runtime cannot load local native ONNX libraries.
export async function embed(text) {
  const model = 'gemini-embedding-2'
  const response = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/' +
      model +
      ':embedContent',
    {
      method: 'POST',
      signal: AbortSignal.timeout(2000),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        model: 'models/' + model,
        content: { parts: [{ text }] },
        outputDimensionality: 384,
      }),
    },
  )
  if (!response.ok) throw Error('Embedding unavailable')
  const v = (await response.json()).embedding.values
  const length = Math.hypot(...v)
  if (!length) throw Error('Empty embedding')
  return v.map((x) => x / length)
}
