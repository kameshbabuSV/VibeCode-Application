import { LogIn } from 'lucide-react'
import { Link } from 'react-router-dom'
import { AuthShell } from './AuthShell'

/** Public page (no sign-in): how to delete a KleanAspect account. App stores ask for a web link like this. */
export function DeleteAccountInfo() {
  return (
    <AuthShell title="Delete your KleanAspect account" subtitle="You can delete your account and all its data at any time, from inside the app.">
      <div className="space-y-4 text-sm text-slate-600">
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Sign in and open the admin profile (the first profile on the account).</li>
          <li>
            Go to <strong className="text-slate-800">Settings</strong> → <strong className="text-slate-800">Delete account</strong>.
          </li>
          <li>Enter the account password, type DELETE and confirm.</li>
        </ol>
        <div className="rounded-lg bg-slate-50 px-4 py-3">
          <p className="font-medium text-slate-800">What is deleted</p>
          <p className="mt-1">
            Every profile on the account, all bills, payments, subscriptions, UPI payments, vehicles, savings, documents, reminders and Settle up entries, every
            uploaded receipt and document file, and the login itself. Deletion is immediate and can't be undone. Download a backup from Settings first if you
            want a copy.
          </p>
        </div>
        <p>Only the admin can delete the account. Other members can ask the admin, or have the admin remove their profile from Household.</p>
        <Link
          to="/login"
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 font-medium text-white hover:bg-brand-700"
        >
          <LogIn className="size-4" /> Sign in to delete
        </Link>
      </div>
    </AuthShell>
  )
}
