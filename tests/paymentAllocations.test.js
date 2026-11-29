import test from 'node:test'
import assert from 'node:assert/strict'
import { paymentParts, refundLimits, validPaymentParts } from '../src/utils/paymentAllocations.js'
import { calculateReportTotals, mergeReportInvoices } from '../src/utils/reportTotals.js'

const invoice = {
  id: 1, paymentType: 'DIRECT', paymentStatus: 'PAID', currency: 'EGP', businessDate: '2026-11-28',
  totalAmountAfterDiscounts: 1000, payments: [{ method: 'CASH', amount: 600 }, { method: 'INSTAPAY', amount: 400 }],
  returnHistory: [{ id: 'refund', date: '2026-11-29', value: 200, cashAmount: 200,
    refunds: [{ method: 'CASH', amount: 50 }, { method: 'INSTAPAY', amount: 150 }] }],
}

test('split sale matches invoice cents and requires two methods', () => {
  const amounts = { CASH: '0.10', VODAFONE_CASH: '.20' }
  assert.equal(validPaymentParts(amounts, .30, 2), true)
  assert.deepEqual(paymentParts(amounts), [{ method: 'CASH', amount: .10 }, { method: 'VODAFONE_CASH', amount: .20 }])
  assert.equal(validPaymentParts({ CASH: '0.30' }, .30, 2), false)
  assert.equal(validPaymentParts({ CASH: '.101', INSTAPAY: '.20' }, .30, 2), false)
})

test('refund limits exclude the operation under edit and enforce cashier allocations', () => {
  assert.deepEqual(refundLimits(invoice), { CASH: 550, INSTAPAY: 250 })
  assert.deepEqual(refundLimits(invoice, 'refund'), { CASH: 600, INSTAPAY: 400 })
  assert.equal(validPaymentParts({ INSTAPAY: '300' }, 300, 1, refundLimits(invoice)), false)
  assert.equal(validPaymentParts({ CASH: '100', INSTAPAY: '200' }, 300, 1, refundLimits(invoice)), true)
})

test('whole reports count a split invoice once while a payment tab counts its own receipt and payout', () => {
  const [all] = calculateReportTotals([invoice])
  assert.deepEqual([all.collected, all.cashCollected, all.instapayCollected, all.refunds, all.netCollected], [1000, 600, 400, 200, 800])
  const [instapay] = calculateReportTotals([invoice], [], null, { paymentMethod: 'INSTAPAY' })
  assert.deepEqual([instapay.collected, instapay.refunds, instapay.netCollected], [400, 150, 250])
  const [returnDay] = calculateReportTotals([invoice], [], null, { daily: true, date: '2026-11-29', paymentMethod: 'CASH' })
  assert.deepEqual([returnDay.collected, returnDay.refunds, returnDay.netCollected], [0, 50, -50])
  assert.equal(mergeReportInvoices([invoice], [invoice], { paymentMethod: 'INSTAPAY' }).length, 1)
  assert.equal(mergeReportInvoices([], [invoice], { paymentMethod: 'VISA' }).length, 0)
})
