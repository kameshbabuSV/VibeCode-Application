import type { PdfLine } from './upi'

/** The PDF is locked. `incorrect` is true when a password was given but was wrong. */
export class PdfPasswordError extends Error {
  incorrect: boolean
  constructor(incorrect: boolean) {
    super(incorrect ? 'Incorrect password' : 'Password required')
    this.incorrect = incorrect
  }
}

/**
 * Reads a PDF's text in the browser, grouped into visual lines (top to bottom, left to right).
 * PDF.js is loaded only when needed, and the file never leaves the device.
 */
export async function readPdfLines(bytes: ArrayBuffer, password?: string): Promise<PdfLine[]> {
  const pdfjs = await import('pdfjs-dist')
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  }

  // PDF.js takes ownership of the buffer it's given, so pass a copy (the user may retry with a password).
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), password })
  let doc
  try {
    doc = await task.promise
  } catch (e) {
    void task.destroy()
    if (e instanceof Error && e.name === 'PasswordException') throw new PdfPasswordError(!!password)
    throw e
  }

  const lines: PdfLine[] = []
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      const content = await page.getTextContent()
      const rows: { y: number; cells: { x: number; text: string }[] }[] = []
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue
        const x = item.transform[4]
        const y = item.transform[5]
        // Pieces within a few points vertically sit on the same line.
        let row = rows.find((r) => Math.abs(r.y - y) < 3)
        if (!row) rows.push((row = { y, cells: [] }))
        row.cells.push({ x, text: item.str })
      }
      rows.sort((a, b) => b.y - a.y)
      for (const r of rows) lines.push({ page: p, cells: r.cells.sort((a, b) => a.x - b.x) })
      page.cleanup()
    }
  } finally {
    void task.destroy()
  }
  return lines
}
