import { Component, type ReactNode } from 'react'
import { AlertTriangle, RotateCw } from 'lucide-react'

/**
 * Keeps one broken page from blanking the whole app: the menu stays usable and the
 * person sees what went wrong. Key it by the path so moving to another page recovers.
 */
export class PageErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('Page crashed', error)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div role="alert" className="mx-auto mt-10 max-w-md rounded-xl border border-rose-200 bg-white p-6 text-center shadow-sm">
        <AlertTriangle className="mx-auto size-8 text-rose-500" />
        <h2 className="mt-3 font-semibold text-slate-900">This page hit a problem</h2>
        <p className="mt-1 text-sm text-slate-600">Your data is safe. Try reloading, or open another page from the menu.</p>
        <p className="mt-3 break-words rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-500">{error.message}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
        >
          <RotateCw className="size-4" /> Reload
        </button>
      </div>
    )
  }
}
