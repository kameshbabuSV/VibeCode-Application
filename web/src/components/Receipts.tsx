import { ExternalLink, FileText, Loader2, Paperclip, RefreshCw, Trash2, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { apiAvailable } from '../lib/api'
import { deleteReceipt, formatBytes, openReceipt, receiptProblem, RECEIPT_TYPES, uploadReceipt } from '../lib/receipts'
import { useStore } from '../store/AppStore'
import type { Payment, ReceiptFile } from '../types'
import { RowMenu } from './RowMenu'
import { cx, useConfirm } from './ui'

/**
 * Optional receipt picker for payment forms. The file is only uploaded when the form is
 * submitted (see `uploadIfPicked`), so cancelling a form never leaves stray files behind.
 */
export function ReceiptPicker({ file, onChange, className }: { file: File | null; onChange: (f: File | null) => void; className?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')

  if (!apiAvailable)
    return (
      <div className={cx('rounded-lg border border-dashed border-slate-200 px-3 py-2.5 text-xs text-slate-500', className)}>
        Receipts need a Supabase sign-in (not available in the offline demo).
      </div>
    )

  return (
    <div className={className}>
      <span className="mb-1 block text-sm font-medium text-slate-700">Receipt (optional)</span>
      {file ? (
        <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm ring-1 ring-inset ring-slate-200">
          <FileText className="size-4 shrink-0 text-slate-400" />
          <span className="min-w-0 flex-1 truncate text-slate-800">{file.name}</span>
          <span className="shrink-0 text-xs text-slate-500">{formatBytes(file.size)}</span>
          <button type="button" onClick={() => onChange(null)} className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700" aria-label="Remove receipt">
            <X className="size-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-2.5 text-sm text-slate-600 hover:border-brand-400 hover:bg-brand-50/40 hover:text-brand-700"
        >
          <Upload className="size-4" />
          Attach a photo or PDF
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept={RECEIPT_TYPES.join(',')}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          const problem = receiptProblem(f)
          setError(problem ?? '')
          if (!problem) onChange(f)
        }}
      />
      <span className={cx('mt-1 block text-xs', error ? 'text-rose-600' : 'text-slate-500')}>{error || 'JPG, PNG, WebP or PDF, up to 5 MB. Stored privately.'}</span>
    </div>
  )
}

/** Uploads the picked file (if any). Throws with a readable message on failure. */
export async function uploadIfPicked(file: File | null): Promise<ReceiptFile | undefined> {
  return file ? uploadReceipt(file) : undefined
}

/** In a payment history row: open, replace or remove the receipt, or attach one afterwards. */
export function PaymentReceipt({ payment }: { payment: Payment }) {
  const { setPaymentReceipt } = useStore()
  const [confirm, confirmDialog] = useConfirm()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'' | 'open' | 'upload' | 'remove'>('')
  const [error, setError] = useState('')
  const receipt = payment.receipt

  const run = async (kind: 'open' | 'upload' | 'remove', fn: () => Promise<void>) => {
    setBusy(kind)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    } finally {
      setBusy('')
    }
  }

  // Attaching a new file (first time, or replacing). The old file is deleted once the new one is saved.
  const attach = (f: File) => {
    const problem = receiptProblem(f)
    if (problem) return setError(problem)
    void run('upload', async () => {
      const uploaded = await uploadReceipt(f)
      setPaymentReceipt(payment.id, uploaded)
      if (receipt) await deleteReceipt(receipt).catch(() => undefined) // leftover file only; the payment already points at the new one
    })
  }

  const remove = () =>
    confirm({
      title: 'Remove this receipt?',
      message: `${receipt?.fileName ?? 'The file'} is deleted from storage. The payment itself stays in the history.`,
      confirmLabel: 'Remove receipt',
      tone: 'danger',
      onConfirm: () =>
        void run('remove', async () => {
          await deleteReceipt(receipt!)
          setPaymentReceipt(payment.id, null)
        }),
    })

  const picker = (
    <input
      ref={input}
      type="file"
      accept={RECEIPT_TYPES.join(',')}
      className="hidden"
      onChange={(e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) attach(f)
      }}
    />
  )

  if (receipt)
    return (
      <span className="inline-flex flex-col items-end">
        <span className="inline-flex items-center gap-0.5">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => run('open', () => openReceipt(receipt))}
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700"
            title={receipt.fileName}
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Paperclip className="size-3.5" />}
            {busy === 'upload' ? 'Uploading…' : busy === 'remove' ? 'Removing…' : 'Receipt'}
          </button>
          {apiAvailable && (
            <RowMenu
              label="Receipt actions"
              items={[
                { label: 'Open receipt', icon: ExternalLink, onClick: () => void run('open', () => openReceipt(receipt)) },
                { label: 'Replace with another file', icon: RefreshCw, onClick: () => input.current?.click() },
                { label: 'Remove receipt', icon: Trash2, danger: true, separated: true, onClick: remove },
              ]}
            />
          )}
        </span>
        {error && <span className="text-[11px] text-rose-600">{error}</span>}
        {picker}
        {confirmDialog}
      </span>
    )

  if (!apiAvailable) return null
  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        disabled={!!busy}
        onClick={() => input.current?.click()}
        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
        {busy ? 'Uploading…' : 'Attach'}
      </button>
      {error && <span className="text-[11px] text-rose-600">{error}</span>}
      {picker}
    </span>
  )
}
