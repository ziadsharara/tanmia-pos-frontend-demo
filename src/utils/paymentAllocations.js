export const paymentLabels = { CASH: 'نقدي', VISA: 'فيزا', INSTAPAY: 'إنستاباي', VODAFONE_CASH: 'فودافون كاش', COUPON: 'كوبون من المعرض', SPLIT: 'دفع مقسّم' }
export const directMethods = ['CASH', 'VISA', 'INSTAPAY', 'VODAFONE_CASH']
export const paymentOptions = [...directMethods, 'COUPON', 'SPLIT'].map(value => ({ value, label: paymentLabels[value] }))
export const reportPaymentMethods = { 'reports-cash': 'CASH', 'reports-visa': 'VISA', 'reports-instapay': 'INSTAPAY', 'reports-vodafone-cash': 'VODAFONE_CASH' }

export const cents = amount => Math.round(Number(amount || 0) * 100)
export const allocationValues = parts => Object.fromEntries((parts || []).map(({ method, amount }) => [method, String(amount)]))
export const paymentParts = (values = {}) => directMethods.filter(method => cents(values[method]) > 0)
  .map(method => ({ method, amount: cents(values[method]) / 100 }))
export const allocatedCents = values => paymentParts(values).reduce((sum, part) => sum + cents(part.amount), 0)

export function validPaymentParts(values = {}, total, minimumParts) {
  if (total == null || Object.values(values).some(value =>
    value !== '' && !/^(?:\d+|\d*\.\d{1,2}|\d+\.\d{1,2})$/.test(String(value)))) return false
  return paymentParts(values).length >= minimumParts && allocatedCents(values) === cents(total)
}
