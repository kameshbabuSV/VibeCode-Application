import { ExportMenu } from '../components/ExportMenu'
import { exportFuelLogs, exportMaintenance, exportVehicleDocuments, exportVehicles } from '../lib/export'
import { Bike, Car, FileCheck2, Fuel, Gauge, Pencil, Plus, RefreshCw, Trash2, Wrench } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { RowMenu } from '../components/RowMenu'
import { Badge, Button, Card, CardHeader, DeleteButton, EmptyState, PageHeader, Person, StatCard, cx, useConfirm, PrivateMark } from '../components/ui'
import { DocumentModal, FuelLogModal, MaintenanceModal, VehicleFormModal } from '../components/vehicleForms'
import { addDays, formatDate, formatDateLong, relativeDay, sameMonth } from '../lib/dates'
import { documentTypeLabel, fuelTypeLabel, fuelUnit, maintenanceTypeLabel, money, number } from '../lib/format'
import { averageMileage } from '../lib/selectors'
import { useStore } from '../store/AppStore'
import type { Vehicle, VehicleDocument } from '../types'

type Dialog =
  | { kind: 'vehicle'; vehicle?: Vehicle }
  | { kind: 'fuel' }
  | { kind: 'service' }
  | { kind: 'document'; doc?: VehicleDocument }
  | null

export function Vehicles() {
  const { data, today, deleteVehicle, deleteFuelLog, deleteMaintenance, deleteVehicleDocument } = useStore()
  const [params, setParams] = useSearchParams()
  const [confirm, confirmDialog] = useConfirm()
  const [dialog, setDialog] = useState<Dialog>(null)
  const vehicle = data.vehicles.find((v) => v.id === params.get('v')) ?? data.vehicles[0]
  const close = () => setDialog(null)

  const addVehicleButton = (
    <>
      {data.vehicles.length > 0 && (
        <ExportMenu
          options={[
            { label: 'Vehicles', hint: `${data.vehicles.length}`, run: () => exportVehicles(data, today) },
            { label: 'Fuel log', hint: `${data.fuelLogs.length}`, run: () => exportFuelLogs(data, today) },
            { label: 'Service history', hint: `${data.maintenance.length}`, run: () => exportMaintenance(data, today) },
            { label: 'Documents', hint: `${data.vehicleDocuments.length}`, run: () => exportVehicleDocuments(data, today) },
          ]}
        />
      )}
      <Button icon={Plus} onClick={() => setDialog({ kind: 'vehicle' })}>
        Add vehicle
      </Button>
    </>
  )

  if (!vehicle)
    return (
      <>
        <PageHeader title="Vehicle Companion" description="Fuel, service history and document renewals for each vehicle." actions={addVehicleButton} />
        <Card>
          <EmptyState icon={Car} title="No vehicles yet">
            Add your car or bike to track fuel, servicing and insurance, PUC and registration renewals.
            <div className="mt-4">{addVehicleButton}</div>
          </EmptyState>
        </Card>
        {dialog?.kind === 'vehicle' && <VehicleFormModal onClose={close} onSaved={(id) => setParams({ v: id })} />}
      </>
    )

  const unit = fuelUnit(vehicle.fuelType)
  const fuel = data.fuelLogs.filter((f) => f.vehicleId === vehicle.id).sort((a, b) => b.date.localeCompare(a.date))
  const maint = data.maintenance.filter((m) => m.vehicleId === vehicle.id).sort((a, b) => b.date.localeCompare(a.date))
  const docs = data.vehicleDocuments.filter((d) => d.vehicleId === vehicle.id).sort((a, b) => a.expiresOn.localeCompare(b.expiresOn))
  const mileage = averageMileage(fuel)
  const fuelThisMonth = fuel.filter((f) => sameMonth(f.date, today)).reduce((s, f) => s + f.totalCost, 0)
  const maintYear = maint.filter((m) => m.date.slice(0, 4) === today.slice(0, 4)).reduce((s, m) => s + m.cost, 0)
  const nextService = maint.find((m) => m.nextDueDate || m.nextDueOdometer)
  const latestPrice = fuel[0] ? fuel[0].totalCost / fuel[0].litres : undefined
  const isOwner = vehicle.ownerUserId === data.currentUserId

  const confirmDeleteVehicle = () =>
    confirm({
      title: `Delete ${vehicle.name}?`,
      confirmLabel: 'Delete vehicle',
      onConfirm: () => {
        deleteVehicle(vehicle.id)
        setParams({})
      },
      message: (
        <div className="space-y-2">
          <p>
            This removes {vehicle.makeModel || vehicle.name} ({vehicle.registration}) with its {fuel.length} fuel entries, {maint.length} maintenance records and {docs.length} documents. This can't
            be undone.
          </p>
          <p>It will disappear for every profile on this login.</p>
        </div>
      ),
    })

  return (
    <>
      <PageHeader title="Vehicle Companion" description="Fuel, service history and document renewals for each vehicle." actions={addVehicleButton} />

      <div className="mb-6 flex flex-wrap gap-3">
        {data.vehicles.map((v) => {
          const Icon = v.type === 'bike' ? Bike : Car
          const selected = v.id === vehicle.id
          return (
            <button
              key={v.id}
              type="button"
              onClick={() => setParams({ v: v.id })}
              className={cx(
                'flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors',
                selected ? 'border-brand-300 bg-brand-50 ring-1 ring-brand-300' : 'border-slate-200 bg-white hover:bg-slate-50',
              )}
            >
              <span className={cx('flex size-10 items-center justify-center rounded-lg', selected ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500')}>
                <Icon className="size-5" />
              </span>
              <span>
                <span className="block font-medium text-slate-900">
                  {v.name}
                  {v.isPrivate && <PrivateMark />}
                </span>
                <span className="block text-xs text-slate-500">
                  {[v.makeModel, v.registration].filter(Boolean).join(' · ')}
                </span>
              </span>
            </button>
          )
        })}
      </div>

      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-slate-600">
          Responsible: <Person userId={vehicle.responsibleUserId} />
        </div>
        <RowMenu
          label={`More actions for ${vehicle.name}`}
          items={[
            { label: 'Edit vehicle', icon: Pencil, onClick: () => setDialog({ kind: 'vehicle', vehicle }) },
            {
              label: 'Delete vehicle',
              icon: Trash2,
              danger: true,
              separated: true,
              disabled: !isOwner,
              title: isOwner ? undefined : 'Only the owner can delete this',
              onClick: confirmDeleteVehicle,
            },
          ]}
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard label="Odometer" value={`${number(vehicle.odometer)} km`} hint={`${fuelTypeLabel[vehicle.fuelType]} · since ${formatDateLong(vehicle.purchaseDate)}`} icon={Gauge} />
        <StatCard
          label="Average mileage"
          value={mileage ? `${mileage.toFixed(1)} km/${unit === 'L' ? 'l' : 'kWh'}` : '—'}
          hint={mileage ? 'From consecutive full fills' : 'Needs two full fills to work out'}
          icon={Fuel}
          tone="brand"
        />
        <StatCard label="Fuel this month" value={money(fuelThisMonth)} hint={latestPrice ? `Last paid ₹${latestPrice.toFixed(2)}/${unit === 'L' ? 'l' : 'kWh'}` : undefined} />
        <StatCard
          label="Next service"
          value={nextService?.nextDueDate ? formatDate(nextService.nextDueDate) : nextService?.nextDueOdometer ? `${number(nextService.nextDueOdometer)} km` : '—'}
          hint={
            nextService?.nextDueDate
              ? `${relativeDay(nextService.nextDueDate, today)}${nextService.nextDueOdometer ? ` or at ${number(nextService.nextDueOdometer)} km` : ''}`
              : nextService?.nextDueOdometer
                ? `${number(Math.max(nextService.nextDueOdometer - vehicle.odometer, 0))} km to go`
                : 'Add a service with a next-due date'
          }
          icon={Wrench}
        />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader
              title="Maintenance history"
              subtitle={`${money(maintYear)} spent in ${today.slice(0, 4)}`}
              icon={Wrench}
              action={
                <Button size="sm" variant="secondary" icon={Plus} onClick={() => setDialog({ kind: 'service' })}>
                  Add service
                </Button>
              }
            />
            {maint.length ? (
              <ul className="divide-y divide-slate-100">
                {maint.map((m) => (
                  <li key={m.id} className="flex items-start justify-between gap-4 px-5 py-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-slate-900">{m.title}</span>
                        <Badge>{maintenanceTypeLabel[m.type]}</Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {formatDateLong(m.date)} · {number(m.odometer)} km{m.serviceCentre && ` · ${m.serviceCentre}`}
                      </p>
                      {m.notes && <p className="mt-1 text-xs text-slate-600">{m.notes}</p>}
                    </div>
                    <span className="flex shrink-0 items-center gap-1">
                      <span className="tabular font-semibold text-slate-900">{money(m.cost)}</span>
                      <DeleteButton
                        ownerUserId={vehicle.ownerUserId}
                        label="Delete maintenance record"
                        onClick={() =>
                          confirm({
                            title: 'Delete this maintenance record?',
                            confirmLabel: 'Delete record',
                            onConfirm: () => deleteMaintenance(m.id),
                            message: `"${m.title}" on ${formatDateLong(m.date)} (${money(m.cost)}) will be removed from ${vehicle.name}'s history. This can't be undone.`,
                          })
                        }
                      />
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={Wrench} title="No service records yet">
                Log services, repairs and parts to keep a history and get next-service reminders.
              </EmptyState>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Fuel log"
              icon={Fuel}
              action={
                <Button size="sm" variant="secondary" icon={Plus} onClick={() => setDialog({ kind: 'fuel' })}>
                  Add fuel
                </Button>
              }
            />
            {fuel.length ? (
              <div className="relative overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                      <th className="px-5 py-2.5">Date</th>
                      <th className="px-5 py-2.5 text-right">{unit === 'L' ? 'Litres' : 'kWh'}</th>
                      <th className="px-5 py-2.5 text-right">₹ / {unit === 'L' ? 'litre' : 'kWh'}</th>
                      <th className="px-5 py-2.5 text-right">Total</th>
                      <th className="px-5 py-2.5 text-right">Odometer</th>
                      <th className="hidden px-5 py-2.5 md:table-cell">Station</th>
                      <th className="px-3 py-2.5" />
                    </tr>
                  </thead>
                  <tbody className="tabular divide-y divide-slate-100">
                    {fuel.map((f) => (
                      <tr key={f.id}>
                        <td className="whitespace-nowrap px-5 py-2.5 text-slate-800">
                          {formatDate(f.date)} {!f.fullTank && <Badge className="ml-1">partial</Badge>}
                        </td>
                        <td className="px-5 py-2.5 text-right">{f.litres.toFixed(1)}</td>
                        <td className="px-5 py-2.5 text-right">{(f.totalCost / f.litres).toFixed(2)}</td>
                        <td className="px-5 py-2.5 text-right font-medium text-slate-900">{money(f.totalCost)}</td>
                        <td className="px-5 py-2.5 text-right">{number(f.odometer)}</td>
                        <td className="hidden px-5 py-2.5 text-slate-500 md:table-cell">{f.station}</td>
                        <td className="px-3 py-1.5 text-right">
                          <DeleteButton
                            ownerUserId={vehicle.ownerUserId}
                            label="Delete fuel entry"
                            onClick={() =>
                              confirm({
                                title: 'Delete this fuel entry?',
                                confirmLabel: 'Delete entry',
                                onConfirm: () => deleteFuelLog(f.id),
                                message: `${f.litres.toFixed(1)} ${unit} for ${money(f.totalCost)} on ${formatDateLong(f.date)} will be removed. Average mileage will be recalculated. This can't be undone.`,
                              })
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState icon={Fuel} title="No fuel entries yet">
                Log each fill to track spending and mileage.
              </EmptyState>
            )}
          </Card>
        </div>

        <Card className="self-start">
          <CardHeader
            title="Documents & renewals"
            icon={FileCheck2}
            action={
              <Button size="sm" variant="secondary" icon={Plus} onClick={() => setDialog({ kind: 'document' })}>
                Add
              </Button>
            }
          />
          {docs.length ? (
            <ul className="divide-y divide-slate-100">
              {docs.map((d) => {
                const expired = d.expiresOn < today
                const soon = d.expiresOn <= addDays(today, 30)
                return (
                  <li key={d.id} className="px-5 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900">{documentTypeLabel[d.type]}</span>
                      <span className="flex items-center gap-1">
                        <Badge tone={expired ? 'rose' : soon ? 'orange' : 'emerald'}>{expired ? 'Expired' : soon ? relativeDay(d.expiresOn, today) : 'Valid'}</Badge>
                        {soon && (
                          <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'document', doc: d })}>
                            Renew
                          </Button>
                        )}
                        <RowMenu
                          label={`More actions for ${documentTypeLabel[d.type]}`}
                          items={[
                            { label: 'Renew…', icon: RefreshCw, onClick: () => setDialog({ kind: 'document', doc: d }) },
                            {
                              label: 'Delete',
                              icon: Trash2,
                              danger: true,
                              separated: true,
                              disabled: !isOwner,
                              title: isOwner ? undefined : 'Only the owner can delete this',
                              onClick: () =>
                                confirm({
                                  title: `Delete ${documentTypeLabel[d.type].toLowerCase()} record?`,
                                  confirmLabel: 'Delete document',
                                  onConfirm: () => deleteVehicleDocument(d.id),
                                  message: `${d.label} (expires ${formatDateLong(d.expiresOn)}) will be removed and you'll no longer get renewal reminders for it. This can't be undone.`,
                                }),
                            },
                          ]}
                        />
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {d.label} · {expired ? 'expired' : 'until'} {formatDateLong(d.expiresOn)}
                    </p>
                    {d.reference && <p className="mt-0.5 text-xs text-slate-400">{d.reference}</p>}
                  </li>
                )
              })}
            </ul>
          ) : (
            <EmptyState icon={FileCheck2} title="No documents yet">
              Add insurance, PUC and registration to get reminders before they expire.
            </EmptyState>
          )}
        </Card>
      </div>

      {dialog?.kind === 'vehicle' && <VehicleFormModal vehicle={dialog.vehicle} onClose={close} onSaved={(id) => setParams({ v: id })} />}
      {dialog?.kind === 'fuel' && <FuelLogModal vehicle={vehicle} onClose={close} />}
      {dialog?.kind === 'service' && <MaintenanceModal vehicle={vehicle} onClose={close} />}
      {dialog?.kind === 'document' && <DocumentModal vehicle={vehicle} doc={dialog.doc} onClose={close} />}
      {confirmDialog}
    </>
  )
}
