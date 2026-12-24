import { AlertTriangle, FileText, FolderLock, Paperclip, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ErrorText, NotificationTimeField, PrivateField, useMembers, useNotificationTime } from '../components/forms'
import { ReceiptPicker, uploadIfPicked } from '../components/Receipts'
import { RowMenu } from '../components/RowMenu'
import {
  Badge,
  Button,
  Card,
  Chips,
  EmptyState,
  Field,
  Input,
  Modal,
  PageHeader,
  Person,
  PrivateMark,
  ReminderDaysPicker,
  Select,
  StatCard,
  Textarea,
  cx,
  useConfirm,
  useDeletePermission,
} from '../components/ui'
import { addDays, diffDays, formatDateLong, relativeDay } from '../lib/dates'
import { householdDocumentKindLabel } from '../lib/format'
import { openReceipt } from '../lib/receipts'
import { useStore } from '../store/AppStore'
import type { DocumentKind, HouseholdDocument, Id, ISODate } from '../types'

type Filter = 'all' | 'expiring' | 'expired'

const EXPIRING_DAYS = 60

function expiryState(doc: HouseholdDocument, today: ISODate): 'none' | 'ok' | 'soon' | 'expired' {
  if (!doc.expiresOn) return 'none'
  if (doc.expiresOn < today) return 'expired'
  if (doc.expiresOn <= addDays(today, EXPIRING_DAYS)) return 'soon'
  return 'ok'
}

export function Documents() {
  const { data, today, deleteDocument } = useStore()
  const [params] = useSearchParams()
  const [filter, setFilter] = useState<Filter>('all')
  const [editing, setEditing] = useState<HouseholdDocument | 'new' | null>(null)
  const [confirm, confirmDialog] = useConfirm()
  const focus = params.get('d')

  const docs = [...data.documents].sort((a, b) => (a.expiresOn ?? '9999').localeCompare(b.expiresOn ?? '9999') || a.title.localeCompare(b.title))
  const expired = docs.filter((d) => expiryState(d, today) === 'expired')
  const soon = docs.filter((d) => expiryState(d, today) === 'soon')
  const rows = filter === 'expired' ? expired : filter === 'expiring' ? soon : docs

  const remove = (d: HouseholdDocument) =>
    confirm({
      title: `Delete ${d.title}?`,
      message: d.file ? 'The details and the attached file are deleted.' : 'The details are deleted.',
      confirmLabel: 'Delete',
      tone: 'danger',
      onConfirm: () => deleteDocument(d.id),
    })

  return (
    <>
      <PageHeader
        title="Documents"
        description="Passports, insurance policies, warranties and agreements in one place — with a reminder before they expire."
        actions={
          <Button icon={Plus} onClick={() => setEditing('new')}>
            Add document
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-4">
        <StatCard label="Documents" value={docs.length} hint={`${docs.filter((d) => d.file).length} with a file attached`} icon={FolderLock} />
        <StatCard label={`Expiring in ${EXPIRING_DAYS} days`} value={soon.length} hint={soon[0] ? `${soon[0].title} first` : 'Nothing soon'} icon={AlertTriangle} tone={soon.length ? 'brand' : 'default'} />
        <StatCard label="Expired" value={expired.length} hint={expired.length ? 'Renew or update them' : 'All current'} icon={ShieldCheck} tone={expired.length ? 'danger' : 'success'} />
      </div>

      <Card className="mt-6">
        <div className="border-b border-slate-100 px-5 py-3">
          <Chips
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: `All (${docs.length})` },
              { value: 'expiring', label: `Expiring soon (${soon.length})` },
              { value: 'expired', label: `Expired (${expired.length})` },
            ]}
          />
        </div>
        {rows.length ? (
          <ul className="divide-y divide-slate-100">
            {rows.map((d) => (
              <DocumentRow
                key={d.id}
                doc={d}
                highlight={d.id === focus}
                onEdit={() => setEditing(d)}
                onDelete={() => remove(d)}
              />
            ))}
          </ul>
        ) : (
          <EmptyState icon={FileText} title={docs.length ? 'Nothing here' : 'No documents yet'}>
            {docs.length ? null : 'Add your passport, health insurance or a warranty card. You can attach a photo or PDF and get reminded before it expires.'}
          </EmptyState>
        )}
      </Card>
      <p className="mt-3 text-xs text-slate-500">Files are stored privately and only open for people on this login. Mark a document Private to keep it to yourself.</p>

      {confirmDialog}
      {editing && <DocumentFormModal doc={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  )
}

function DocumentRow({ doc, highlight, onEdit, onDelete }: { doc: HouseholdDocument; highlight: boolean; onEdit: () => void; onDelete: () => void }) {
  const { today } = useStore()
  const del = useDeletePermission(doc.ownerUserId)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState('')
  const state = expiryState(doc, today)
  const open = async () => {
    if (!doc.file) return
    setOpening(true)
    setError('')
    try {
      await openReceipt(doc.file)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open the file.')
    } finally {
      setOpening(false)
    }
  }
  return (
    <li className={cx('flex items-start gap-3 px-5 py-3.5', highlight && 'bg-amber-50/60')}>
      <div className="mt-0.5 rounded-lg bg-sky-50 p-2 text-sky-600">
        <FileText className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-slate-900">
          {doc.title}
          {doc.isPrivate && <PrivateMark />}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
          <Badge>{householdDocumentKindLabel[doc.kind]}</Badge>
          {doc.number && <span className="tabular">No. {doc.number}</span>}
          {doc.holderUserId && <Person userId={doc.holderUserId} />}
        </div>
        {doc.notes && <p className="mt-1 text-sm text-slate-600">{doc.notes}</p>}
        {error && <p className="mt-1 text-xs text-rose-600">{error}</p>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 text-right">
        {doc.expiresOn ? (
          <>
            <Badge tone={state === 'expired' ? 'rose' : state === 'soon' ? 'amber' : 'emerald'}>
              {state === 'expired' ? 'Expired' : state === 'soon' ? 'Expiring' : 'Valid'}
            </Badge>
            <span className="text-xs text-slate-500">
              {state === 'expired' ? 'Expired' : 'Until'} {formatDateLong(doc.expiresOn)}
              {state !== 'ok' && ` · ${relativeDay(doc.expiresOn, today)}`}
            </span>
            {state === 'ok' && diffDays(today, doc.expiresOn) > 365 && <span className="text-xs text-slate-400">{Math.floor(diffDays(today, doc.expiresOn) / 365)}+ years left</span>}
          </>
        ) : (
          <span className="text-xs text-slate-400">No expiry</span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {doc.file && (
          <Button size="sm" variant="ghost" icon={Paperclip} onClick={open} disabled={opening} title={doc.file.fileName}>
            {opening ? 'Opening…' : 'Open'}
          </Button>
        )}
        <RowMenu
          items={[
            { label: 'Edit', icon: Pencil, onClick: onEdit },
            { label: 'Delete', icon: Trash2, onClick: onDelete, danger: true, separated: true, disabled: !del.allowed, title: del.reason },
          ]}
        />
      </div>
    </li>
  )
}

export function DocumentFormModal({ doc, onClose }: { doc?: HouseholdDocument; onClose: () => void }) {
  const { raw, saveDocument } = useStore()
  const members = useMembers()
  const [title, setTitle] = useState(doc?.title ?? '')
  const [kind, setKind] = useState<DocumentKind>(doc?.kind ?? 'health-insurance')
  const [number, setNumber] = useState(doc?.number ?? '')
  const [holder, setHolder] = useState<Id | ''>(doc?.holderUserId ?? '')
  const [issuedOn, setIssuedOn] = useState(doc?.issuedOn ?? '')
  const [expiresOn, setExpiresOn] = useState(doc?.expiresOn ?? '')
  const [reminders, setReminders] = useState<number[]>(doc?.reminderDaysBefore ?? [30, 7])
  const [notes, setNotes] = useState(doc?.notes ?? '')
  const [isPrivate, setIsPrivate] = useState(!!doc?.isPrivate)
  const notifyAt = useNotificationTime(doc?.reminderTime)
  const [file, setFile] = useState<File | null>(null)
  const [removeFile, setRemoveFile] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async () => {
    if (!title.trim()) return setError('Give the document a name, e.g. “Family health policy”.')
    if (issuedOn && expiresOn && expiresOn < issuedOn) return setError('The expiry date is before the issue date.')
    setBusy(true)
    let uploaded
    try {
      uploaded = await uploadIfPicked(file)
    } catch (e) {
      setBusy(false)
      return setError(`Upload failed: ${e instanceof Error ? e.message : 'try again'}. Remove the file to save without it.`)
    }
    saveDocument(
      {
        title: title.trim(),
        kind,
        number: number.trim() || undefined,
        holderUserId: holder || undefined,
        issuedOn: issuedOn || undefined,
        expiresOn: expiresOn || undefined,
        reminderDaysBefore: expiresOn ? reminders : [],
        reminderTime: expiresOn ? notifyAt.value : undefined,
        notes: notes.trim() || undefined,
        file: uploaded ?? (removeFile ? undefined : doc?.file),
        ownerUserId: doc?.ownerUserId ?? raw.currentUserId,
        isPrivate,
      },
      doc?.id,
    )
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={doc ? `Edit ${doc.title}` : 'Add a document'}
      description="Only the name is needed. Add an expiry date to be reminded before it runs out."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? 'Uploading…' : doc ? 'Save changes' : 'Add document'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name" className="sm:col-span-2">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Star Health family floater" autoFocus />
        </Field>
        <Field label="Type">
          <Select value={kind} onChange={(e) => setKind(e.target.value as DocumentKind)}>
            {Object.entries(householdDocumentKindLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Number (optional)" hint="Policy, passport or serial number.">
          <Input value={number} onChange={(e) => setNumber(e.target.value)} />
        </Field>
        {members.length > 1 && (
          <Field label="Whose is it?">
            <Select value={holder} onChange={(e) => setHolder(e.target.value)}>
              <option value="">Household / shared</option>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? `${u.name} (you)` : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Issued on (optional)">
          <Input type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
        </Field>
        <Field label="Expires on (optional)">
          <Input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
        </Field>
        {expiresOn && (
          <>
            <Field label="Remind me" className="sm:col-span-2">
              <ReminderDaysPicker value={reminders} onChange={setReminders} />
            </Field>
            <NotificationTimeField {...notifyAt} what="document" isPrivate={isPrivate} className="sm:col-span-2" />
          </>
        )}
        <Field label="Notes (optional)" className="sm:col-span-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Agent’s number, where the original is kept…" />
        </Field>
        {doc?.file && !file && !removeFile ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm sm:col-span-2">
            <span className="flex min-w-0 items-center gap-2 text-slate-700">
              <Paperclip className="size-4 shrink-0 text-slate-400" />
              <span className="truncate">{doc.file.fileName}</span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => setRemoveFile(true)}>
              Replace or remove
            </Button>
          </div>
        ) : (
          <ReceiptPicker file={file} onChange={setFile} className="sm:col-span-2" />
        )}
        <PrivateField checked={isPrivate} onChange={setIsPrivate} ownerUserId={doc?.ownerUserId} what="this document" className="sm:col-span-2" />
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}
