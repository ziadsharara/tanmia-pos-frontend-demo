import test from 'node:test'
import assert from 'node:assert/strict'
import { paymentParts, validPaymentParts } from '../src/utils/paymentAllocations.js'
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

test('refund allocations can use any payout method and must match the actual refund', () => {
  assert.equal(validPaymentParts({ VODAFONE_CASH: '300' }, 300, 1), true)
  assert.equal(validPaymentParts({ CASH: '100', INSTAPAY: '200' }, 300, 1), true)
  assert.equal(validPaymentParts({ INSTAPAY: '301' }, 300, 1), false)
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

test('a Visa sale refunded in cash stays collected in Visa and reduces cash on the return date', () => {
  const sale = {
    ...invoice, amountDue: 1000, paymentMethod: 'VISA', payments: null, refundAt: '2026-11-29',
    returnHistory: [{ date: '2026-11-29', value: 200, cashAmount: 200, refunds: [{ method: 'CASH', amount: 200 }] }],
  }
  const cashInvoices = mergeReportInvoices([], [sale], { paymentMethod: 'CASH', date: '2026-11-29' })
  assert.deepEqual(cashInvoices, [sale])
  assert.deepEqual(mergeReportInvoices([], [sale], { paymentMethod: 'CASH', date: '2026-11-28' }), [])
  assert.deepEqual(mergeReportInvoices([], [sale], { paymentMethod: 'INSTAPAY' }), [])

  const [visa] = calculateReportTotals([sale], [], null, { paymentMethod: 'VISA' })
  const [cash] = calculateReportTotals(cashInvoices, [], null, { paymentMethod: 'CASH' })
  const [saleDay] = calculateReportTotals([sale], [], null, { daily: true, date: '2026-11-28' })
  const [returnDay] = calculateReportTotals([sale], [], null, { daily: true, date: '2026-11-29' })
  assert.deepEqual([visa.collected, visa.refunds, visa.netCollected], [1000, 0, 1000])
  assert.deepEqual([cash.collected, cash.refunds, cash.netCollected], [0, 200, -200])
  assert.deepEqual([saleDay.visaCollected, saleDay.refunds, saleDay.netCollected], [1000, 0, 1000])
  assert.deepEqual([returnDay.collected, returnDay.refunds, returnDay.netCollected], [0, 200, -200])

  const legacy = { ...sale, returnHistory: [{ date: '2026-11-29', value: 200, cashAmount: 200 }] }
  const [legacyVisa] = calculateReportTotals([legacy], [], null, { paymentMethod: 'VISA' })
  assert.deepEqual([legacyVisa.collected, legacyVisa.refunds, legacyVisa.netCollected], [1000, 200, 800])
})
