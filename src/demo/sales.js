import { cents, directMethods, refundLimits } from '../utils/paymentAllocations.js'
import { DemoError } from './errors.js'

export function normalizeAllocations(parts) {
  if (!Array.isArray(parts)) throw new DemoError('حدد المبلغ لكل طريقة دفع')
  const seen = new Set()
  return parts.map(part => {
    const amount = Number(part?.amount)
    const method = part?.method
    if (!directMethods.includes(method) || seen.has(method) || !Number.isFinite(amount)
      || amount <= 0 || cents(amount) / 100 !== amount) throw new DemoError('راجع طرق الدفع والمبالغ')
    seen.add(method)
    return { method, amount }
  }).sort((a, b) => directMethods.indexOf(a.method) - directMethods.indexOf(b.method))
}

const sumCents = parts => parts.reduce((sum, part) => sum + cents(part.amount), 0)

export function validateSalePayments(invoice, total) {
  if (invoice.payments == null) {
    if (invoice.paymentType === 'DIRECT' && ![...directMethods, 'COUPON'].includes(invoice.paymentMethod)) {
      throw new DemoError('اختر طريقة الدفع')
    }
    return null
  }
  const parts = normalizeAllocations(invoice.payments)
  if (invoice.paymentType !== 'DIRECT' || invoice.paymentMethod || parts.length < 2 || sumCents(parts) !== cents(total)) {
    throw new DemoError('وزّع إجمالي فاتورة البيع المباشر على طريقتين أو أكثر')
  }
  return parts
}

export function validateRefundAllocations(invoice, parts, value, operationId) {
  const limits = refundLimits(invoice, operationId)
  if (sumCents(parts) !== cents(value) || parts.some(part => !Object.hasOwn(limits, part.method)
    || cents(part.amount) > cents(limits[part.method]))) throw new DemoError('راجع إجمالي المرتجع والمتاح للرد بكل طريقة')
}

export function matchesInvoiceSearch(invoice, search) {
  return !search || [invoice.invoiceNumber, invoice.libraryName, ...invoice.items.flatMap(item => [item.bookName, item.bookCode])]
    .some(value => String(value || '').toLocaleLowerCase().includes(search))
}

export function topBooks(state, fairId) {
  const catalog = new Map(state.books.filter(book => book.bookFairId === fairId).map(book => [book.id, book]))
  const counts = new Map()
  for (const invoice of state.invoices) {
    if (invoice.bookFairId !== fairId || invoice.deleted || !['DIRECT', 'WHOLESALE_CREDIT'].includes(invoice.paymentType)) continue
    for (const item of invoice.items) {
      const book = catalog.get(item.bookId)
      const row = counts.get(item.bookId) || {
        bookId: item.bookId, bookCode: book?.code ?? item.bookCode, bookName: book?.name ?? item.bookName,
        soldQuantity: 0, returnedQuantity: 0, netQuantity: 0,
      }
      const sold = Number(item.quantity)
      const returned = invoice.paymentStatus === 'REFUND' ? sold : Number(item.returnedQuantity || 0)
      row.soldQuantity += sold
      row.returnedQuantity += returned
      row.netQuantity += sold - returned
      counts.set(item.bookId, row)
    }
  }
  return [...counts.values()].filter(book => book.netQuantity > 0)
    .sort((a, b) => b.netQuantity - a.netQuantity || a.bookId - b.bookId).slice(0, 20)
}
