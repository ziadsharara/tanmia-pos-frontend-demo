import { getInvoicePaidAmount, getInvoiceTotalAmount, getInvoiceRemainingAmount } from './invoicePayments.js'

const methodTotals = { CASH: 'cashCollected', VISA: 'visaCollected', INSTAPAY: 'instapayCollected', VODAFONE_CASH: 'vodafoneCollected' }

export function generalReportInvoices(invoices) {
  return invoices.filter(invoice => !invoice.deleted && invoice.paymentType !== 'WHOLESALE_CREDIT')
}

export function isReportDateInPeriod(date, period) {
  return !period || Boolean(date && date >= period.from && date <= period.to)
}

export function matchesPaymentMethod(invoice, method) {
  return invoice.paymentMethod === method || (invoice.payments || []).some(part => part.method === method)
}

export function receivedByMethod(invoice, method) {
  if (invoice.paymentType !== 'DIRECT' || invoice.paymentMethod === 'COUPON') return 0
  return invoice.payments?.length ? Number(invoice.payments.find(part => part.method === method)?.amount || 0)
    : invoice.paymentMethod === method ? getInvoicePaidAmount(invoice) : 0
}

export function refundedByMethod(invoice, history, method) {
  const legacyMethod = invoice.paymentMethod === 'COUPON' ? 'CASH' : invoice.paymentMethod
  return history.reduce((sum, operation) => {
    if (operation.refunds != null) {
      return sum + operation.refunds.reduce((amount, part) => part.method === method ? amount + Number(part.amount) : amount, 0)
    }
    return !invoice.payments?.length && legacyMethod === method ? sum + Number(operation.cashAmount || 0) : sum
  }, 0)
}

export function matchesReportMethod(invoice, method, date = null) {
  const history = (invoice.returnHistory || []).filter(operation => !date || operation.date === date)
  return matchesPaymentMethod(invoice, method) || refundedByMethod(invoice, history, method) > 0
}

export function mergeReportInvoices(sales, refunds, filters = {}) {
  const invoices = new Map(sales.map((invoice) => [invoice.id, invoice]))
  refunds.forEach((invoice) => {
    if (filters.paymentType && invoice.paymentType !== filters.paymentType) return
    if (filters.paymentMethod && !matchesReportMethod(invoice, filters.paymentMethod, filters.date)) return
    if (filters.currency && invoice.currency !== filters.currency) return
    if (filters.date && invoice.businessDate !== filters.date && invoice.refundAt !== filters.date && !(invoice.returnHistory || []).some(r => r.date === filters.date)) return
    invoices.set(invoice.id, invoice)
  })
  return [...invoices.values()]
}

export function calculateReportTotals(invoices, payments = [], accountBalances = null, { daily = false, date = null, period = null, couponReceipts = [], paymentMethod = null } = {}) {
  const totalsByCurrency = new Map()
  const getTotals = (currency) => {
    if (!totalsByCurrency.has(currency)) totalsByCurrency.set(currency, {
      currency, sales: 0, collected: 0, cashCollected: 0, visaCollected: 0, instapayCollected: 0, vodafoneCollected: 0,
      couponPending: 0, remaining: 0, libraryInvoices: 0, libraryPayments: 0, gifts: 0, returnedValue: 0, returnedGifts: 0, libraryRefunds: 0, refunds: 0, netCollected: 0, libraryBreakdownIncomplete: false,
    })
    return totalsByCurrency.get(currency)
  }

  invoices.forEach((invoice) => {
    const totals = getTotals(invoice.currency || 'UNKNOWN')
    const value = getInvoiceTotalAmount(invoice)
    const collected = invoice.paymentMethod === 'COUPON' ? 0 : getInvoicePaidAmount(invoice)
    const history = invoice.returnHistory?.length ? invoice.returnHistory : invoice.paymentStatus === 'REFUND'
      ? [{ date: invoice.refundAt, value, cashAmount: invoice.paymentType === 'WHOLESALE_CREDIT' ? Number(invoice.libraryRefundAmount || 0) : collected }] : []
    const selectedReturns = daily && date ? history.filter(r => r.date === date)
      : history.filter(r => isReportDateInPeriod(r.date, period))
    const received = paymentMethod ? receivedByMethod(invoice, paymentMethod) : collected
    const refunded = paymentMethod ? refundedByMethod(invoice, selectedReturns, paymentMethod)
      : selectedReturns.reduce((sum, r) => sum + Number(r.cashAmount || 0), 0)
    const returnedValue = paymentMethod ? refunded : selectedReturns.reduce((sum, r) => sum + Number(r.value || 0), 0)
    const saleOnDate = daily ? (date && invoice.businessDate ? invoice.businessDate === date : history.length === 0)
      : isReportDateInPeriod(invoice.businessDate, period)
    if (saleOnDate && !invoice.deleted && !(paymentMethod === 'CASH' && invoice.paymentMethod === 'COUPON')) {
      const grossValue = paymentMethod ? received : value
      const salesValue = daily || period ? grossValue : Math.max(0, grossValue - returnedValue)
      if (invoice.paymentType === 'GIFT') totals.gifts += salesValue
      else totals.sales += salesValue
      if (!period && invoice.paymentMethod === 'COUPON') totals.couponPending += getInvoiceRemainingAmount(invoice, daily ? date : null)
      if (invoice.paymentType === 'WHOLESALE_CREDIT') {
        totals.libraryInvoices += value
        totals.remaining += value
      }
      totals.collected += received
      totals.netCollected += received
      for (const [method, metric] of Object.entries(methodTotals)) {
        if (!paymentMethod || paymentMethod === method) totals[metric] += receivedByMethod(invoice, method)
      }
    }
    if (invoice.paymentType === 'GIFT') totals.returnedGifts += returnedValue
    else {
      totals.returnedValue += returnedValue
      if (period) totals.sales -= returnedValue
    }
    if (invoice.paymentType === 'WHOLESALE_CREDIT') {
      totals.libraryRefunds += refunded
      totals.remaining += refunded - (invoice.deleted ? 0 : returnedValue)
    }
    totals.refunds += refunded
    totals.netCollected -= refunded
  })

  ;(payments || []).forEach((payment) => {
    if (!isReportDateInPeriod(payment.paidAt, period)) return
    const amount = Number(payment.amount)
    if (!Number.isFinite(amount)) return
    const totals = getTotals(payment.currency || 'UNKNOWN')
    totals.libraryPayments += amount
    totals.remaining -= amount
    totals.collected += amount
    totals.netCollected += amount
    const metric = methodTotals[payment.paymentMethod]
    if (metric) totals[metric] += amount
  })

  couponReceipts.forEach(receipt => {
    const collection = receipt.collection || receipt
    if (!isReportDateInPeriod(collection.paidAt, period)) return
    const amount = Number(collection.amount)
    if (!Number.isFinite(amount)) return
    const totals = getTotals(receipt.currency || 'UNKNOWN')
    totals.collected += amount; totals.netCollected += amount
    if (collection.paymentMethod === 'CASH') totals.cashCollected += amount
    if (collection.paymentMethod === 'VISA') totals.visaCollected += amount
  })

  // A reviewed opening balance may differ from the legacy invoice/payment fields.
  if (accountBalances) accountBalances.forEach(({ currency, balance }) => {
    getTotals(currency).remaining = Number(balance)
  })
  return Array.from(totalsByCurrency.values(), (totals) => Object.fromEntries(Object.entries({ ...totals, invoiceValue: totals.sales + totals.gifts }).map(([key, value]) => [key, typeof value === 'number' ? Number(value.toFixed(2)) : value])))
}
