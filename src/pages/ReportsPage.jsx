import { CouponCollectionModal } from '../components/invoices/CouponCollectionModal.jsx'
import { fetchCouponReceipts } from '../api/invoices.js'
import { EditInvoiceModal } from '../components/invoices/EditInvoiceModal.jsx'
import { useEffect, useMemo, useState } from 'react'
import { fetchLibraryBalances } from '../api/libraries.js'
import { exportReport, fetchDailyLibraryPayments, fetchReportInvoices, fetchReportRefundInvoices, fetchTopBooks } from '../api/reports.js'
import { ReportMoney } from '../components/invoices/InvoiceBooks.jsx'
import { InvoiceDetailsOverlay } from '../components/invoices/InvoiceDetailsOverlay.jsx'
import { InvoicesTable } from '../components/invoices/InvoicesTable.jsx'
import { ReportTotals } from '../components/reports/ReportTotals.jsx'
import { DashboardOverview } from '../components/reports/DashboardOverview.jsx'
import { AppDropdown } from '../components/ui/AppDropdown.jsx'
import { Icon } from '../components/ui/Icon.jsx'
import { Notice } from '../components/ui/Notice.jsx'
import { Toast } from '../components/ui/Toast.jsx'
import { TablePagination } from '../components/ui/TablePagination.jsx'
import { useInvoiceDetails } from '../hooks/useInvoiceDetails.js'
import { getLocalCurrencySalesReportName } from '../utils/currency.js'
import { toArabicToastMessage } from '../utils/messages.js'
import { paymentLabels, reportPaymentMethods } from '../utils/paymentAllocations.js'
import { calculateReportTotals, isReportDateInPeriod, matchesReportMethod, mergeReportInvoices } from '../utils/reportTotals.js'

const REPORT_PAGE_SIZE = 5
const PAYMENT_PAGE_SIZE = 5
const exportTypes = {
  'reports-dashboard': 'DASHBOARD',
  'reports-daily': 'DAILY',
  'reports-top-books': 'TOP_BOOKS',
  'reports-cash': 'DIRECT_CASH',
  'reports-visa': 'DIRECT_VISA',
  'reports-instapay': 'DIRECT_INSTAPAY',
  'reports-vodafone-cash': 'DIRECT_VODAFONE_CASH',
  'reports-libraries': 'LIBRARIES',
  'reports-gifts': 'GIFTS',
  'reports-refunds': 'REFUNDS',
  'reports-local-currency': 'LOCAL_CURRENCY',
  'reports-dollar': 'DOLLAR',
  'reports-coupons': 'COUPONS',
}

const reportNavigation = [
  ['reports-dashboard', 'نظرة عامة'],
  ['reports-cash', 'فواتير نقدي'],
  ['reports-visa', 'فواتير فيزا'],
  ['reports-vodafone-cash', 'فودافون كاش'],
  ['reports-instapay', 'إنستاباي'],
  ['reports-gifts', 'الهدايا'],
  ['reports-coupons', 'الكوبونات'],
  ['reports-daily', 'يومي'],
  ['reports-top-books', 'أكثر 20 كتابًا مبيعًا'],
  ['reports-libraries', 'المكتبات'],
  ['reports-refunds', 'المرتجعات'],
  ['reports-local-currency', 'العملة المحلية'],
  ['reports-dollar', 'الدولار'],
]

function getToday() {
  const today = new Date()
  const month = String(today.getMonth() + 1).padStart(2, '0')
  const day = String(today.getDate()).padStart(2, '0')
  return `${today.getFullYear()}-${month}-${day}`
}

function getReportDetails(reportPage, localCurrency) {
  const method = reportPaymentMethods[reportPage]
  if (method) {
    return { title: `البيع المباشر · ${paymentLabels[method]}`,
      description: 'التحصيل والرد يخصان طريقة الدفع المختارة.',
      empty: 'مفيش فواتير بيع مباشر بطريقة الدفع دي في المعرض.' }
  }
  const reports = {
    'reports-dashboard': { title: 'لوحة التقارير', description: 'ملخص حركة المبيعات والدفع والمرتجعات في المعرض.', empty: 'مفيش فواتير محفوظة في المعرض ده.' },
    'reports-daily': { title: 'التقارير اليومية', description: 'راجع مبيعات اليوم ودفعات المكتبات والمبالغ المردودة فيه. صافي التحصيل = المحصل فعلياً − المبالغ المرتجعة.', empty: 'مفيش فواتير أو مرتجعات في التاريخ المحدد.' },
    'reports-top-books': { title: 'أكثر 20 كتابًا مبيعًا', description: 'ترتيب الكتب في المعرض حسب صافي النسخ المباعة بعد المرتجعات.', empty: 'مفيش كتب بصافي مبيعات في المعرض ده.' },
    'reports-libraries': { title: 'مبيعات المكتبات', description: 'راجع مبيعات المكتبات ودفعاتها. تفاصيل الحساب والتحصيل في حسابات المكتبات.', empty: 'مفيش فواتير بيع آجل للمكتبات في المعرض ده.' },
    'reports-coupons': { title: 'تقارير الكوبونات', description: 'فواتير الكوبونات والمستحق على إدارة المعرض والتحصيلات والمرتجعات.', empty: 'مفيش فواتير كوبونات في المعرض ده.' },
    'reports-gifts': { title: 'تقارير الهدايا', description: 'راجع فواتير الهدايا وقيمتها بدون احتسابها كإيراد.', empty: 'مفيش فواتير هدايا في المعرض ده.' },
    'reports-refunds': { title: 'تقارير المرتجعات', description: 'راجع الفواتير المرتجعة وقيمة المبالغ المرتجعة.', empty: 'مفيش فواتير مرتجعة في المعرض ده.' },
    'reports-local-currency': { title: getLocalCurrencySalesReportName(localCurrency), description: 'راجع كل المبيعات المسجلة بالعملة المحلية.', empty: 'مفيش فواتير بالعملة المحلية في المعرض ده.' },
    'reports-dollar': { title: 'المبيعات بالدولار', description: 'راجع كل المبيعات المسجلة بالدولار.', empty: 'مفيش فواتير بالدولار في المعرض ده.' },
  }
  return reports[reportPage] || reports['reports-dashboard']
}

function getReportFilters(reportPage, activeBookFair, date) {
  if (reportPage === 'reports-daily') return { date }
  if (reportPaymentMethods[reportPage]) return { paymentType: 'DIRECT', paymentMethod: reportPaymentMethods[reportPage] }
  if (reportPage === 'reports-coupons') return { paymentType: 'DIRECT', paymentMethod: 'COUPON' }
  if (reportPage === 'reports-libraries') return { paymentType: 'WHOLESALE_CREDIT' }
  if (reportPage === 'reports-gifts') return { paymentType: 'GIFT' }
  if (reportPage === 'reports-local-currency') return { currency: activeBookFair.primaryCurrency || activeBookFair.localCurrency?.code }
  if (reportPage === 'reports-dollar') return { currency: 'USD' }
  return {}
}

export function ReportsPage({ reportPage, activeBookFair, localCurrency, dataVersion, onDataChanged }) {
  const [date, setDate] = useState(getToday)
  const [draftPeriod, setDraftPeriod] = useState({ from: '', to: '' })
  const [dashboardPeriod, setDashboardPeriod] = useState(null)
  const period = reportPage === 'reports-dashboard' ? dashboardPeriod : null
  const invalidPeriod = draftPeriod.from && draftPeriod.to && draftPeriod.from > draftPeriod.to
  const [page, setPage] = useState(0)
  const [paymentPage, setPaymentPage] = useState(0)
  const [refreshKey, setRefreshKey] = useState(0)
  const [state, setState] = useState({ status: 'loading', data: null })
  const [toast, setToast] = useState(null)
  const [exporting, setExporting] = useState(false)
  const [couponsOpen, setCouponsOpen] = useState(false)
  const [couponInvoiceId, setCouponInvoiceId] = useState(null)
  const [editingInvoiceId, setEditingInvoiceId] = useState(null)
  const { detail, openInvoice, closeInvoice } = useInvoiceDetails(activeBookFair?.id)
  const report = getReportDetails(reportPage, localCurrency)
  const topBooksMode = reportPage === 'reports-top-books'
  const navigation = reportNavigation.map(([value, label]) => ({
    value, label: value === 'reports-local-currency' ? localCurrency?.nameAr || label : label,
  }))
  const selectReport = (route) => { window.location.hash = route }

  useEffect(() => {
    setPage(0)
    setEditingInvoiceId(null)
    setCouponsOpen(false)
    setPaymentPage(0)
    setToast(null)
    closeInvoice()
  }, [activeBookFair?.id, reportPage, date, period])

  useEffect(() => {
    if (!reportPage || !activeBookFair?.id || (reportPage === 'reports-daily' && !date)) {
      setState({ status: 'idle', data: null })
      return undefined
    }

    const controller = new AbortController()
    const filters = getReportFilters(reportPage, activeBookFair, date)
    setState({ status: 'loading', data: null })
    const includesAccounts = ['reports-dashboard', 'reports-daily', 'reports-libraries', 'reports-local-currency', 'reports-dollar'].includes(reportPage)
    const reportRequest = reportPage === 'reports-top-books'
      ? fetchTopBooks({ bookFairId: activeBookFair.id, signal: controller.signal }).then(response => ({ topBooks: response.data || [] }))
      : loadInvoiceReport()

    function loadInvoiceReport() {
      const invoiceRequest = reportPage === 'reports-refunds'
        ? fetchReportRefundInvoices({ bookFairId: activeBookFair.id, signal: controller.signal })
        : period ? fetchReportInvoices({ bookFairId: activeBookFair.id, ...period, signal: controller.signal }).then(response => response.data || [])
        : Promise.all([
            fetchReportInvoices({ bookFairId: activeBookFair.id, ...filters, signal: controller.signal }).then(response => response.data || []),
            fetchReportRefundInvoices({ bookFairId: activeBookFair.id, signal: controller.signal }),
          ]).then(([sales, refunds]) => mergeReportInvoices(sales, refunds, filters))
      return Promise.all([
        invoiceRequest,
        !['reports-libraries', 'reports-gifts', 'reports-refunds'].includes(reportPage)
          ? fetchCouponReceipts({ bookFairId: activeBookFair.id, date: reportPage === 'reports-daily' ? date : undefined, signal: controller.signal }).then(response => response.data || []) : [],
        includesAccounts ? fetchDailyLibraryPayments({ bookFairId: activeBookFair.id,
          date: reportPage === 'reports-daily' ? date : undefined, signal: controller.signal }).then(response => response.data || []) : [],
        includesAccounts && reportPage !== 'reports-daily' && !period
          ? fetchLibraryBalances({ bookFairId: activeBookFair.id, signal: controller.signal }).then(response => response.data || []) : null,
      ]).then(([invoices, couponReceipts, payments, balances]) => ({
        couponReceipts: couponReceipts.filter(receipt => isReportDateInPeriod((receipt.collection || receipt).paidAt, period)),
        invoices,
        payments: payments.filter(payment => (!filters.currency || payment.currency === filters.currency) && isReportDateInPeriod(payment.paidAt, period)),
        balances: filters.currency && balances ? balances.filter(balance => balance.currency === filters.currency) : balances,
      }))
    }

    reportRequest
      .then((data) => setState({ status: 'ready', data }))
      .catch((error) => {
        if (error.name === 'AbortError') return
        setState({ status: 'error', data: null })
        setToast({ tone: 'error', message: toArabicToastMessage(error.message, 'تعذر تحميل بيانات التقرير. حاول تاني.') })
      })

    return () => controller.abort()
  }, [activeBookFair?.id, activeBookFair?.primaryCurrency, reportPage, date, period, refreshKey, dataVersion])

  const dailyPayments = useMemo(() => {
    if (state.status !== 'ready') return []
    return [...(state.data?.payments || [])].sort((first, second) =>
      String(second.paidAt || '').localeCompare(String(first.paidAt || ''))
      || Number(second.id || 0) - Number(first.id || 0))
  }, [state])
  const paymentTotalPages = Math.ceil(dailyPayments.length / PAYMENT_PAGE_SIZE)
  const currentPaymentPage = Math.min(paymentPage, Math.max(0, paymentTotalPages - 1))
  const visiblePayments = dailyPayments.slice(currentPaymentPage * PAYMENT_PAGE_SIZE, (currentPaymentPage + 1) * PAYMENT_PAGE_SIZE)
  const accountBalances = state.status === 'ready' ? state.data?.balances : null
  const invoices = useMemo(() => {
    const data = Array.isArray(state.data) ? state.data : state.data?.invoices
    if (!Array.isArray(data)) return []
    const paymentMethod = reportPaymentMethods[reportPage]
    const matchingInvoices = paymentMethod
      ? data.filter(invoice => invoice.paymentType === 'DIRECT' && matchesReportMethod(invoice, paymentMethod))
      : data
    return [...matchingInvoices].sort((first, second) => {
      const dateField = reportPage === 'reports-refunds' ? 'refundAt' : 'businessDate'
      const dateOrder = String(second[dateField] || '').localeCompare(String(first[dateField] || ''))
      return dateOrder || Number(second.id || 0) - Number(first.id || 0)
    })
  }, [state.data, reportPage])
  const topBooks = state.data?.topBooks || []
  const rowCount = topBooksMode ? topBooks.length : invoices.length
  const totalPages = Math.ceil(invoices.length / REPORT_PAGE_SIZE)
  const couponReceipts = useMemo(() => (state.data?.couponReceipts || []).filter(receipt =>
    (!['reports-local-currency', 'reports-dollar'].includes(reportPage) || receipt.currency === (reportPage === 'reports-dollar' ? 'USD' : activeBookFair?.primaryCurrency))
    && (!reportPaymentMethods[reportPage] || receipt.collection.paymentMethod === reportPaymentMethods[reportPage])), [state.data, reportPage, activeBookFair?.primaryCurrency])
  const reportTotals = useMemo(() => calculateReportTotals(invoices, dailyPayments, accountBalances, { daily: reportPage === 'reports-daily', date, period, couponReceipts, paymentMethod: reportPaymentMethods[reportPage] || null }), [invoices, dailyPayments, accountBalances, reportPage, date, period, couponReceipts])
  const visibleInvoices = invoices.slice(page * REPORT_PAGE_SIZE, (page + 1) * REPORT_PAGE_SIZE)
  const pageData = {
    number: page,
    size: REPORT_PAGE_SIZE,
    totalPages,
    totalElements: invoices.length,
    last: page + 1 >= totalPages,
  }

  useEffect(() => {
    if (totalPages > 0 && page >= totalPages) setPage(totalPages - 1)
  }, [page, totalPages])

  const handleOpenInvoice = async (invoiceId) => {
    const error = await openInvoice(invoiceId)
    if (error) {
      setToast({ tone: 'error', message: toArabicToastMessage(error instanceof Error ? error.message : '', 'تعذر فتح تفاصيل الفاتورة. حاول تاني.') })
    }
  }

  const handleExport = async () => {
    if (exporting || !activeBookFair?.id) return
    setExporting(true)
    try {
      const file = await exportReport({
        bookFairId: activeBookFair.id,
        reportType: exportTypes[reportPage],
        date: reportPage === 'reports-daily' ? date : undefined,
        ...period,
        currency: reportPage === 'reports-local-currency'
          ? activeBookFair.primaryCurrency || activeBookFair.localCurrency?.code
          : undefined,
      })
      const downloadUrl = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = downloadUrl
      const exportDate = period ? `${period.from}_${period.to}` : getToday()
      link.download = `${report.title}-${activeBookFair.name}-${exportDate}.xlsx`.replace(/[\\/:*?"<>|]/g, '-')
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0)
      setToast({ tone: 'success', message: 'تم تصدير التقرير إلى Excel بنجاح.' })
    } catch (error) {
      setToast({ tone: 'error', message: toArabicToastMessage(error instanceof Error ? error.message : '', 'تعذر تصدير التقرير. حاول تاني.') })
    } finally {
      setExporting(false)
    }
  }

  if (!activeBookFair) {
    return <div className="page"><section className="page-heading"><div><h1>{report.title}</h1><p>{report.description}</p></div><div className="page-heading__icon"><Icon name="reports" size={28} /></div></section><Notice tone="info" title="اختار معرض أولاً">كل تقرير مرتبط ببيانات معرض محدد.</Notice><a className="button button--primary empty-state-action" href="#settings"><Icon name="settings" size={18} />فتح إعدادات المعرض</a></div>
  }

  return (
    <div className="page reports-page">
      {toast && <Toast tone={toast.tone} message={toast.message} onClose={() => setToast(null)} />}
      <section className="page-heading"><div><h1>{report.title}</h1><p>{report.description}</p></div><div className="page-heading__actions">{reportPage === 'reports-coupons' && <button className="button button--secondary" type="button" onClick={() => { setCouponInvoiceId(null); setCouponsOpen(true) }}>تحصيل كوبونات المعرض</button>}{reportPage === 'reports-libraries' ? <a className="button button--primary" href="#libraries"><Icon name="download" size={18} />تصدير حسابات المكتبات</a> : <button className="button button--primary" type="button" disabled={exporting} onClick={handleExport}>{exporting ? <span className="spinner" /> : <Icon name="download" size={18} />}{exporting ? 'جاري التصدير…' : 'تصدير Excel'}</button>}<div className="page-heading__icon"><Icon name="reports" size={28} /></div></div></section>

      <nav className="report-switcher" aria-label="أنواع التقارير">
        <div className="report-switcher__select">
          <span>نوع التقرير</span>
          <AppDropdown ariaLabel="نوع التقرير" value={reportPage || 'reports-dashboard'} options={navigation} onChange={selectReport} />
        </div>
        {reportPage === 'reports-dashboard' && <div className="overview-period" aria-label="فترة التقرير">
        <form onSubmit={event => {
          event.preventDefault()
          if (draftPeriod.from && draftPeriod.to && !invalidPeriod) setDashboardPeriod(draftPeriod)
        }}>
          <label className="form-field"><span>من تاريخ</span><input type="date" dir="ltr" value={draftPeriod.from} onChange={event => setDraftPeriod({ ...draftPeriod, from: event.target.value })} required /></label>
          <label className="form-field"><span>إلى تاريخ</span><input type="date" dir="ltr" value={draftPeriod.to} onChange={event => setDraftPeriod({ ...draftPeriod, to: event.target.value })} required /></label>
          <button type="submit" className="button button--primary" disabled={!draftPeriod.from || !draftPeriod.to || Boolean(invalidPeriod)}>عرض الفترة</button>
          {period && <button type="button" className="button button--secondary" onClick={() => {
            setDraftPeriod({ from: '', to: '' })
            setDashboardPeriod(null)
          }}>كل أيام المعرض</button>}
        </form>
        {invalidPeriod && <p role="alert" className="form-error">تاريخ البداية لازم يكون قبل تاريخ النهاية أو نفس اليوم.</p>}
        <span className="overview-period__scope" role="status">{period ? <><bdi>{period.from}</bdi> إلى <bdi>{period.to}</bdi></> : 'كل أيام المعرض'}</span>
        </div>}
      </nav>

      {reportPage === 'reports-daily' && <section className="panel report-filters"><label className="form-field"><span>تاريخ التقرير</span><input name="report-date" autoComplete="off" type="date" dir="ltr" value={date} onChange={(event) => { setDate(event.target.value); setPage(0) }} /></label></section>}

      {state.status === 'ready' && (reportTotals.length > 0) && <ReportTotals totals={reportTotals} localCurrency={localCurrency} reportPage={reportPage} period={period} />}
      {reportPage === 'reports-dashboard' && state.status === 'ready' && invoices.length > 0 && <DashboardOverview invoices={invoices} period={period} />}

      {state.status === 'ready' && dailyPayments.length > 0 && (
        <section className="panel catalog-panel">
          <div className="catalog-toolbar"><div><h2>{reportPage === 'reports-daily' ? `دفعات المكتبات المحصلة يوم ${date}` : 'دفعات حسابات المكتبات'}</h2><p>دفعات مستقلة عن الفواتير.</p></div><div className="catalog-toolbar__actions report-payments-actions"><a className="button button--secondary" href="#libraries"><Icon name="books" size={17} />فتح حسابات المكتبات</a><div className="catalog-count"><span>الدفعات</span><strong>{dailyPayments.length}</strong></div></div></div>
          <TablePagination page={currentPaymentPage} totalPages={paymentTotalPages} onPrevious={() => setPaymentPage(currentPaymentPage - 1)} onNext={() => setPaymentPage(currentPaymentPage + 1)} ariaLabel="صفحات دفعات حسابات المكتبات" />
          <div className="table-wrap history-table-wrap"><table className="history-table"><thead><tr><th>رقم الدفعة</th><th>المكتبة</th><th>تاريخ الدفع</th><th>طريقة الدفع</th><th>المبلغ المحصل</th><th>مرجع تاريخي</th></tr></thead><tbody>{visiblePayments.map((payment) => <tr key={payment.id}><td data-label="رقم الدفعة"><bdi>#{payment.id}</bdi></td><td data-label="المكتبة">{payment.libraryName}</td><td data-label="تاريخ الدفع"><bdi>{payment.paidAt}</bdi></td><td data-label="طريقة الدفع">{(paymentLabels[payment.paymentMethod] || '—')}</td><td data-label="المبلغ المحصل"><ReportMoney tone={payment.paymentMethod === 'VISA' ? 'visa' : 'received'} value={payment.amount} currency={payment.currency} localCurrency={localCurrency} /></td><td data-label="مرجع تاريخي">{payment.invoiceId ? <button className="button button--table" type="button" disabled={detail.status === 'loading'} onClick={() => handleOpenInvoice(payment.invoiceId)}>فاتورة <bdi>{payment.invoiceNumber || "غير متاح"}</bdi></button> : 'على الحساب'}</td></tr>)}</tbody></table></div>
        </section>
      )}

      <section className="panel catalog-panel">
        <div className="catalog-toolbar"><div><h2>{topBooksMode ? activeBookFair.name : report.title}</h2>{!topBooksMode && <p>{activeBookFair.name}</p>}</div><div className="catalog-count"><Icon name="invoice" size={17} /><span>{topBooksMode ? 'الكتب' : 'الإجمالي'}</span><strong>{rowCount}</strong></div></div>
        {state.status === 'loading' && <div className="catalog-state"><span className="spinner spinner--large" /><strong>جاري تحميل التقرير...</strong></div>}
        {state.status === 'error' && <div className="catalog-state"><span className="catalog-state__icon"><Icon name="reports" size={28} /></span><strong>تعذر تحميل التقرير</strong><p>حاول تحميل البيانات مرة تانية.</p><button className="button button--secondary" type="button" onClick={() => setRefreshKey((current) => current + 1)}>حاول تاني</button></div>}
        {state.status === 'ready' && rowCount === 0 && <div className="catalog-state"><span className="catalog-state__icon"><Icon name="reports" size={28} /></span><strong>{report.empty}</strong></div>}
        {state.status === 'ready' && topBooksMode && topBooks.length > 0 && (
          <div className="table-wrap history-table-wrap">
            <table className="history-table top-books-table" aria-label="ترتيب أكثر الكتب مبيعًا">
              <thead><tr><th scope="col">الترتيب</th><th scope="col">الكتاب</th><th scope="col">الكود</th>
                <th scope="col">النسخ المباعة</th><th scope="col">النسخ المرتجعة</th><th scope="col">صافي النسخ المباعة</th></tr></thead>
              <tbody>{topBooks.map((book, index) => <tr key={book.bookId}>
                <td data-label="الترتيب">{index + 1}</td>
                <td data-label="الكتاب"><strong>{book.bookName}</strong></td>
                <td data-label="الكود"><bdi>{book.bookCode}</bdi></td>
                <td data-label="النسخ المباعة">{book.soldQuantity}</td>
                <td data-label="النسخ المرتجعة" className={book.returnedQuantity > 0 ? 'money--refund' : undefined}>{book.returnedQuantity}</td>
                <td data-label="صافي النسخ المباعة"><strong className="money--received">{book.netQuantity}</strong></td>
              </tr>)}</tbody>
            </table>
          </div>
        )}
        {state.status === 'ready' && !topBooksMode && invoices.length > 0 && <InvoicesTable onCollectCoupon={reportPage === 'reports-coupons' ? id => { setCouponInvoiceId(id); setCouponsOpen(true) } : undefined} invoices={visibleInvoices} pageData={pageData} loading={false} detailLoading={detail.status === 'loading'} editingInvoiceId={editingInvoiceId} onEditInvoice={setEditingInvoiceId} localCurrency={localCurrency} showBooks showBookAmounts dailyReport={reportPage === 'reports-daily'} reportDate={date} reportPeriod={period} reportMethod={reportPaymentMethods[reportPage]} dateField={reportPage === 'reports-refunds' ? 'refundAt' : 'businessDate'} dateLabel={reportPage === 'reports-refunds' ? 'تاريخ المرتجع' : 'التاريخ'} onOpenInvoice={handleOpenInvoice} onPreviousPage={() => setPage((current) => current - 1)} onNextPage={() => setPage((current) => current + 1)} />}
      </section>

      {editingInvoiceId != null && <EditInvoiceModal invoiceId={editingInvoiceId} bookFairId={activeBookFair.id} localCurrency={localCurrency} onClose={() => setEditingInvoiceId(null)} onSaved={() => { setEditingInvoiceId(null); closeInvoice(); setRefreshKey((current) => current + 1); onDataChanged(); setToast({ tone: 'success', message: 'تم تعديل الفاتورة وتحديث التقرير.' }) }} />}
      {couponReceipts.length > 0 && (
        <section className="panel coupon-receipts" aria-labelledby="coupon-receipts-heading">
          <header className="coupon-receipts__heading">
            <h2 id="coupon-receipts-heading">تحصيل الكوبونات من إدارة المعرض</h2>
            <p>الدفعات دي محسوبة بالفعل ضمن إجمالي التحصيل.</p>
          </header>
          <div className="table-wrap">
            <table className="history-table coupon-receipts__table" aria-labelledby="coupon-receipts-heading">
              <thead><tr><th scope="col">رقم الفاتورة</th><th scope="col">تاريخ التحصيل</th>
                <th scope="col">طريقة التحصيل</th><th scope="col">المبلغ المحصّل</th></tr></thead>
              <tbody>{couponReceipts.map(receipt => {
                const collection = receipt.collection
                return <tr key={`${receipt.invoiceId}-${collection.requestId}`}>
                  <td data-label="رقم الفاتورة">
                    <button className="button button--table coupon-receipts__invoice" type="button" onClick={() => handleOpenInvoice(receipt.invoiceId)}>
                      <bdi dir="ltr">{receipt.invoiceNumber}</bdi>
                    </button>
                  </td>
                  <td data-label="تاريخ التحصيل"><bdi className="coupon-receipts__date" dir="ltr">{collection.paidAt}</bdi></td>
                  <td data-label="طريقة التحصيل">{paymentLabels[collection.paymentMethod] || collection.paymentMethod}</td>
                  <td data-label="المبلغ المحصّل"><ReportMoney tone={collection.paymentMethod === 'VISA' ? 'visa' : 'received'}
                    value={collection.amount} currency={receipt.currency} localCurrency={localCurrency} /></td>
                </tr>
              })}</tbody>
            </table>
          </div>
        </section>
      )}
      {couponsOpen && <CouponCollectionModal invoiceId={couponInvoiceId} bookFairId={activeBookFair.id} localCurrency={localCurrency} onClose={() => setCouponsOpen(false)} onSaved={() => { setCouponsOpen(false); setRefreshKey(k => k + 1); onDataChanged?.() }} />}
      <InvoiceDetailsOverlay detail={detail} localCurrency={localCurrency} exhibitionName={activeBookFair.name} onClose={closeInvoice} />
    </div>
  )
}
