import { formatMoney } from '../../utils/currency.js'
import { allocatedCents, cents, directMethods, paymentLabels } from '../../utils/paymentAllocations.js'

export function PaymentAllocationFields({ amounts = {}, onChange, total, currency, localCurrency, limits, disabled }) {
  const remaining = cents(total) - allocatedCents(amounts)
  const methods = limits ? directMethods.filter(method => Object.hasOwn(limits, method)) : directMethods
  return <fieldset className="payment-allocation" disabled={disabled}>
    <legend>{limits ? 'المبلغ المردود بكل طريقة' : 'توزيع المبلغ على طرق الدفع'}</legend>
    <div className="payment-allocation__fields">
      {methods.map(method => <label className="form-field" key={method}>
        <span>{paymentLabels[method]}</span>
        <input type="number" inputMode="decimal" step="0.01" min="0" max={limits?.[method]}
          dir="ltr" placeholder="0.00" value={amounts[method] ?? ''}
          onChange={event => onChange({ ...amounts, [method]: event.target.value })} />
        {limits && <small>المتاح للرد {formatMoney(limits[method], currency, localCurrency)}</small>}
      </label>)}
    </div>
    {total != null && <small role="status" className={remaining < 0 ? 'money--refund' : undefined}>
      {remaining === 0 ? 'المبلغ موزّع بالكامل' : `${remaining < 0 ? 'المبلغ الزائد' : 'المتبقي للتوزيع'} ${formatMoney(Math.abs(remaining) / 100, currency, localCurrency)}`}
    </small>}
  </fieldset>
}
