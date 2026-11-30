import { isReportDateInPeriod } from './reportTotals.js'

export function invoiceActivity(invoices, period = null) {
  const counts = new Map()
  for (const invoice of invoices) {
    const date = invoice.businessDate
    if (!date || !isReportDateInPeriod(date, period)) continue
    counts.set(date, (counts.get(date) || 0) + 1)
  }
  if (counts.size === 0) return []

  const dates = [...counts.keys()].sort()
  const first = new Date(`${period?.from || dates[0]}T00:00:00Z`)
  const last = new Date(`${period?.to || dates.at(-1)}T00:00:00Z`)
  const days = []
  for (const date = first; date <= last; date.setUTCDate(date.getUTCDate() + 1)) {
    const key = date.toISOString().slice(0, 10)
    days.push({ date: key, count: counts.get(key) || 0 })
  }
  return days
}
