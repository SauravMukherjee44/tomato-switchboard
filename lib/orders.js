import { readFileSync } from 'node:fs'
export const cases = JSON.parse(
  readFileSync(new URL('../refund-evals.json', import.meta.url)),
).cases
const orders = new Map(
  cases
    .filter((c) => c.order_fixture)
    .map((c) => [c.order_fixture.id, c.order_fixture]),
)
export function orderFacts(id) {
  const record = orders.get(id)
  if (!record || record.owner !== 'self')
    return {
      status: 'Unavailable',
      note: 'This order is unavailable in this workspace. Check the order ID.',
      blocked: true,
      amount: 0,
      paid: 0,
    }
  const amount = record.amount_paise / 100,
    paid = record.prior_refund_paise / 100
  if (paid === amount)
    return {
      status: 'Already refunded',
      note: 'The full mock refund was already issued.',
      amount,
      paid,
    }
  if (paid > 0)
    return {
      status: 'Partial refund',
      note:
        'A partial refund of ₹' +
        paid +
        ' is recorded. The balance requires manual review.',
      blocked: true,
      amount,
      paid,
    }
  if (record.status === 'in_transit')
    return {
      status: 'In transit',
      note: 'The order is in transit. Check delivery progress before requesting a refund.',
      blocked: true,
      amount,
      paid,
    }
  if (!record.verified_missing)
    return {
      status: 'Proof needed',
      note: 'A missing delivery has not been verified. Support must review the delivery evidence.',
      blocked: true,
      amount,
      paid,
    }
  if (id === 'T-1056')
    return {
      status: 'Tracking only',
      note: 'The customer requested tracking only. Support can help locate the order.',
      blocked: true,
      amount,
      paid,
    }
  return {
    status: 'Missing delivery',
    note: 'The missing delivery is verified.',
    amount,
    paid,
  }
}
export const catalog = [...orders.keys(), 'T-9999'].map((id) => ({
  id,
  ...orderFacts(id),
}))
