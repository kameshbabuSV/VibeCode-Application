import { initials } from '../lib/format'
import { avatarChoices, avatarColors } from '../lib/locale'
import { cx } from './ui'

export interface AvatarDraft {
  name: string
  avatar?: string
  color: string
}

export function AvatarPreview({ draft, size = 'lg' }: { draft: AvatarDraft; size?: 'sm' | 'lg' }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white',
        draft.color,
        size === 'lg' ? 'size-16 text-xl' : 'size-9 text-xs',
      )}
    >
      {draft.avatar ? <span className={size === 'lg' ? 'text-3xl' : 'text-lg'}>{draft.avatar}</span> : initials(draft.name || '?')}
    </span>
  )
}

export function AvatarPicker({ draft, onChange }: { draft: AvatarDraft; onChange: (patch: Partial<AvatarDraft>) => void }) {
  return (
    <div className="flex items-start gap-4">
      <AvatarPreview draft={draft} />
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onChange({ avatar: undefined })}
            className={cx(
              'flex size-8 items-center justify-center rounded-lg text-[11px] font-semibold ring-1 ring-inset',
              !draft.avatar ? 'bg-brand-50 text-brand-700 ring-brand-300' : 'bg-white text-slate-500 ring-slate-200 hover:bg-slate-50',
            )}
            title="Use initials"
          >
            {initials(draft.name || 'Aa')}
          </button>
          {avatarChoices.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => onChange({ avatar: a })}
              className={cx(
                'flex size-8 items-center justify-center rounded-lg text-lg ring-1 ring-inset',
                draft.avatar === a ? 'bg-brand-50 ring-brand-300' : 'bg-white ring-slate-200 hover:bg-slate-50',
              )}
              aria-label={`Avatar ${a}`}
            >
              {a}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Avatar colour">
          {avatarColors.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={draft.color === c}
              onClick={() => onChange({ color: c })}
              className={cx('size-6 rounded-full ring-offset-2', c, draft.color === c ? 'ring-2 ring-slate-900' : 'ring-0')}
              aria-label={c.replace('bg-', '').replace('-', ' ')}
            />
          ))}
        </div>
      </div>
    </div>
  )
}
