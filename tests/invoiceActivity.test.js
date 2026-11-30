import test from 'node:test'
import assert from 'node:assert/strict'
import { invoiceActivity } from '../src/utils/invoiceActivity.js'

test('the overview chart keeps invoice dates earlier than ten days and fills gaps', () => {
  const invoices = [
    { businessDate: '2026-11-25' },
    { businessDate: '2026-10-31', refundAt: '2026-11-25', paymentStatus: 'REFUND' },
    { businessDate: '2026-11-25' },
  ]
  const days = invoiceActivity(invoices)
  assert.deepEqual(days[0], { date: '2026-10-31', count: 1 })
  assert.deepEqual(days[1], { date: '2026-11-01', count: 0 })
  assert.deepEqual(days.at(-1), { date: '2026-11-25', count: 2 })
  assert.deepEqual(invoiceActivity(invoices, { from: '2026-11-25', to: '2026-11-25' }), [{ date: '2026-11-25', count: 2 }])
  assert.deepEqual(invoiceActivity(invoices, { from: '2026-11-24', to: '2026-11-26' }), [
    { date: '2026-11-24', count: 0 }, { date: '2026-11-25', count: 2 }, { date: '2026-11-26', count: 0 },
  ])
})
