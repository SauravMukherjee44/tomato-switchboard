import { embed } from './embedding.js'
console.log(
  'FAQ encoder ready:',
  (await embed('How long do refunds take?')).length,
  'dimensions',
)
