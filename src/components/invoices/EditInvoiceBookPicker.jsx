import { useEffect, useId, useState } from 'react'
import { fetchBooks } from '../../api/books.js'
import { Icon } from '../ui/Icon.jsx'
import { TablePagination } from '../ui/TablePagination.jsx'

const PAGE_SIZE = 8

export function EditInvoiceBookPicker({ bookFairId, originalQuantities, cart, disabled, onAdd }) {
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [result, setResult] = useState(null)
  const [scanMessage, setScanMessage] = useState('')
  const term = search.trim()
  const current = result?.term === term && result?.page === page ? result : null

  useEffect(() => {
    if (!open) return undefined
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      fetchBooks({ bookFairId, search: term, page, size: PAGE_SIZE, signal: controller.signal })
        .then(({ data }) => {
          if (!controller.signal.aborted) setResult({ term, page, data })
        })
        .catch(error => {
          if (!controller.signal.aborted) setResult({ term, page, error: error.message })
        })
    }, term ? 150 : 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [open, bookFairId, term, page])

  function remainingStock(book) {
    const inCart = cart.find(line => line.book.id === book.id)?.quantity || 0
    return Math.max(0, Number(book.quantity) + Number(originalQuantities[book.id] || 0) - Number(inCart))
  }

  function add(book) {
    if (disabled || remainingStock(book) === 0) return false
    onAdd(book)
    setScanMessage(`تمت إضافة ${book.name}`)
    return true
  }

  function changeSearch(value) {
    setSearch(value)
    setPage(0)
    setScanMessage('')
  }

  async function handleScan(event) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    const input = event.currentTarget
    const code = input.value.trim()
    if (!code || disabled || event.repeat) return
    try {
      const data = current?.data?.totalElements === 1 ? current.data
        : (await fetchBooks({ bookFairId, search: code, page: 0, size: 25 })).data
      if (!input.isConnected || input.disabled || input.value.trim() !== code) return
      const book = data.content.find(item => String(item.code).toLowerCase() === code.toLowerCase())
        || (data.totalElements === 1 ? data.content[0] : null)
      if (!book) setScanMessage('اختار كتاب من النتائج أو امسح الكود بالكامل.')
      else if (add(book)) {
        setSearch('')
        setPage(0)
      } else setScanMessage('الكمية المتاحة من الكتاب مضافة بالفعل.')
    } catch {
      if (input.isConnected && input.value.trim() === code) setScanMessage('تعذر البحث عن الكتاب. حاول تاني.')
    }
  }

  return <section className="edit-invoice-book-picker" aria-label="إضافة الكتب للفاتورة">
    <button type="button" className="button button--secondary" aria-expanded={open} aria-controls={open ? listId : undefined}
      disabled={disabled} onClick={() => setOpen(value => !value)}>
      <Icon name={open ? 'close' : 'add'} size={17} />
      {open ? 'إغلاق اختيار الكتب' : 'إضافة كتاب'}
    </button>
    {open && <div id={listId} className="edit-invoice-book-picker__panel">
      <div className="book-lookup">
        <Icon name="search" size={19} /><input autoFocus type="search" value={search} disabled={disabled}
          aria-label="البحث عن كتاب لإضافته" placeholder="اسم الكتاب أو الكود" onChange={event => changeSearch(event.target.value)}
          onKeyDown={handleScan} />
      </div>
      <p className="edit-invoice-book-picker__hint">اختار «إضافة» جنب الكتاب، أو امسح الكود واضغط Enter.</p>
      {scanMessage && <p className="edit-invoice-book-picker__hint" role="status">{scanMessage}</p>}
      {!current && <p className="edit-invoice-book-picker__hint" role="status">جاري تحميل الكتب…</p>}
      {current?.error && <p className="edit-invoice-book-picker__hint" role="alert">تعذر تحميل الكتب. غيّر البحث وحاول تاني.</p>}
      {current?.data && (current.data.content.length ? <>
        <ul className="edit-invoice-book-picker__list">
          {current.data.content.map(book => {
            const available = remainingStock(book)
            return <li key={book.id}>
              <div><strong>{book.name}</strong><small>{book.author} · <bdi dir="ltr">{book.code}</bdi></small></div>
              <small>{available ? `متاح ${available}` : 'نفد المتاح'}</small>
              <button type="button" className="button button--table" aria-label={`إضافة ${book.name}`}
                disabled={disabled || !available} onClick={() => add(book)}>إضافة</button>
            </li>
          })}
        </ul>
        {current.data.totalPages > 1 && <TablePagination page={page} totalPages={current.data.totalPages}
          hasNext={current.data.hasNext} loading={disabled} ariaLabel="صفحات الكتب"
          onPrevious={() => setPage(value => value - 1)} onNext={() => setPage(value => value + 1)} />}
      </> : <p className="edit-invoice-book-picker__hint">{term ? 'مفيش كتب مطابقة.' : 'مفيش كتب مسجلة في المعرض.'}</p>)}
    </div>}
  </section>
}
