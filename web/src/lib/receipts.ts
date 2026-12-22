import type { ReceiptFile } from '../types'
import { ApiError, apiFetch } from './api'

export const RECEIPT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024

/** Error text for a picked file, or null when it can be uploaded. */
export function receiptProblem(file: File): string | null {
  if (!RECEIPT_TYPES.includes(file.type)) return 'Use a photo (JPG, PNG, WebP) or a PDF.'
  if (file.size > RECEIPT_MAX_BYTES) return 'Receipts can be up to 5 MB.'
  return null
}

/** Uploads to the API, which stores it in the private Supabase bucket. */
export async function uploadReceipt(file: File): Promise<ReceiptFile> {
  const form = new FormData()
  form.append('file', file)
  const res = await apiFetch('/api/receipts', { method: 'POST', body: form })
  return (await res.json()) as ReceiptFile
}

/** Opens the receipt through a link that expires after a few minutes. */
export async function openReceipt(receipt: ReceiptFile): Promise<void> {
  // Open the tab first (synchronously, inside the click) so pop-up blockers allow it.
  const tab = window.open('', '_blank')
  try {
    const res = await apiFetch(`/api/receipts/link?path=${encodeURIComponent(receipt.path)}`)
    const { url } = (await res.json()) as { url: string }
    if (tab) tab.location.href = url
    else window.location.href = url
  } catch (e) {
    tab?.close()
    throw e
  }
}

/** Deletes the file from storage. A file that's already gone counts as deleted. */
export async function deleteReceipt(receipt: ReceiptFile): Promise<void> {
  try {
    await apiFetch(`/api/receipts?path=${encodeURIComponent(receipt.path)}`, { method: 'DELETE' })
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 404)) throw e
  }
}

export function formatBytes(n: number): string {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
}
