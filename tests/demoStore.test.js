import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { demoRequest, resetDemoData, exportDemoReport } from '../src/demo/store.js'
import { upgradeState } from '../src/demo/accounts.js'
import { businessToday } from '../src/utils/libraryAccounts.js'

const saved = new Map()
globalThis.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key,value) => saved.set(key,String(value)), removeItem: key => saved.delete(key) }
if (!globalThis.crypto) globalThis.crypto = webcrypto
const key = 'tanmia.pos.demo.data.v1'
const api = (path, data, method = 'POST') => demoRequest(path, { method, ...(data ? { body: JSON.stringify(data) } : {}) }).data
const get = path => api(path, null, 'GET')
const state = () => JSON.parse(saved.get(key))
const create = (method = 'CASH', extra = {}) => {
  const book = state().books.find(b => b.bookFairId === 2 && b.quantity > 10)
  return api('/invoices/create?bookFairId=2', { currency: 'LYD', paymentType: 'DIRECT', paymentMethod: method, items: [{bookId: book.id, quantity: 3}], ...extra })
}
beforeEach(() => { saved.clear(); resetDemoData() })

test('fresh seed supports coupon screens and return details without a server', () => {
  assert.equal(state().version, 6)
  assert.ok(get('/invoices/coupons?bookFairId=2').length)
  const invoice = get('/invoices/refund/all?bookFairId=2').content[0]
  assert.ok(invoice.returnHistory.length)
  assert.ok(invoice.items.every(i => i.returnLineValue != null))
})
test('split invoices keep their payments, cashier refunds, and book search across the local API', async () => {
  const main = state().books.find(b => b.bookFairId === 2 && b.quantity > 10 && b.price > 0)
  const total = main.price * 3
  const payments = [{ method: 'CASH', amount: main.price }, { method: 'VODAFONE_CASH', amount: main.price * 2 }]
  const payload = { items: [{ bookId: main.id, quantity: 3 }], payments }
  const invoice = create(null, payload)
  assert.deepEqual(invoice.payments, payments)
  assert.throws(() => create(null, { ...payload, payments: [{ method: 'CASH', amount: total }] }))

  const extra = state().books.find(b => b.bookFairId === 2 && b.id !== main.id && b.quantity > 10 && b.price > 0
    && !state().invoices.some(i => i.bookFairId === 2 && i.items.some(item => item.bookCode === b.code)))
  const edited = api(`/invoices/${invoice.id}/edit?bookFairId=2`, {
    businessDate: invoice.businessDate, currency: 'LYD', paymentType: 'DIRECT', paymentMethod: null,
    items: [...payload.items, { bookId: extra.id, quantity: 1 }],
    payments: [payments[0], { method: 'VODAFONE_CASH', amount: payments[1].amount + extra.price }],
  }, 'PUT')
  assert.equal(new Set(edited.items.map(item => item.id)).size, 2)
  assert.deepEqual(get(`/invoices/fetchAll?bookFairId=2&search=${encodeURIComponent(extra.code)}`).content.map(i => i.id), [invoice.id])
  assert.equal(get('/reports/invoices?bookFairId=2&paymentMethod=VODAFONE_CASH').some(i => i.id === invoice.id), true)
  assert.equal(get('/reports/invoices?bookFairId=2&paymentMethod=COUPON').some(i => i.id === invoice.id), false)

  const refundUrl = `/invoices/refund?bookFairId=2&invoiceNumber=${invoice.invoiceNumber}`
  const returned = { requestId: 'split-refund', items: [{ itemId: invoice.items[0].id, quantity: 1 }],
    refunds: [{ method: 'VODAFONE_CASH', amount: main.price }] }
  assert.throws(() => api(refundUrl, { ...returned, refunds: [{ method: 'INSTAPAY', amount: main.price + 1 }] }))
  const result = api(refundUrl, returned)
  assert.deepEqual(result.returnHistory[0].refunds, returned.refunds)
  assert.equal(api(refundUrl, returned).returnHistory.length, 1)
  const revised = api(`/invoices/${invoice.id}/returns/split-refund?bookFairId=2`, {
    ...returned, requestId: 'retender', expectedRevision: 0, date: businessToday(), refunds: [{ method: 'CASH', amount: main.price }],
  }, 'PUT')
  assert.equal(revised.returnHistory[0].cashAmount, main.price)
  assert.deepEqual(revised.returnHistory[0].revisions[0].refunds, returned.refunds)

  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await (await exportDemoReport('/reports/export?bookFairId=2&reportType=DIRECT_VODAFONE_CASH')).arrayBuffer())
  const sales = workbook.getWorksheet('البيع بفودافون كاش')
  const line = sales.getRows(3, sales.rowCount - 2).find(row => row.getCell(1).value === invoice.invoiceNumber)
  assert.equal(line.getCell(7).value, payments[1].amount + extra.price)
  assert.equal(line.getCell(11).value, 0)
})

test('best sellers rank by net copies and export the same top twenty', async () => {
  const ranked = get('/reports/top-books?bookFairId=2')
  assert.equal(ranked.length, 20)
  assert.ok(ranked.every((row, index) => row.netQuantity === row.soldQuantity - row.returnedQuantity
    && (index === 0 || ranked[index - 1].netQuantity >= row.netQuantity)))
  assert.ok(ranked.every(row => state().books.some(b => b.bookFairId === 2 && b.id === row.bookId)))
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await (await exportDemoReport('/reports/export?bookFairId=2&reportType=TOP_BOOKS')).arrayBuffer())
  const sheet = workbook.worksheets[0]
  assert.equal(sheet.rowCount, 22)
  assert.deepEqual(sheet.getRow(3).values.slice(1), [1, ranked[0].bookName, ranked[0].bookCode,
    ranked[0].soldQuantity, ranked[0].returnedQuantity, ranked[0].netQuantity])
})

test('overview period and payment reports allocate a Visa sale refunded in cash to the correct dates and methods', async () => {
  const visa = create('VISA')
  const unrelated = create('VISA')
  const draft = state()
  for (const id of [visa.id, unrelated.id]) draft.invoices.find(invoice => invoice.id === id).businessDate = '2000-01-01'
  saved.set(key, JSON.stringify(draft))
  const date = businessToday()
  const line = visa.items[0]
  api(`/invoices/refund?bookFairId=2&invoiceNumber=${visa.invoiceNumber}`, {
    requestId: 'cross-method', items: [{ itemId: line.id, quantity: 1 }], refunds: [{ method: 'CASH', amount: line.unitPrice }],
  })
  const period = `from=${date}&to=${date}`
  const visible = get(`/reports/invoices?bookFairId=2&${period}`).map(invoice => invoice.id)
  assert.ok(visible.includes(visa.id))
  assert.ok(!visible.includes(unrelated.id))

  const { default: ExcelJS } = await import('exceljs')
  for (const [query, received, refunded] of [
    [`reportType=DASHBOARD&${period}`, 0, line.unitPrice],
    ['reportType=DIRECT_CASH', 0, line.unitPrice],
    ['reportType=DIRECT_VISA', visa.amountDue, 0],
  ]) {
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await (await exportDemoReport(`/reports/export?bookFairId=2&${query}`)).arrayBuffer())
    const sheet = workbook.worksheets[0]
    const row = sheet.getRows(3, sheet.rowCount - 2).find(row => row.getCell(1).value === visa.invoiceNumber)
    assert.equal(row.getCell(7).value, received)
    assert.equal(row.getCell(11).value, refunded)
    assert.equal(row.getCell(12).value, received - refunded)
    assert.equal(workbook.worksheets[1].name, 'بنود الفواتير')
    if (query.startsWith('reportType=DASHBOARD')) {
      const totals = workbook.getWorksheet('الإجماليات')
      assert.equal(totals.getCell('C2').value, 'صافي قيمة فواتير البيع')
      assert.ok(!totals.getRow(2).values.includes('كوبونات مستحقة على المعرض'))
      const guide = workbook.getWorksheet('طريقة الحساب')
      assert.ok(guide.getRow(5).getCell(2).value.includes('حسب تاريخ كل مرتجع'))
    }
  }

  const loadOverview = async filter => {
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await (await exportDemoReport(`/reports/export?bookFairId=2&reportType=DASHBOARD${filter}`)).arrayBuffer())
    return workbook
  }
  const salesByCurrency = workbook => {
    const sheet = workbook.getWorksheet('الإجماليات')
    return Object.fromEntries(sheet.getRows(3, sheet.rowCount - 2).map(row => [row.getCell(1).value, row.getCell(3).value]))
  }
  const full = await loadOverview('')
  const bounded = await loadOverview(`&from=2000-01-01&to=${date}`)
  assert.deepEqual(salesByCurrency(bounded), salesByCurrency(full))
  assert.ok(full.getWorksheet('الإجماليات').getRow(2).values.includes('كوبونات مستحقة على المعرض'))
  assert.ok(full.getWorksheet('طريقة الحساب').getRow(4).getCell(2).value.includes('ناقص قيمة الكتب المرتجعة'))
})

test('library transfers persist and export with their recorded payment methods', async () => {
  const requestPath = '/libraries/1/payments?bookFairId=2&currency=LYD'
  const date = businessToday()
  const methods = ['INSTAPAY', 'VODAFONE_CASH']
  for (const method of methods) {
    const receipt = { requestId: method, amount: 25, paymentMethod: method, currency: 'LYD', paidAt: date }
    assert.equal(api(requestPath, receipt).paymentMethod, method)
    api(requestPath, receipt)
  }
  const rows = get(requestPath).content.filter(payment => methods.includes(payment.requestId))
  assert.deepEqual(rows.map(payment => payment.paymentMethod).sort(), methods)
  const reportRows = get(`/reports/library-payments?bookFairId=2&date=${date}`)
  assert.ok(methods.every(method => reportRows.some(payment => payment.paymentMethod === method)))
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await (await exportDemoReport(`/libraries/1/export?bookFairId=2&currency=LYD&exportType=payments&date=${date}`)).arrayBuffer())
  const sheet = workbook.getWorksheet('دفعات المكتبة')
  const labels = sheet.getRows(3, sheet.rowCount - 2).map(row => row.getCell(3).value)
  assert.ok(labels.includes('إنستاباي') && labels.includes('فودافون كاش'))
})

test('v5 storage upgrade preserves visitor records and creates account receipts exactly once', () => {
  const existing = state(); existing.version = 5; delete existing.entries; delete existing.payments; delete existing.nextEntryId
  existing.invoices[0].notes = 'visitor note'
  saved.set(key, JSON.stringify(existing))
  get('/libraries/fetchAll?bookFairId=2')
  assert.equal(state().invoices.length, existing.invoices.length)
  assert.equal(state().invoices[0].notes, 'visitor note')
  const upgraded = state(), twice = upgradeState(structuredClone(upgraded))
  assert.deepEqual(twice, upgraded)
  assert.equal(state().version, 6)
})
test('a library return separates returned cash and debt reduction; editing date preserves account total', () => {
  const invoice = create(null, {paymentType:'WHOLESALE_CREDIT', libraryName:'Test library', notes:'original'})
  const full = invoice.totalAmountAfterDiscounts
  const receipt = {requestId:'library-pay',amount:full,paymentMethod:'CASH',currency:'LYD',paidAt:businessToday(),notes:'received'}
  api(`/libraries/${invoice.libraryId}/payments?bookFairId=2`, receipt)
  api(`/libraries/${invoice.libraryId}/payments?bookFairId=2`, receipt)
  assert.equal(get(`/libraries/${invoice.libraryId}/payments?bookFairId=2&currency=LYD`).totalElements,1)
  const value = invoice.items[0].returnLineValue / 3
  const request={requestId:'return-one',items:[{itemId:invoice.items[0].id,quantity:1}],refundAmount:0,notes:'returned note'}
  const returned=api(`/invoices/refund?bookFairId=2&invoiceNumber=${invoice.invoiceNumber}`,request)
  assert.equal(returned.notes,'original')
  assert.equal(returned.returnHistory[0].notes,'returned note')
  const statement=get(`/libraries/${invoice.libraryId}/statement?bookFairId=2&currency=LYD`)
  assert.equal(statement.accountSummary.balance,-Math.round(value*100)/100)
  assert.equal(statement.accountSummary.totalRefunded,0)
  assert.ok(statement.entries.content.some(r=>r.entry.entryType==='RETURN'&&r.entry.credit>0))
  const changed=api(`/invoices/${invoice.id}/returns/return-one?bookFairId=2`,{...request,requestId:'edit-one',expectedRevision:0,date:businessToday(),items:[{itemId:invoice.items[0].id,quantity:2}],notes:'edited'},'PUT')
  assert.equal(changed.returnHistory[0].revision,1)
  assert.equal(changed.returnHistory[0].revisions[0].notes,'returned note')
  assert.equal(changed.items[0].returnedQuantity,2)
})
test('coupon single and bulk partial collection reconcile, retries do not double post or touch USD', () => {
  const first=create('COUPON'), second=create('COUPON'), usd=create('COUPON',{currency:'USD'})
  const due=second.totalAmountAfterDiscounts
  const request={requestId:'single',amount:Math.min(5,due),paymentMethod:'VISA',paidAt:businessToday(),notes:'coupon'}
  api(`/invoices/${second.id}/coupon-collections?bookFairId=2`,request)
  api(`/invoices/${second.id}/coupon-collections?bookFairId=2`,request)
  assert.equal(get(`/invoices/${second.id}?bookFairId=2`).couponCollections.length,1)
  assert.equal(get(`/invoices/${first.id}?bookFairId=2`).couponCollections.length,0)
  assert.equal(get(`/invoices/${usd.id}?bookFairId=2`).couponCollections.length,0)
  const receipts=get('/invoices/coupon-collections?bookFairId=2')
  assert.equal(receipts.filter(r=>r.collection.requestId==='single').length,1)
  assert.throws(()=>api(`/invoices/${second.id}/coupon-collections?bookFairId=2`,{...request,amount:due+1,requestId:'excess'}))
  const bulk={...request,requestId:'batch',amount:10}
  const result=api('/invoices/coupon-collections?bookFairId=2&currency=LYD',bulk)
  assert.equal(result.reduce((sum,r)=>sum+r.collection.amount,0),10)
  const before=JSON.stringify(state())
  api('/invoices/coupon-collections?bookFairId=2&currency=LYD',bulk)
  assert.equal(JSON.stringify(state()),before)
})
test('invalid returns roll back stock; partial return and edit only restore their quantities', () => {
  const invoice=create(), item=invoice.items[0]
  const before=state().books.find(b=>b.id===item.bookId).quantity
  assert.throws(()=>api(`/invoices/refund?bookFairId=2&invoiceNumber=${invoice.invoiceNumber}`,{requestId:'invalid',items:[{itemId:item.id,quantity:4}]}))
  assert.equal(state().books.find(b=>b.id===item.bookId).quantity,before)
  const request={requestId:'partial',items:[{itemId:item.id,quantity:1}],notes:'test'}
  api(`/invoices/refund?bookFairId=2&invoiceNumber=${invoice.invoiceNumber}`,request)
  assert.equal(state().books.find(b=>b.id===item.bookId).quantity,before+1)
  api(`/invoices/${invoice.id}/returns/partial?bookFairId=2`,{...request,requestId:'edit',expectedRevision:0,items:[{itemId:item.id,quantity:2}]},'PUT')
  assert.equal(state().books.find(b=>b.id===item.bookId).quantity,before+2)
  assert.throws(()=>api(`/invoices/${invoice.id}/returns/partial?bookFairId=2`,{...request,requestId:'stale',expectedRevision:0},'PUT'))
})
test('invoice report exports list three book lines for a three-book invoice', async () => {
  const books = state().books.filter(book => book.bookFairId === 2 && book.quantity > 10 && book.price > 0).slice(0, 3)
  const invoice = create('CASH', { items: books.map((book, index) => ({ bookId: book.id, quantity: index + 1 })) })
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await (await exportDemoReport('/reports/export?bookFairId=2&reportType=DIRECT_CASH')).arrayBuffer())
  assert.deepEqual(workbook.worksheets.slice(0, 2).map(sheet => sheet.name), ['البيع النقدي', 'بنود الفواتير'])
  const summary = workbook.worksheets[0]
  const lines = workbook.worksheets[1]
  assert.equal(summary.getRows(3, summary.rowCount - 2).filter(row => row.getCell(1).value === invoice.invoiceNumber).length, 1)
  const rows = lines.getRows(3, lines.rowCount - 2).filter(row => row.getCell(1).value === invoice.invoiceNumber)
  assert.equal(rows.length, 3)
  assert.deepEqual(rows.map(row => row.getCell(6).value), books.map(book => String(book.code)))
  assert.deepEqual(rows.map(row => row.getCell(7).value), [1, 2, 3])
  assert.deepEqual(rows.map(row => row.getCell(9).value), books.map((book, index) => book.price * (index + 1)))
  assert.ok(rows.every(row => row.getCell(2).value.toISOString().slice(0, 10) === invoice.businessDate))
})

test('the complete library export includes the selected account data separately from the general export', async () => {
  const library = state().libraries.find(library => library.id === 1 && library.bookFairId === 2)
  const invoice = create(null, { paymentType: 'WHOLESALE_CREDIT', libraryName: library.name })
  const date = businessToday()
  api('/libraries/1/payments?bookFairId=2', { requestId: 'full-workbook-pay', amount: 25, paymentMethod: 'INSTAPAY', paidAt: date, currency: 'LYD' })
  const { default: ExcelJS } = await import('exceljs')
  const libraryWorkbook = new ExcelJS.Workbook()
  await libraryWorkbook.xlsx.load(await (await exportDemoReport(`/libraries/1/export?bookFairId=2&currency=LYD&exportType=account&date=${date}`)).arrayBuffer())
  for (const name of ['كشف الحساب', 'ملخص الفترة', 'فواتير المكتبة', 'بنود الفواتير', 'دفعات المكتبة', 'تفاصيل المرتجعات']) {
    assert.ok(libraryWorkbook.getWorksheet(name), name)
  }
  const invoiceSheet = libraryWorkbook.getWorksheet('فواتير المكتبة')
  const bookSheet = libraryWorkbook.getWorksheet('بنود الفواتير')
  assert.ok(invoiceSheet.getRows(3, invoiceSheet.rowCount - 2).some(row => row.getCell(1).value === invoice.invoiceNumber))
  assert.ok(bookSheet.getRows(3, bookSheet.rowCount - 2).some(row => row.getCell(1).value === invoice.invoiceNumber))
  const payments = libraryWorkbook.getWorksheet('دفعات المكتبة')
  assert.ok(payments.getRows(3, payments.rowCount - 2).some(row => row.getCell(3).value === 'إنستاباي' && row.getCell(5).value === 25))

  const general = new ExcelJS.Workbook()
  await general.xlsx.load(await (await exportDemoReport('/reports/export?bookFairId=2&reportType=DASHBOARD')).arrayBuffer())
  assert.equal(general.getWorksheet('دفعات المكتبة'), undefined)
  assert.ok(!general.worksheets[0].getRows(3, general.worksheets[0].rowCount - 2).some(row => row.getCell(1).value === invoice.invoiceNumber))
})

test('all three library exports and coupon export are real workbooks with filter metadata', async () => {
  const {default:ExcelJS}=await import('exceljs')
  for (const type of ['statement','invoices','payments']) {
    const blob=await exportDemoReport(`/libraries/1/export?bookFairId=2&currency=LYD&exportType=${type}&from=2000-01-01&to=${businessToday()}`)
    const wb=new ExcelJS.Workbook();await wb.xlsx.load(await blob.arrayBuffer())
    assert.equal(wb.getWorksheet('نطاق التصدير').getCell('A3').value,'مكتبة طرابلس')
    assert.equal(wb.getWorksheet('نطاق التصدير').getCell('C3').value,'2000-01-01')
    assert.ok(wb.getWorksheet('ملخص الحساب الكامل'))
    if (type === 'invoices') {
      const [summary, lines] = wb.worksheets
      assert.equal(summary.name, 'فواتير المكتبة')
      assert.equal(lines.name, 'بنود الفواتير')
      const invoiceNumbers = new Set(summary.getRows(3, summary.rowCount - 2).map(row => row.getCell(1).value))
      const lineRows = lines.getRows(3, lines.rowCount - 2)
      const invoices = state().invoices.filter(invoice => invoiceNumbers.has(invoice.invoiceNumber))
      assert.equal(lineRows.length, invoices.reduce((count, invoice) => count + invoice.items.length, 0))
      assert.deepEqual(new Set(lineRows.map(row => row.getCell(1).value)), invoiceNumbers)
    } else {
      assert.equal(wb.getWorksheet('بنود الفواتير'), undefined)
    }
  }
  const wb=new ExcelJS.Workbook(); await wb.xlsx.load(await (await exportDemoReport('/reports/export?bookFairId=2&reportType=COUPONS')).arrayBuffer())
  assert.ok(wb.getWorksheet('تحصيل الكوبونات'))
  assert.ok(wb.getWorksheet('تفاصيل المرتجعات'))
  assert.ok(wb.getWorksheet('طريقة الحساب'))
})

test('invoice stock changes remain scoped to the chosen fair even when catalog IDs overlap', () => {
  const before=state()
  create()
  assert.deepEqual(state().books.filter(b=>b.bookFairId!==2),before.books.filter(b=>b.bookFairId!==2))
})
test('library statement period has a real opening balance and consistent pagination', () => {
  const all=get('/libraries/1/statement?bookFairId=2&currency=LYD&size=100')
  const first=get('/libraries/1/statement?bookFairId=2&currency=LYD&size=1&page=0')
  const second=get('/libraries/1/statement?bookFairId=2&currency=LYD&size=1&page=1')
  assert.equal(first.entries.content[0].balance,all.entries.content[0].balance)
  assert.equal(second.entries.content[0].balance,all.entries.content[1].balance)
  const filtered=get(`/libraries/1/statement?bookFairId=2&currency=LYD&from=${businessToday()}&to=${businessToday()}`)
  assert.equal(filtered.closingBalance,Math.round((filtered.openingBalance+filtered.totalDebit-filtered.totalCredit)*100)/100)
})
test('a return date correction records old-day reversal and new-day postings without changing overall library balance', () => {
  const invoice=create(null,{paymentType:'WHOLESALE_CREDIT',libraryName:'Date library'})
  const data=state();const stored=data.invoices.find(i=>i.id===invoice.id);stored.businessDate='2026-01-01'
  data.libraries.find(l=>l.id===invoice.libraryId).accountOpenedAt='2026-01-01'
  data.entries.find(e=>e.invoiceId===invoice.id).entryDate='2026-01-01';saved.set(key,JSON.stringify(data))
  const request={requestId:'dated-return',items:[{itemId:invoice.items[0].id,quantity:1}],refundAmount:0,notes:'before'}
  api(`/invoices/refund?bookFairId=2&invoiceNumber=${invoice.invoiceNumber}`,request)
  const before=get(`/libraries/${invoice.libraryId}/statement?bookFairId=2&currency=LYD`).closingBalance
  const changed=api(`/invoices/${invoice.id}/returns/dated-return?bookFairId=2`,{...request,requestId:'move-date',expectedRevision:0,date:'2026-01-02'},'PUT')
  const after=get(`/libraries/${invoice.libraryId}/statement?bookFairId=2&currency=LYD`)
  assert.equal(after.closingBalance,before)
  assert.equal(changed.returnHistory[0].date,'2026-01-02')
  assert.equal(changed.returnHistory[0].revisions[0].date,businessToday())
  const oldDay=get(`/libraries/${invoice.libraryId}/statement?bookFairId=2&currency=LYD&from=${businessToday()}&to=${businessToday()}`)
  assert.equal(oldDay.totalDebit,oldDay.totalCredit)
})
