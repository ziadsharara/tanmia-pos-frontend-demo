import { formatMoney } from '../../utils/currency.js'
import { allocatedCents, cents, directMethods, paymentLabels } from '../../utils/paymentAllocations.js'

export function RefundMethodField({ value, onChange, disabled }) {
  return <label className="form-field refund-method-field">
    <span>طريقة رد الفلوس</span>
    <select value={directMethods.includes(value) ? value : ''} disabled={disabled} onChange={event => onChange(event.target.value)}>
      <option value="" disabled>اختار طريقة الرد</option>
      {directMethods.map(method => <option key={method} value={method}>{paymentLabels[method]}</option>)}
    </select>
  </label>
}

export function PaymentAllocationFields({ amounts = {}, onChange, total, currency, localCurrency, refund = false, disabled }) {
  const remaining = cents(total) - allocatedCents(amounts)
  const status = remaining === 0 ? 'balanced' : remaining < 0 ? 'excess' : 'remaining'
  return <fieldset className="payment-allocation" disabled={disabled}>
    <legend>{refund ? 'المبلغ المردود بكل طريقة' : 'توزيع المبلغ على طرق الدفع'}</legend>
    <div className="payment-allocation__fields">
      {directMethods.map(method => <label className="form-field" key={method}>
        <span>{paymentLabels[method]}</span>
        <input type="number" inputMode="decimal" step="0.01" min="0"
          dir="ltr" placeholder="0.00" value={amounts[method] ?? ''}
          onChange={event => onChange({ ...amounts, [method]: event.target.value })} />
      </label>)}
    </div>
    {total != null && <div role="status" className="payment-allocation__status" data-state={status}>
      <span>{remaining === 0 ? 'المبلغ موزّع بالكامل' : remaining < 0 ? 'المبلغ الزائد' : 'المتبقي للتوزيع'}</span>
      <strong dir="ltr">{formatMoney(remaining === 0 ? total : Math.abs(remaining) / 100, currency, localCurrency)}</strong>
    </div>}
  </fieldset>
}
