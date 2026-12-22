// "Pay with a UPI app": a upi://pay link opens GPay, PhonePe, Paytm… (on phones) with the payee and
// amount filled in. The payment itself happens, and is confirmed with the UPI PIN, in that app.

/** name@bank, e.g. landlord@okhdfc or 9876543210@ybl. */
export const isUpiId = (v: string) => /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/.test(v.trim())

export function upiPayLink(opts: { upiId: string; payeeName: string; amount: number; note: string; currency?: string }): string {
  const params = new URLSearchParams({
    pa: opts.upiId.trim(),
    pn: opts.payeeName.slice(0, 50),
    am: opts.amount.toFixed(2),
    cu: opts.currency ?? 'INR',
    tn: opts.note.slice(0, 50),
  })
  return `upi://pay?${params.toString()}`
}

/** UPI apps only exist on phones; on a computer the link does nothing. */
export const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
