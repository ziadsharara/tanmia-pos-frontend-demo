import { formatMoney, getCurrencyName } from '../../utils/currency.js'
import { reportPaymentMethods } from '../../utils/paymentAllocations.js'

const metricsByReport = {
  'reports-coupons': ['sales', 'couponPending', 'collected', 'cashCollected', 'visaCollected', 'returnedValue', 'refunds', 'netCollected'],
  'reports-gifts': ['invoiceValue', 'gifts', 'returnedGifts'],
  'reports-refunds': ['returnedValue', 'returnedGifts', 'refunds'],
}

const metricDetails = {
  invoiceValue: { label: 'قيمة الفواتير (بيع وهدايا)', tone: 'primary' },
  sales: { label: 'قيمة فواتير البيع فقط', tone: 'primary' },
  couponPending: { label: 'كوبونات مستحقة على المعرض', tone: 'warning', description: 'بعد المرتجعات والتحصيلات. تحصيلها من إدارة المعرض يدخل النقدي أو الفيزا في تاريخ استلامه.' },
  collected: { label: 'المحصل فعلياً', tone: 'success' },
  cashCollected: { label: 'إجمالي الدفع النقدي', tone: 'success' },
  visaCollected: { label: 'إجمالي الدفع بالفيزا', tone: 'visa' },
  instapayCollected: { label: 'إجمالي الدفع بإنستاباي', tone: 'primary' },
  vodafoneCollected: { label: 'إجمالي الدفع بفودافون كاش', tone: 'primary' },
  gifts: { label: 'قيمة الهدايا (بدون تحصيل)', tone: 'gift' },
  returnedGifts: { label: 'قيمة الهدايا المرتجعة', tone: 'gift', description: 'قيمة الكتب التي أعيدت من الهدايا، بدون رد مبالغ نقدية.' },
  returnedValue: { label: 'قيمة كتب البيع المرتجعة', tone: 'error' },
  refunds: { label: 'المبالغ المردودة فعلياً', tone: 'error' },
  netCollected: { label: 'صافي التحصيل', tone: 'success' },
}

const headline = ['netCollected', 'collected', 'refunds']
const groups = [
  { label: 'التحصيل حسب طريقة الدفع', metrics: ['cashCollected', 'visaCollected', 'instapayCollected', 'vodafoneCollected'] },
  { label: 'الفواتير والمرتجعات', metrics: ['sales', 'invoiceValue', 'gifts', 'returnedValue', 'returnedGifts'] },
  { label: 'الكوبونات', metrics: ['couponPending'] },
]
const methodLabels = { cashCollected: 'نقدي', visaCollected: 'فيزا', instapayCollected: 'إنستاباي', vodafoneCollected: 'فودافون كاش' }

export function ReportTotals({ totals, localCurrency, reportPage, period }) {
  if (totals.length === 0) return null
  const metrics = reportPaymentMethods[reportPage] ? ['collected', 'refunds', 'netCollected']
    : metricsByReport[reportPage] || ['invoiceValue', 'sales', 'couponPending', 'collected', 'cashCollected', 'visaCollected', 'instapayCollected', 'vodafoneCollected', 'gifts', 'returnedValue', 'returnedGifts', 'refunds', 'netCollected']

  const visible = metric => metrics.includes(metric)
    && (metric !== 'couponPending' || !period)
  const headlineMetrics = headline.filter(visible)
  const detailGroups = groups.map(group => ({ ...group, metrics: group.metrics.filter(visible) })).filter(group => group.metrics.length)

  function renderMetric(metric, currencyTotals, featured = false) {
    const details = metricDetails[metric]
    const tone = metric === 'netCollected' && currencyTotals.netCollected < 0 ? 'error' : details.tone
    const value = currencyTotals[metric]
    const label = reportPage === 'reports-coupons' && metric === 'sales' ? 'قيمة الكوبونات بعد المرتجعات'
      : reportPage === 'reports-dashboard' && metric === 'sales' ? 'صافي قيمة فواتير البيع'
      : methodLabels[metric] || details.label
    return <div key={metric}
      className={`report-total-card report-total-card--${tone} ${featured ? 'report-total-card--featured' : ''} ${value === 0 ? 'report-total-card--zero' : ''}`}>
      <dt>{label}</dt>
      <dd dir="ltr"><strong>{value == null ? '—' : formatMoney(value, currencyTotals.currency, localCurrency)}</strong></dd>
      {details.description && <dd className="report-total-card__description">{details.description}</dd>}
    </div>
  }

  return (
    <section className="report-totals" aria-label="ملخص إجماليات التقرير">
      {totals.map((currencyTotals) => (
        <div className="report-totals__currency" key={currencyTotals.currency}>
          <h3>إجماليات {getCurrencyName(currencyTotals.currency, localCurrency)}</h3>
          {headlineMetrics.length > 0 && <dl className="report-totals__headline">{headlineMetrics.map(metric => renderMetric(metric, currencyTotals, metric === 'netCollected'))}</dl>}
          {detailGroups.length > 0 && <div className="report-totals__details">
            {detailGroups.map(group => <section className="report-totals__group" key={group.label}>
              <h4>{group.label}</h4>
              <dl>{group.metrics.map(metric => renderMetric(metric, currencyTotals))}</dl>
            </section>)}
          </div>}
        </div>
      ))}
    </section>
  )
}
