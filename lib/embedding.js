import { createRequire } from 'node:module'
const { pipeline, env } = createRequire(import.meta.url)(
  '@huggingface/transformers',
)
env.cacheDir = './data/models'
let pending
export async function embed(text) {
  const model = await (pending ??= pipeline(
    'feature-extraction',
    'Xenova/all-MiniLM-L6-v2',
    { dtype: 'q8' },
  ))
  return Array.from(
    (await model(text, { pooling: 'mean', normalize: true })).data,
  )
}
