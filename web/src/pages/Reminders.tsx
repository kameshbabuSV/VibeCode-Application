import { BellRing, Check, ExternalLink, Mail, Plus, RotateCcw, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { DueRow } from '../components/DueRow'
import { ItemMenu } from '../components/ItemMenu'
import { CustomReminderModal } from '../components/forms'
import { Badge, Button, Card, CardHeader, DeleteButton, EmptyState, PageHeader, Tabs, Toggle, useConfirm } from '../components/ui'
import { formatDate } from '../lib/dates'
import { dueItems, reminderItems, type ReminderItem, type ReminderView } from '../lib/selectors'
import { useStore } from '../store/AppStore'

const viewCopy: Record<ReminderView, { empty: string; hint: string }> = {
  today: { empty: 'Nothing needs you today.', hint: 'Reminders that have fired and are still open.' },
  upcoming: { empty: 'No reminders scheduled.', hint: 'Scheduled for the next 60 days.' },
  overdue: { empty: 'Nothing overdue.', hint: 'Past their due date and still open.' },
  completed: { empty: 'Nothing completed recently.', hint: 'Paid, renewed or marked done in the last 30 days.' },
  dismissed: { empty: 'No dismissed reminders.', hint: "You chose to ignore these. Restore one if you need it back." },
}

export function Reminders() {
  const { data, today, resolveReminder, updateSettings, deleteCustomReminder, isAdmin } = useStore()
  const [confirm, confirmDialog] = useConfirm()
  const deleteButton = (r: ReminderItem) => {
    if (r.module !== 'reminders') return null
    const id = r.id.replace(/^custom:/, '')
    return (
      <DeleteButton
        ownerUserId={r.responsibleUserId}
        label="Delete reminder"
        onClick={() =>
          confirm({
            title: 'Delete this reminder?',
            confirmLabel: 'Delete reminder',
            onConfirm: () => deleteCustomReminder(id),
            message: `"${r.title}" on ${formatDate(r.dueDate)} will be deleted. This can't be undone. Use Dismiss instead if you only want to hide it.`,
          })
        }
      />
    )
  }
  const navigate = useNavigate()
  const [view, setView] = useState<ReminderView>('today')
  const [adding, setAdding] = useState(false)

  const all = useMemo(() => reminderItems(dueItems(data, today), data.reminderResolutions, today), [data, today])
  const count = (v: ReminderView) => all.filter((i) => i.view === v).length
  const rows = all.filter((i) => i.view === view)
  if (view === 'completed' || view === 'dismissed') rows.reverse()

  return (
    <>
      <PageHeader
        title="Reminders"
        description="One place for everything that's due, across every module."
        actions={
          <Button icon={Plus} onClick={() => setAdding(true)}>
            Personal reminder
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="px-5 pt-2">
            <Tabs
              value={view}
              onChange={setView}
              tabs={[
                { value: 'today', label: 'Today', count: count('today') },
                { value: 'upcoming', label: 'Upcoming', count: count('upcoming') },
                { value: 'overdue', label: 'Overdue', count: count('overdue') },
                { value: 'completed', label: 'Completed', count: count('completed') },
                { value: 'dismissed', label: 'Dismissed', count: count('dismissed') },
              ]}
            />
          </div>
          <p className="border-b border-slate-100 px-5 py-2 text-xs text-slate-500">{viewCopy[view].hint}</p>
          {rows.length ? (
            <div className="divide-y divide-slate-100">
              {rows.map((r) => (
                <div key={r.id}>
                  <DueRow
                    item={r}
                    actions={
                      r.view === 'completed' || r.view === 'dismissed' ? (
                        <>
                          {r.resolution ? (
                            <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => resolveReminder(r.id, null)}>
                              Restore
                            </Button>
                          ) : (
                            <Badge tone="emerald">Done{r.doneOn ? ` ${formatDate(r.doneOn)}` : ''}</Badge>
                          )}
                          {deleteButton(r)}
                        </>
                      ) : (
                        <>
                          <Button size="sm" variant="ghost" icon={ExternalLink} onClick={() => navigate(r.href)} aria-label="Open source record" title="Open source record" />
                          <Button size="sm" variant="ghost" icon={X} onClick={() => resolveReminder(r.id, 'dismissed')} aria-label="Dismiss" title="Dismiss" />
                          {deleteButton(r)}
                          <ItemMenu item={r} open={false} />
                          <Button size="sm" variant="secondary" icon={Check} onClick={() => resolveReminder(r.id, 'completed')}>
                            Done
                          </Button>
                        </>
                      )
                    }
                  />
                  {view === 'upcoming' && (
                    <p className="-mt-1.5 pb-3 pl-[4.25rem] pr-5 text-xs text-slate-400">
                      Reminds on {r.fireDates.map((d) => formatDate(d)).join(', ')}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={BellRing} title={viewCopy[view].empty} />
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Notification channels" icon={Mail} subtitle={isAdmin ? undefined : 'Set by the admin for the household.'} />
            <fieldset disabled={!isAdmin} className="space-y-4 px-5 py-4 disabled:opacity-60">
              <Toggle checked={data.settings.channels.inApp} onChange={(v) => updateSettings({ channels: { ...data.settings.channels, inApp: v } })} label="In-app" description="Badge and reminder centre." />
              <Toggle checked={data.settings.channels.email} onChange={(v) => updateSettings({ channels: { ...data.settings.channels, email: v } })} label="Email" description={`Sent to ${data.users.find((u) => u.id === data.currentUserId)?.email}`} />
              <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-500">Browser and mobile push notifications are planned for a later release.</div>
            </fieldset>
          </Card>
          <Card>
            <CardHeader title="How reminders work" />
            <ul className="list-disc space-y-2 py-4 pl-9 pr-5 text-sm text-slate-600">
              <li>Each bill or subscription sets its own timing — e.g. 7, 3 and 1 day before.</li>
              <li>Paying a bill or renewing a subscription completes its reminder automatically.</li>
              <li>Marking a reminder done doesn't record a payment.</li>
              <li>Shared household items remind the responsible person.</li>
            </ul>
          </Card>
        </div>
      </div>

      <CustomReminderModal open={adding} onClose={() => setAdding(false)} />
      {confirmDialog}
    </>
  )
}
