import { directMethods, paymentLabels } from '../utils/paymentAllocations.js'
import { invoiceInPeriod, readReportPeriod, topBooks } from './sales.js'
import { calculateReportTotals, generalReportInvoices, isReportDateInPeriod, matchesPaymentMethod, mergeReportInvoices, receivedByMethod, refundedByMethod } from '../utils/reportTotals.js'
import { getInvoicePaidAmount, getInvoiceRemainingAmount } from '../utils/invoicePayments.js'
import { libraryEntryLabels } from '../utils/libraryAccounts.js'
import { accountSummary, couponReceipts, invoiceSummary, periodRows, statement } from './accounts.js'
import { DemoError } from './errors.js'

const titles = { DASHBOARD: 'نظرة عامة', DAILY: 'التقرير اليومي', DIRECT_CASH: 'البيع النقدي', DIRECT_VISA: 'البيع بالفيزا', DIRECT_INSTAPAY: 'البيع بإنستاباي', DIRECT_VODAFONE_CASH: 'البيع بفودافون كاش', TOP_BOOKS: 'أكثر 20 كتابًا مبيعًا', COUPONS: 'الكوبونات', GIFTS: 'الهدايا', REFUNDS: 'المرتجعات', LOCAL_CURRENCY: 'العملة المحلية', DOLLAR: 'الدولار' }
const methods = paymentLabels
const reportMethods = { DIRECT_CASH: 'CASH', DIRECT_VISA: 'VISA', DIRECT_INSTAPAY: 'INSTAPAY', DIRECT_VODAFONE_CASH: 'VODAFONE_CASH' }
const types = { DIRECT: 'مباشر', WHOLESALE_CREDIT: 'مكتبة', GIFT: 'هدية' }
const labels = { invoiceValue: 'قيمة الفواتير بيع وهدايا', sales: 'قيمة فواتير البيع فقط', collected: 'المحصل فعلياً', cashCollected: 'إجمالي الدفع النقدي', visaCollected: 'إجمالي الدفع بالفيزا', instapayCollected: 'المحصل بإنستاباي', vodafoneCollected: 'المحصل بفودافون كاش', gifts: 'قيمة الهدايا', returnedValue: 'قيمة كتب البيع المرتجعة', returnedGifts: 'قيمة الهدايا المرتجعة', refunds: 'المبالغ المردودة فعلياً', netCollected: 'صافي التحصيل', couponPending: 'كوبونات مستحقة على المعرض' }
const tone = key => /refund|returned/i.test(key) ? 'FFB63B32' : /net|collected/i.test(key) ? 'FF287253' : /pending|balance/i.test(key) ? 'FF946600' : 'FF013660'

function addTable(workbook, name, headers, rows, widths = []) {
  const sheet = workbook.addWorksheet(name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 2 }] })
  sheet.mergeCells(1, 1, 1, headers.length)
  sheet.getCell(1, 1).value = name; sheet.getRow(1).height = 30
  sheet.getRow(2).values = headers
  sheet.columns.forEach((column, index) => { column.width = widths[index] || 24 })
  for (const values of rows) sheet.addRow(values)
  sheet.eachRow((row, index) => {
    row.height = index <= 2 ? 30 : Math.max(28, ...row.values.map(v => typeof v === 'string' ? Math.min(110, Math.ceil(v.length / 35) * 18) : 28))
    row.eachCell({ includeEmpty: true }, cell => {
      cell.font = { name: 'Arial', size: 11, color: { argb: index <= 2 ? 'FFFFFFFF' : 'FF273238' }, bold: index <= 2 }
      cell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: index <= 2 ? 'FF013660' : index % 2 ? 'FFFFFFFF' : 'FFFAF9F6' } }
      cell.border = { bottom: { style: 'thin', color: { argb: 'FFDEDBD3' } } }
      if (typeof cell.value === 'number') { cell.numFmt = '#,##0.00'; cell.font.color = { argb: cell.value === 0 ? 'FF667075' : 'FF013660' } }
    })
  })
  if (rows.length) sheet.autoFilter = { from: { row: 2, column: 1 }, to: { row: rows.length + 2, column: headers.length } }
  sheet.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }
  return sheet
}
function invoiceRows(rows) {
  return rows.map(i => [i.invoiceNumber, i.businessDate, types[i.paymentType], i.payments?.length ? methods.SPLIT : methods[i.paymentMethod] || '—', i.currency,
    i.totalAmountAfterDiscounts, i.paymentType === 'WHOLESALE_CREDIT' ? 'على الحساب' : getInvoicePaidAmount(i),
    i.paymentType === 'WHOLESALE_CREDIT' ? 'راجع كشف حساب المكتبة' : getInvoiceRemainingAmount(i),
    i.items.map(item => `${item.bookName} × ${item.quantity}`).join('\n'), i.notes || '—'])
}
function addInvoiceLines(workbook, invoices) {
  const rows = invoices.flatMap(invoice => invoice.items.map(item => [
    invoice.invoiceNumber, invoice.businessDate ? new Date(invoice.businessDate + 'T00:00:00Z') : null,
    types[invoice.paymentType], invoice.currency, item.bookName, String(item.bookCode ?? '—'),
    item.quantity, item.unitPrice, item.totalAmountAfterDiscount,
  ]))
  const sheet = addTable(workbook, 'بنود الفواتير',
    ['رقم الفاتورة', 'تاريخ الفاتورة', 'نوع البيع', 'العملة', 'اسم الكتاب', 'كود الكتاب', 'الكمية', 'سعر الوحدة', 'قيمة البند بعد خصم الكتاب'],
    rows, [39, 19, 23, 17, 48, 22, 12, 16, 29])
  for (let row = 3; row <= sheet.rowCount; row++) {
    sheet.getCell(row, 2).numFmt = 'yyyy-mm-dd'
    sheet.getCell(row, 7).numFmt = '0'
  }
}

function reportReturns(invoice, date, period) {
  const history = invoice.returnHistory?.length ? invoice.returnHistory : invoice.paymentStatus === 'REFUND'
    ? [{ date: invoice.refundAt, value: invoice.totalAmountAfterDiscounts, cashAmount: invoice.paymentMethod === 'COUPON' ? 0 : getInvoicePaidAmount(invoice) }] : []
  return history.filter(entry => (!date || entry.date === date) && isReportDateInPeriod(entry.date, period))
}

const invoiceHeaders = ['رقم الفاتورة', 'تاريخ الفاتورة', 'نوع البيع', 'طريقة الدفع', 'العملة', 'قيمة الفاتورة بعد الخصومات', 'المدفوع', 'المتبقي', 'الكتب والكميات', 'ملاحظات الفاتورة']

export async function exportWorkbook(state, url, paginate) {
  const ExcelJS = await import('exceljs')
  const workbook = new (ExcelJS.default || ExcelJS).Workbook()
  workbook.creator = 'Tanmia POS Demo'
  const params = url.searchParams, fairId = Number(params.get('bookFairId'))
  const fair = state.fairs.find(f => f.id === fairId)
  if (!fair) throw new DemoError('المعرض غير موجود', 404)
  const libraryMatch = url.pathname.match(/^\/libraries\/(\d+)\/export$/)
  const period = libraryMatch ? null : readReportPeriod(params)
  if (period && params.get('reportType') !== 'DASHBOARD') throw new DemoError('حدد فترة صحيحة لتقرير النظرة العامة')
  if (libraryMatch) {
    const library = state.libraries.find(l => l.id === Number(libraryMatch[1]) && l.bookFairId === fairId)
    if (!library) throw new DemoError('المكتبة غير موجودة', 404)
    const currency = params.get('currency'), type = params.get('exportType') || 'statement'
    if (!['account', 'statement', 'invoices', 'payments'].includes(type)) throw new DemoError('نوع التصدير غير صحيح')
    const libraryInvoices = state.invoices.filter(invoice => invoice.libraryId === library.id && invoice.bookFairId === fairId && invoice.currency === currency)
    if (type === 'invoices') {
      const rows = periodRows(libraryInvoices.filter(invoice => !invoice.deleted), 'businessDate', params)
      addTable(workbook, 'فواتير المكتبة', invoiceHeaders, invoiceRows(rows))
      addInvoiceLines(workbook, rows)
    }
    const filter = new URLSearchParams(params)
    if (params.get('date')) { filter.set('from', params.get('date')); filter.set('to', params.get('date')) }
    filter.set('page', '0'); filter.set('size', String(Number.MAX_SAFE_INTEGER))
    const data = statement(state, library, fairId, currency, filter, paginate)
    addTable(workbook, 'نطاق التصدير', ['المكتبة', 'العملة', 'من تاريخ', 'إلى تاريخ', 'نوع السجلات'], [[library.name, currency, filter.get('from') || 'من بداية الحساب', filter.get('to') || 'حتى آخر حركة', { account: 'ملف المكتبة الكامل', statement: 'كشف الحساب', invoices: 'الفواتير', payments: 'الدفعات' }[type]]])
    if (type === 'account' || type === 'statement') {
      addTable(workbook, 'كشف الحساب', ['التاريخ', 'الحركة', 'مرجع الفاتورة', 'مدين', 'دائن', 'الرصيد بعد الحركة', 'تفاصيل الحركة'], data.entries.content.map(({entry:e,balance,invoiceNumber}) => [e.entryDate, libraryEntryLabels[e.entryType] || e.entryType, invoiceNumber || (e.paymentId ? `دفعة #${e.paymentId}` : 'على الحساب'), e.debit, e.credit, balance, e.description || '—']))
      addTable(workbook, 'ملخص الفترة', ['رصيد أول الفترة', 'إجمالي المدين', 'إجمالي الدائن', 'رصيد آخر الفترة'], [[data.openingBalance, data.totalDebit, data.totalCredit, data.closingBalance]])
    }
    if (type === 'account') {
      const rows = periodRows(libraryInvoices.filter(invoice => !invoice.deleted), 'businessDate', params)
      addTable(workbook, 'فواتير المكتبة', invoiceHeaders, invoiceRows(rows))
      addInvoiceLines(workbook, rows)
      const returns = libraryInvoices.flatMap(invoice => periodRows(invoice.returnHistory || [], 'date', params).map(operation => [
        invoice.invoiceNumber, operation.date, (operation.items || []).map(item => `${item.bookName} × ${item.quantity}`).join('\n'),
        operation.value, operation.cashAmount, operation.notes || '—',
      ]))
      addTable(workbook, 'تفاصيل المرتجعات', ['رقم الفاتورة', 'تاريخ المرتجع', 'الكتب والكميات', 'قيمة الكتب المرتجعة', 'المبلغ المردود', 'ملاحظات'], returns)
    }
    if (type === 'account' || type === 'payments') {
      const rows = periodRows(state.payments.filter(p => p.libraryId === library.id && p.bookFairId === fairId && p.currency === currency), 'paidAt', params)
      addTable(workbook, 'دفعات المكتبة', ['رقم الدفعة', 'تاريخ الدفع', 'طريقة الدفع', 'العملة', 'المبلغ', 'ملاحظات'], rows.map(p => [p.id, p.paidAt, methods[p.paymentMethod], p.currency, p.amount, p.notes || '—']))
    }
    if (type !== 'account') {
      const summary = accountSummary(state, library.id, fairId, currency)
      addTable(workbook, 'ملخص الحساب الكامل', ['قيمة الفواتير', 'المدفوع', 'قيمة الكتب المرتجعة', 'النقد المردود', 'الرصيد الحالي'], [[summary.totalInvoices, summary.totalPaid, summary.totalReturns, summary.totalRefunded, summary.balance]])
    }
  } else if (params.get('reportType') === 'TOP_BOOKS') {
    const sheet = addTable(workbook, titles.TOP_BOOKS,
      ['الترتيب', 'اسم الكتاب', 'كود الكتاب', 'النسخ المباعة', 'النسخ المرتجعة', 'صافي النسخ المباعة'],
      topBooks(state, fairId).map((book, index) => [index + 1, book.bookName, book.bookCode, book.soldQuantity, book.returnedQuantity, book.netQuantity]),
      [13, 46, 23, 21, 21, 25])
    for (let row = 3; row <= sheet.rowCount; row++) {
      for (const column of [1, 4, 5, 6]) sheet.getCell(row, column).numFmt = '0'
    }
  } else {
    const type = params.get('reportType'), date = type === 'DAILY' ? params.get('date') : null
    if (!titles[type]) throw new DemoError('صدّر بيانات المكتبات من حسابات المكتبات')
    const currency = params.get('currency') || (type === 'DOLLAR' ? 'USD' : type === 'LOCAL_CURRENCY' ? fair.primaryCurrency : null)
    const channel = reportMethods[type]
    const paymentType = type === 'GIFTS' ? 'GIFT' : channel || type === 'COUPONS' ? 'DIRECT' : null
    const method = channel || (type === 'COUPONS' ? 'COUPON' : null)
    const all = generalReportInvoices(state.invoices.filter(i => i.bookFairId === fairId && invoiceInPeriod(i, period))).map(invoiceSummary)
    let invoices = mergeReportInvoices(all.filter(i => (!currency || i.currency === currency) && (!paymentType || i.paymentType === paymentType) && (!method || matchesPaymentMethod(i, method)) && (!date || i.businessDate === date)), all.filter(i => i.refundAt), { currency, paymentType, paymentMethod: method, date })
    if (type === 'REFUNDS') invoices = invoices.filter(i => i.refundAt)
    const receipts = ['GIFTS', 'REFUNDS'].includes(type) ? [] : couponReceipts(state, fairId, date).filter(r =>
      (!currency || r.currency === currency) && (!channel || r.collection.paymentMethod === channel) && isReportDateInPeriod(r.collection.paidAt, period))
    const totals = calculateReportTotals(invoices, [], null, { daily: type === 'DAILY', date, period, couponReceipts: receipts, paymentMethod: channel })
    const headers = invoiceHeaders.map((label, index) => index === 6 ? 'المحصل من البيع' : label)
    headers.push('المردود فعلياً', 'صافي التحصيل', ...directMethods.map(method => `محصل ${methods[method]}`),
      ...directMethods.map(method => `مردود ${methods[method]}`))
    const reportRows = invoiceRows(invoices).map((row, index) => {
      const invoice = invoices[index]
      const returns = reportReturns(invoice, date, period)
      const onSaleDate = (!date || date === invoice.businessDate) && isReportDateInPeriod(invoice.businessDate, period)
      const received = onSaleDate && invoice.paymentMethod !== 'COUPON'
        ? channel ? receivedByMethod(invoice, channel) : getInvoicePaidAmount(invoice) : 0
      const refunded = channel ? refundedByMethod(invoice, returns, channel) : returns.reduce((sum, entry) => sum + Number(entry.cashAmount || 0), 0)
      row[6] = received
      return [...row, refunded, received - refunded,
        ...directMethods.map(method => onSaleDate && (!channel || channel === method) ? receivedByMethod(invoice, method) : 0),
        ...directMethods.map(method => !channel || channel === method ? refundedByMethod(invoice, returns, method) : 0)]
    })
    addTable(workbook, titles[type], headers, reportRows)
    addInvoiceLines(workbook, invoices)
    const keys = Object.keys(labels).filter(key => !period || key !== 'couponPending')
    const salesLabel = type === 'DASHBOARD' ? 'صافي قيمة فواتير البيع' : labels.sales
    const totalsSheet = addTable(workbook, 'الإجماليات', ['العملة', ...keys.map(key => key === 'sales' ? salesLabel : labels[key])], totals.map(t => [t.currency, ...keys.map(k => t[k])]))
    totalsSheet.eachRow((row,index) => { if (index > 2) keys.forEach((key,j) => { row.getCell(j+2).font.color = { argb: tone(key) } }) })
    addTable(workbook, 'تفاصيل المرتجعات', ['رقم الفاتورة', 'العملة', 'تاريخ المرتجع', 'الكتب والكميات', 'قيمة الكتب المرتجعة', 'المبلغ المردود فعلياً', 'ملاحظات المرتجع', 'توزيع الرد'], invoices.flatMap(invoice => reportReturns(invoice, date, period).map(entry => [
      invoice.invoiceNumber, invoice.currency, entry.date, (entry.items || []).map(item => `${item.bookName} × ${item.quantity}`).join('\n'),
      entry.value, channel ? refundedByMethod(invoice, [entry], channel) : entry.cashAmount, entry.notes || '—',
      (entry.refunds || []).filter(part => !channel || part.method === channel).map(part => `${methods[part.method]}: ${part.amount}`).join(' · ') || '—',
    ])))
    addTable(workbook, 'تحصيل الكوبونات', ['رقم الفاتورة', 'رقم التحصيل', 'تاريخ التحصيل', 'طريقة الاستلام', 'العملة', 'المبلغ المحصل', 'ملاحظات'], receipts.map(r => [r.invoiceNumber, r.collection.requestId, r.collection.paidAt, methods[r.collection.paymentMethod], r.currency, r.collection.amount, r.collection.notes || '—']))
    addTable(workbook, 'طريقة الحساب', ['البند', 'التوضيح'], [
      ['نطاق الملف', 'يشمل البيع المباشر والهدايا ومرتجعاتها؛ بيانات المكتبات تصدر من حسابات المكتبات.'],
      ...(period ? [['الفترة', `${period.from} — ${period.to}`]] : []),
      [salesLabel, period
        ? 'قيمة فواتير البيع المباشر الصادرة خلال الفترة بعد الخصومات، ناقص قيمة الكتب المرتجعة خلال الفترة حسب تاريخ كل مرتجع، حتى لو كانت الفاتورة صادرة قبل الفترة.'
        : type === 'DASHBOARD'
          ? 'قيمة فواتير البيع المباشر بعد الخصومات على مدار المعرض كله، ناقص قيمة الكتب المرتجعة من هذه الفواتير.'
          : type === 'DAILY' ? 'قيمة فواتير البيع المباشر الصادرة في اليوم المحدد. المرتجعات تعرض منفصلة حسب يوم الإرجاع.'
            : 'قيمة فواتير البيع بعد خصم المرتجعات حسب نطاق التقرير.'],
      ['المحصل فعلياً', 'المبالغ المستلمة حسب طريقة الدفع، بما فيها تحصيل الكوبونات في يوم الاستلام.'],
      ['صافي التحصيل', 'المحصل فعلياً ناقص المبلغ المردود. يُنسب الرد إلى طريقة رد الفلوس.'],
      ['الكوبونات', period
        ? 'تحصيلات الكوبونات محسوبة حسب تاريخ الاستلام. الرصيد المستحق على المعرض يظهر في تقرير كل أيام المعرض.'
        : 'قيمة الكوبونات ناقص الكتب المرتجعة والتحصيلات مع إضافة النقد المردود.'],
    ], [26, 85])
  }
  return new Blob([await workbook.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
