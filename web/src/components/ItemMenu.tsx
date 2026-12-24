import { ArrowRightLeft, Check, ExternalLink, Pencil, UserCheck } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { DueItem } from '../lib/selectors'
import { DocumentFormModal } from '../pages/Documents'
import { useStore, type ResponsibleKind } from '../store/AppStore'
import type { Id } from '../types'
import { BillFormModal, SubscriptionFormModal, useMembers } from './forms'
import { RowMenu, type RowMenuItem } from './RowMenu'
import { GoalFormModal } from './savingsForms'
import { Button, Modal, Person, cx, useConfirm } from './ui'
import { VehicleFormModal } from './vehicleForms'

// One menu for an item wherever it shows (dashboard, calendar, reminders, household, bills): edit it in a popup,
// change who's responsible, hand it over, or open its page, without going to its module first.

export type ItemKind = 'bill' | 'subscription' | 'goal' | 'document' | 'vehicle' | 'reminder'
export interface ItemTarget {
  kind: ItemKind
  id: Id
  /** Its page, for "Open details". */
  href?: string
}

const ownershipKind: Partial<Record<ItemKind, ResponsibleKind>> = { bill: 'bills', subscription: 'subscriptions', goal: 'savingsGoals', vehicle: 'vehicles' }

/** What a due item (a bill's period, a renewal, an instalment…) belongs to. */
export function targetOf(item: DueItem, data: ReturnType<typeof useStore>['data']): ItemTarget | null {
  const [prefix, id] = item.id.split(':')
  const href = item.href
  switch (prefix) {
    case 'bill':
      return item.occurrence ? { kind: 'bill', id: item.occurrence.bill.id, href } : null
    case 'sub':
      return { kind: 'subscription', id, href }
    case 'save':
      return { kind: 'goal', id, href }
    case 'hdoc':
      return { kind: 'document', id, href }
    case 'doc': {
      const vehicleId = data.vehicleDocuments.find((d) => d.id === id)?.vehicleId
      return vehicleId ? { kind: 'vehicle', id: vehicleId, href } : null
    }
    case 'svc': {
      const vehicleId = data.maintenance.find((m) => m.id === id)?.vehicleId
      return vehicleId ? { kind: 'vehicle', id: vehicleId, href } : null
    }
    case 'custom':
      return { kind: 'reminder', id, href }
    default:
      return null
  }
}

/** The menu items for an item, and the popups they open. Use `items` inside an existing ⋯ menu, or `<ItemMenu>`. */
export function useItemActions() {
  const { data, setResponsible, setOwner } = useStore()
  const members = useMembers()
  const navigate = useNavigate()
  const location = useLocation()
  const [editing, setEditing] = useState<ItemTarget | null>(null)
  const [picking, setPicking] = useState<{ target: ItemTarget; what: 'responsible' | 'owner' } | null>(null)
  const [confirm, confirmDialog] = useConfirm()
  const me = data.currentUserId
  const firstName = (id: Id) => data.users.find((u) => u.id === id)?.name.split(' ')[0] ?? 'them'

  const record = (t: ItemTarget) => {
    switch (t.kind) {
      case 'bill':
        return data.bills.find((x) => x.id === t.id)
      case 'subscription':
        return data.subscriptions.find((x) => x.id === t.id)
      case 'goal':
        return data.savingsGoals.find((x) => x.id === t.id)
      case 'vehicle':
        return data.vehicles.find((x) => x.id === t.id)
      case 'document':
        return data.documents.find((x) => x.id === t.id)
      default:
        return undefined
    }
  }

  const items = (t: ItemTarget, { open = true, editOnly = false }: { open?: boolean; editOnly?: boolean } = {}): RowMenuItem[] => {
    const r = record(t)
    const owned = r && 'responsibleUserId' in r && ownershipKind[t.kind] ? r : null
    const shared = !editOnly && !!owned && members.length > 1 && !owned.isPrivate
    const list: (RowMenuItem | false | null | undefined | '')[] = [
      r && t.kind !== 'reminder' && { label: t.kind === 'vehicle' ? 'Edit vehicle' : 'Edit', icon: Pencil, onClick: () => setEditing(t) },
      shared && owned && { label: 'Change responsible…', icon: UserCheck, onClick: () => setPicking({ target: t, what: 'responsible' }) },
      shared && owned && {
        label: 'Transfer ownership…',
        icon: ArrowRightLeft,
        disabled: owned.ownerUserId !== me,
        title: owned.ownerUserId === me ? undefined : `Owned by ${firstName(owned.ownerUserId)} — only they can transfer it`,
        onClick: () => setPicking({ target: t, what: 'owner' }),
      },
      open && t.href && location.pathname + location.search !== t.href && { label: 'Open details', icon: ExternalLink, separated: true, onClick: () => navigate(t.href!) },
    ]
    return list.filter(Boolean) as RowMenuItem[]
  }

  const choose = (userId: Id) => {
    if (!picking) return
    const kind = ownershipKind[picking.target.kind]!
    const { target, what } = picking
    setPicking(null)
    if (what === 'responsible') return setResponsible(kind, target.id, userId)
    const r = record(target)
    confirm({
      title: `Transfer ${r && 'name' in r ? r.name : 'this'} to ${firstName(userId)}?`,
      message: `${firstName(userId)} becomes the owner and will be the only one who can delete or transfer it. Who is responsible for paying doesn’t change.`,
      confirmLabel: 'Transfer ownership',
      tone: 'primary',
      onConfirm: () => setOwner(kind, target.id, userId),
    })
  }

  const editRecord = editing ? record(editing) : undefined
  const pickRecord = picking ? record(picking.target) : undefined
  const current = pickRecord && 'responsibleUserId' in pickRecord ? (picking!.what === 'owner' ? pickRecord.ownerUserId : pickRecord.responsibleUserId) : undefined
  const close = () => setEditing(null)

  const dialogs: ReactNode = (
    <>
      {editing?.kind === 'bill' && editRecord && <BillFormModal open bill={data.bills.find((b) => b.id === editing.id)} onClose={close} />}
      {editing?.kind === 'subscription' && editRecord && <SubscriptionFormModal open sub={data.subscriptions.find((s) => s.id === editing.id)} onClose={close} />}
      {editing?.kind === 'goal' && editRecord && <GoalFormModal goal={data.savingsGoals.find((g) => g.id === editing.id)} onClose={close} />}
      {editing?.kind === 'vehicle' && editRecord && <VehicleFormModal vehicle={data.vehicles.find((v) => v.id === editing.id)} onClose={close} />}
      {editing?.kind === 'document' && editRecord && <DocumentFormModal doc={data.documents.find((d) => d.id === editing.id)} onClose={close} />}
      {picking && (
        <Modal
          open
          onClose={() => setPicking(null)}
          title={picking.what === 'owner' ? 'Transfer ownership to…' : 'Who’s responsible?'}
          description={picking.what === 'owner' ? 'The owner is the only one who can delete or transfer it.' : 'They’re reminded about it and it shows as theirs.'}
          footer={
            <Button variant="secondary" onClick={() => setPicking(null)}>
              Cancel
            </Button>
          }
        >
          <ul className="space-y-1.5">
            {members
              .filter((u) => picking.what === 'responsible' || u.id !== current)
              .map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    onClick={() => choose(u.id)}
                    className={cx(
                      'flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left hover:border-brand-300 hover:bg-brand-50/40',
                      u.id === current ? 'border-brand-300 bg-brand-50/40' : 'border-slate-200',
                    )}
                  >
                    <Person userId={u.id} />
                    {u.id === current && <Check className="size-4 text-brand-600" />}
                  </button>
                </li>
              ))}
          </ul>
        </Modal>
      )}
      {confirmDialog}
    </>
  )

  return { items, dialogs }
}

/** The ⋯ menu for a due item (or any item target). Renders nothing when there's nothing to offer. */
export function ItemMenu({ item, target, open = true }: { item?: DueItem; target?: ItemTarget; open?: boolean }) {
  const { data } = useStore()
  const { items, dialogs } = useItemActions()
  const t = target ?? (item ? targetOf(item, data) : null)
  const list = t ? items(t, { open }) : []
  if (!list.length) return null
  return (
    <>
      <RowMenu items={list} label="Item actions" />
      {dialogs}
    </>
  )
}
