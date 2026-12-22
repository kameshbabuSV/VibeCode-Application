import { AlertTriangle, CheckCircle2, Copy, FileSpreadsheet, Lock } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { formatDate } from '../lib/dates'
import { money } from '../lib/format'
import { categorise, categorySourceLabel, normaliseMerchant, parseStatementCsv, parseStatementPdf, upiCategories, upiCategoryLabel, type ParsedRow, type ParseResult } from '../lib/upi'
import { canSetUpiFor, usualFor } from '../lib/settle'
import { useStore, type UpiImportRow } from '../store/AppStore'
import type { Id, ISODate, ReviewStatus, UpiCategory } from '../types'
import { ErrorText, PrivateField, useMembers } from './forms'
import { PasswordInput } from './PasswordFields'
import { Badge, Button, Field, Input, Modal, MoneyInput, Select, cx } from './ui'

export function CategorySelect({ value, onChange, className, compact }: { value: UpiCategory; onChange: (c: UpiCategory) => void; className?: string; compact?: boolean }) {
  return (
    <Select
      value={value}
      onChange={(e) => onChange(e.target.value as UpiCategory)}
      className={cx(compact && '!py-1 !text-xs', value === 'uncategorized' && 'ring-amber-300', className)}
      aria-label="Category"
    >
      {upiCategories.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </Select>
  )
}

/** Status a row gets when the user saves it from a preview or form. */
function savedStatus(direction: 'debit' | 'credit', category: UpiCategory): ReviewStatus {
  if (direction === 'credit') return 'excluded'
  return category === 'uncategorized' ? 'needs-review' : 'confirmed'
}

// ======================================================================== Import

interface RowState {
  include: boolean
  category: UpiCategory
  /** The user picked the category (vs. accepting the suggestion). */
  changed: boolean
  remember: boolean
  /** Who it was for, when not the payer (goes to Settle up). */
  forUserId?: Id
  /** "What was this for?" — asked when there's no category. */
  note: string
}

export function ImportStatementModal({ onClose }: { onClose: () => void }) {
  const { raw, importUpiTransactions, rememberMerchant } = useStore()
  const members = useMembers()
  const input = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [result, setResult] = useState<ParseResult | null>(null)
  const [state, setState] = useState<Record<string, RowState>>({})
  const [onlyReview, setOnlyReview] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [paidBy, setPaidBy] = useState(raw.currentUserId)
  const [isPrivate, setIsPrivate] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [sourceType, setSourceType] = useState<'csv' | 'pdf'>('csv')
  const [source, setSource] = useState<string>()
  // A password-protected PDF waiting for its password.
  const [locked, setLocked] = useState<{ name: string; bytes: ArrayBuffer } | null>(null)
  const [password, setPassword] = useState('')

  const show = (name: string, parsed: ParseResult, type: 'csv' | 'pdf') => {
    if (parsed.error) return setError(parsed.error)
    if (!parsed.rows.length) return setError('No transactions found in that file.')
    setFileName(name)
    setSourceType(type)
    setResult(parsed)
    setState(Object.fromEntries(parsed.rows.map((r) => [r.key, { include: !r.duplicate, category: r.suggestion.category, changed: false, remember: false, note: '' }])))
  }

  const readPdf = async (name: string, bytes: ArrayBuffer, pdfPassword?: string) => {
    setBusy(true)
    setError('')
    try {
      const { readPdfLines, PdfPasswordError } = await import('../lib/pdfText')
      try {
        const lines = await readPdfLines(bytes, pdfPassword)
        if (!lines.length) return setError("This PDF has no readable text — it's probably a scanned or photographed statement. Download it again from the app or bank, or use a CSV export.")
        const parsed = parseStatementPdf(lines, raw.merchantMappings, raw.upiTransactions)
        setLocked(null)
        setPassword('')
        setSource(parsed.source)
        show(name, parsed, 'pdf')
      } catch (e) {
        if (!(e instanceof PdfPasswordError)) throw e
        setLocked({ name, bytes })
        if (e.incorrect) setError("That password didn't open the file. Try again.")
      }
    } catch {
      setError("Couldn't read that PDF. It may be damaged — try downloading the statement again.")
    } finally {
      setBusy(false)
    }
  }

  const pick = async (file: File) => {
    setError('')
    setLocked(null)
    if (file.size > 5 * 1024 * 1024) return setError('That file is over 5 MB. Export a shorter date range.')
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') return readPdf(file.name, await file.arrayBuffer())
    if (!/\.(csv|txt)$/i.test(file.name)) return setError('Choose a PDF or CSV statement. If you have an Excel file, open it and "Save as" CSV.')
    show(file.name, parseStatementCsv(await file.text(), raw.merchantMappings, raw.upiTransactions), 'csv')
  }

  const rows = result?.rows ?? []
  const set = (key: string, patch: Partial<RowState>) => setState((s) => ({ ...s, [key]: { ...s[key], ...patch } }))
  const needsReview = (r: ParsedRow) => {
    const st = state[r.key]
    return st.include && r.direction === 'debit' && (st.category === 'uncategorized' || (!st.changed && r.suggestion.reviewStatus === 'needs-review' && r.suggestion.source === 'unresolved'))
  }
  const visible = onlyReview ? rows.filter(needsReview) : rows
  const included = rows.filter((r) => state[r.key]?.include)
  const counts = useMemo(
    () => ({
      duplicates: rows.filter((r) => r.duplicate).length,
      credits: rows.filter((r) => r.direction === 'credit').length,
      known: rows.filter((r) => r.suggestion.source === 'default-rule' || r.suggestion.source === 'user-mapping').length,
    }),
    [rows],
  )
  const reviewCount = rows.filter((r) => state[r.key] && needsReview(r)).length

  const shared = members.length > 1 && !isPrivate
  const forOf = (key: string) => state[key]?.forUserId ?? paidBy
  const bulkFor = (userId: Id) => {
    for (const key of selected) if (rows.find((r) => r.key === key)?.direction === 'debit') set(key, { forUserId: userId })
    setSelected(new Set())
  }

  const bulk = (category: UpiCategory) => {
    for (const key of selected) set(key, { category, changed: true })
    setSelected(new Set())
  }

  const save = () => {
    const toSave: UpiImportRow[] = included.map((r) => {
      const st = state[r.key]
      const payer = isPrivate ? raw.currentUserId : paidBy
      return {
        date: r.date,
        time: r.time,
        merchantRaw: r.merchantRaw,
        merchantNormalised: r.merchantNormalised,
        upiReference: r.upiReference,
        accountLabel: r.accountLabel,
        amount: r.amount,
        direction: r.direction,
        category: st.category,
        categorySource: st.changed ? 'manual' : r.suggestion.source,
        categoryReason: st.changed ? undefined : r.suggestion.reason,
        reviewStatus: savedStatus(r.direction, st.category),
        sourceType,
        // Private payments are always the importer's own.
        paidByUserId: isPrivate ? raw.currentUserId : paidBy,
        isPrivate: isPrivate || undefined,
        note: st.note.trim() || undefined,
        forUserId: shared && st.forUserId && st.forUserId !== payer ? st.forUserId : undefined,
      }
    })
    importUpiTransactions(fileName, toSave)
    // Only merchants the user explicitly chose to remember become rules.
    const remembered = new Map<string, UpiCategory>()
    for (const r of included) if (state[r.key].remember && state[r.key].category !== 'uncategorized') remembered.set(r.merchantNormalised, state[r.key].category)
    remembered.forEach((category, key) => rememberMerchant(key, category))
    onClose()
  }

  if (!result)
    return (
      <Modal open onClose={onClose} title="Import UPI statement" description="Upload a PDF or CSV statement from your UPI app or bank. You'll review every row before anything is saved.">
        {locked ? (
          <form
            className="space-y-3 rounded-xl border border-slate-200 p-4"
            onSubmit={(e) => {
              e.preventDefault()
              if (password) void readPdf(locked.name, locked.bytes, password)
            }}
          >
            <div className="flex items-start gap-3">
              <Lock className="mt-0.5 size-5 shrink-0 text-slate-400" />
              <div>
                <p className="font-medium text-slate-800">{locked.name} is password-protected</p>
                <p className="text-sm text-slate-500">
                  Banks often use part of your name, date of birth or customer ID — check the email the statement came with. The password is only used to open the file on this device.
                </p>
              </div>
            </div>
            <Field label="PDF password">
              <PasswordInput value={password} onChange={setPassword} autoComplete="off" autoFocus />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => (setLocked(null), setPassword(''), setError(''))}>
                Choose another file
              </Button>
              <Button type="submit" disabled={!password || busy}>
                {busy ? 'Opening…' : 'Open'}
              </Button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 px-6 py-10 text-center hover:border-brand-400 hover:bg-brand-50/40 disabled:opacity-60"
          >
            <FileSpreadsheet className="size-8 text-slate-400" />
            <span className="font-medium text-slate-800">{busy ? 'Reading statement…' : 'Choose a PDF or CSV file'}</span>
            <span className="text-sm text-slate-500">Google Pay, PhonePe, Paytm and most bank statements</span>
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept=".pdf,application/pdf,.csv,text/csv,.txt"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void pick(f)
          }}
        />
        <ErrorText>{error}</ErrorText>
        <ul className="mt-4 space-y-1.5 text-xs text-slate-500">
          <li>• PDFs are read on this device — the file isn't uploaded anywhere. Scanned or photographed statements can't be read.</li>
          <li>• CSV files need columns for date, description and amount (or debit & credit).</li>
          <li>• Payments you've already imported are spotted and left out.</li>
          <li>• Money received and transfers to yourself aren't counted as spending.</li>
        </ul>
      </Modal>
    )

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Review ${source ? `${source} statement` : fileName}`}
      description="Check the suggested categories, change any that are wrong, then save the rows you want to keep."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!included.length}>
            Save {included.length} payment{included.length === 1 ? '' : 's'}
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap gap-1.5">
        <Badge>{rows.length} rows</Badge>
        <Badge tone="emerald" icon={CheckCircle2}>
          {counts.known} recognised
        </Badge>
        {reviewCount > 0 && (
          <Badge tone="amber" icon={AlertTriangle}>
            {reviewCount} need a category
          </Badge>
        )}
        {counts.duplicates > 0 && (
          <Badge tone="slate" icon={Copy}>
            {counts.duplicates} already imported
          </Badge>
        )}
        {counts.credits > 0 && <Badge tone="sky">{counts.credits} money received (not spending)</Badge>}
        {result.skipped.length > 0 && <Badge tone="rose">{result.skipped.length} lines unreadable</Badge>}
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        {members.length > 1 && !isPrivate && (
          <Field label="Whose statement is this?" className="w-48">
            <Select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? 'Mine' : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <PrivateField checked={isPrivate} onChange={setIsPrivate} what="these payments" className="w-full sm:w-auto" />
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
          <input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} className="size-4 rounded border-slate-300" />
          Only rows that need a category
        </label>
        {selected.size > 0 && (
          <div className="flex items-center gap-2 pb-1 text-sm">
            <span className="text-slate-600">{selected.size} selected →</span>
            <CategorySelect value="uncategorized" onChange={bulk} compact className="w-44" />
            {shared && (
              <Select value="" onChange={(e) => e.target.value && bulkFor(e.target.value)} aria-label="Set For" className="!w-auto !py-1 !text-xs">
                <option value="">Set For…</option>
                {members.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.id === raw.currentUserId ? 'Me' : u.name}
                  </option>
                ))}
              </Select>
            )}
          </div>
        )}
      </div>

      <div className="-mx-5 mt-3 max-h-[50vh] overflow-auto border-y border-slate-100">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
            <tr>
              <th className="w-8 px-3 py-2">
                <input
                  type="checkbox"
                  aria-label="Select all shown"
                  className="size-4 rounded border-slate-300"
                  checked={visible.length > 0 && visible.every((r) => selected.has(r.key))}
                  onChange={(e) => setSelected(e.target.checked ? new Set(visible.map((r) => r.key)) : new Set())}
                />
              </th>
              <th className="px-2 py-2">Save</th>
              <th className="px-2 py-2">Payment</th>
              <th className="px-2 py-2 text-right">Amount</th>
              <th className="px-2 py-2">Category</th>
              {shared && <th className="px-2 py-2">For</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map((r) => {
              const st = state[r.key]
              const ambiguous = r.suggestion.source === 'unresolved'
              const canFor = shared && canSetUpiFor(r)
              const forUser = forOf(r.key)
              const usual = canFor && forUser === paidBy ? usualFor(raw, r.merchantNormalised, paidBy) : undefined
              return (
                <tr key={r.key} className={cx(!st.include && 'bg-slate-50/70 text-slate-400')}>
                  <td className="px-3 py-2 align-top">
                    <input
                      type="checkbox"
                      aria-label="Select row"
                      className="mt-1 size-4 rounded border-slate-300"
                      checked={selected.has(r.key)}
                      onChange={(e) => setSelected((s) => {
                        const n = new Set(s)
                        if (e.target.checked) n.add(r.key)
                        else n.delete(r.key)
                        return n
                      })}
                    />
                  </td>
                  <td className="px-2 py-2 align-top">
                    <input type="checkbox" aria-label="Include when saving" className="mt-1 size-4 rounded border-slate-300 accent-brand-600" checked={st.include} onChange={(e) => set(r.key, { include: e.target.checked })} />
                  </td>
                  <td className="min-w-[12rem] px-2 py-2 align-top">
                    <div className="font-medium text-slate-900">{r.merchantNormalised}</div>
                    <div className="max-w-[18rem] truncate text-xs text-slate-500" title={r.merchantRaw}>
                      {formatDate(r.date)}
                      {r.time ? ` ${r.time}` : ''} · {r.merchantRaw}
                    </div>
                    {r.duplicate && <div className="text-xs text-slate-500">Already imported — left out</div>}
                  </td>
                  <td className={cx('tabular whitespace-nowrap px-2 py-2 text-right align-top font-semibold', r.direction === 'credit' ? 'text-emerald-700' : 'text-slate-900')}>
                    {r.direction === 'credit' ? '+' : ''}
                    {money(r.amount)}
                  </td>
                  <td className="min-w-[11rem] px-2 py-2 align-top">
                    <CategorySelect value={st.category} onChange={(c) => set(r.key, { category: c, changed: true, remember: c !== 'uncategorized' && st.remember })} compact />
                    <div className={cx('mt-1 text-xs', st.changed ? 'text-slate-500' : ambiguous ? 'text-amber-700' : 'text-slate-500')}>
                      {st.changed ? categorySourceLabel.manual : r.suggestion.reason}
                    </div>
                    {st.changed && st.category !== 'uncategorized' && r.direction === 'debit' && (
                      <label className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                        <input type="checkbox" className="size-3.5 rounded border-slate-300" checked={st.remember} onChange={(e) => set(r.key, { remember: e.target.checked })} />
                        Always use for this merchant
                      </label>
                    )}
                    {st.category === 'uncategorized' && (
                      <Input
                        value={st.note}
                        onChange={(e) => set(r.key, { note: e.target.value })}
                        placeholder="What was this for?"
                        aria-label="What was this for?"
                        className="mt-1 !py-1 !text-xs"
                      />
                    )}
                  </td>
                  {shared && (
                    <td className="min-w-[8rem] px-2 py-2 align-top">
                      {canFor && (
                        <>
                          <Select
                            value={forUser}
                            onChange={(e) => set(r.key, { forUserId: e.target.value })}
                            aria-label="For"
                            className={cx('!py-1 !text-xs', forUser !== paidBy && '!bg-sky-50 !text-sky-800 ring-sky-300')}
                          >
                            {members.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.id === raw.currentUserId ? 'Me' : u.name}
                              </option>
                            ))}
                          </Select>
                          {usual && (
                            <button type="button" className="mt-1 text-left text-xs font-medium text-brand-700 hover:underline" onClick={() => set(r.key, { forUserId: usual })}>
                              Usually for {members.find((m) => m.id === usual)?.name ?? 'someone'} — apply
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
            {!visible.length && (
              <tr>
                <td colSpan={shared ? 6 : 5} className="px-5 py-8 text-center text-sm text-slate-500">
                  Nothing needs a category. 🎉
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {result.skipped.length > 0 && (
        <details className="mt-3 text-xs text-slate-500">
          <summary className="cursor-pointer">Lines that couldn't be read ({result.skipped.length})</summary>
          <ul className="mt-1 space-y-0.5">
            {result.skipped.slice(0, 20).map((s) => (
              <li key={s.line}>
                Line {s.line}: {s.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Rows saved without a category stay in <strong>Needs review</strong> and don't count towards totals until you choose one.
        {shared && ' Payments set “For” someone else are added to Settle up.'}
      </p>
    </Modal>
  )
}

// ======================================================================== Manual entry

export function UpiEntryModal({ onClose }: { onClose: () => void }) {
  const { raw, today, addUpiTransaction, rememberMerchant } = useStore()
  const members = useMembers()
  const [date, setDate] = useState<ISODate>(today)
  const [merchant, setMerchant] = useState('')
  const [amount, setAmount] = useState<number | ''>('')
  const [direction, setDirection] = useState<'debit' | 'credit'>('debit')
  const [category, setCategory] = useState<UpiCategory | null>(null)
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [paidBy, setPaidBy] = useState(raw.currentUserId)
  const [isPrivate, setIsPrivate] = useState(false)
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState('')

  const key = merchant.trim() ? normaliseMerchant(merchant) : ''
  const suggestion = key ? categorise({ merchantNormalised: key, merchantRaw: merchant, direction }, raw.merchantMappings) : null
  const chosen = category ?? suggestion?.category ?? 'uncategorized'

  const submit = () => {
    if (!merchant.trim()) return setError('Enter who you paid.')
    if (amount === '' || amount <= 0) return setError('Enter the amount.')
    if (date > today) return setError("The date can't be in the future.")
    addUpiTransaction({
      date,
      merchantRaw: merchant.trim(),
      merchantNormalised: key,
      upiReference: reference.replace(/\D/g, '') || undefined,
      amount,
      direction,
      category: chosen,
      categorySource: category ? 'manual' : (suggestion?.source ?? 'unresolved'),
      categoryReason: category ? undefined : suggestion?.reason,
      reviewStatus: savedStatus(direction, chosen),
      sourceType: 'manual',
      paidByUserId: isPrivate ? raw.currentUserId : paidBy,
      isPrivate: isPrivate || undefined,
      note: note.trim() || undefined,
    })
    if (remember && category && category !== 'uncategorized') rememberMerchant(key, category)
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Add UPI payment"
      description="For a payment that isn't in an imported statement."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit}>Save payment</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Paid to" className="sm:col-span-2" hint={suggestion && !category ? `Suggested: ${upiCategoryLabel[suggestion.category]} — ${suggestion.reason}` : undefined}>
          <Input value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="e.g. Sri Lakshmi Stores or swiggy@icici" autoFocus />
        </Field>
        <Field label="Amount">
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="Date">
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Category">
          <CategorySelect value={chosen} onChange={setCategory} />
        </Field>
        <Field label="Type">
          <Select value={direction} onChange={(e) => setDirection(e.target.value as 'debit' | 'credit')}>
            <option value="debit">Paid (expense)</option>
            <option value="credit">Received (not an expense)</option>
          </Select>
        </Field>
        {members.length > 1 && !isPrivate && (
          <Field label="Paid by">
            <Select value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? 'You' : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="UPI reference (optional)">
          <Input value={reference} onChange={(e) => setReference(e.target.value)} inputMode="numeric" placeholder="12-digit UTR" />
        </Field>
        <Field
          label={chosen === 'uncategorized' ? 'What was this for?' : 'Note (optional)'}
          className="sm:col-span-2"
          hint={chosen === 'uncategorized' ? 'No category yet — a short note helps you sort it later.' : undefined}
        >
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={chosen === 'uncategorized' ? 'e.g. Gift for Amma, school project material' : undefined} />
        </Field>
        <PrivateField checked={isPrivate} onChange={setIsPrivate} what="this payment" className="sm:col-span-2" />
        {category && category !== 'uncategorized' && key && (
          <label className="flex items-center gap-2 text-sm text-slate-700 sm:col-span-2">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-4 rounded border-slate-300" />
            Always suggest {upiCategoryLabel[category]} for “{key}”
          </label>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

/** Small "Remember this merchant?" prompt shown after a category change in the list. */
export function RememberPrompt({ merchantKey, category, onDone }: { merchantKey: string; category: UpiCategory; onDone: () => void }) {
  const { rememberMerchant } = useStore()
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-brand-100 bg-brand-50/60 px-5 py-2.5 text-sm">
      <span className="text-slate-700">
        Always suggest <strong>{upiCategoryLabel[category]}</strong> for <strong>{merchantKey}</strong>?
      </span>
      <span className="flex gap-2">
        <Button
          size="sm"
          onClick={() => {
            rememberMerchant(merchantKey, category)
            onDone()
          }}
        >
          Remember
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Just this once
        </Button>
      </span>
    </div>
  )
}
