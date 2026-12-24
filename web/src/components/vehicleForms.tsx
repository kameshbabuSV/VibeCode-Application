import { useState } from 'react'
import { addMonths, formatDateLong } from '../lib/dates'
import { documentTypeLabel, fuelTypeLabel, fuelUnit, maintenanceTypeLabel, number } from '../lib/format'
import { useStore } from '../store/AppStore'
import type { FuelType, Id, ISODate, MaintenanceType, Vehicle, VehicleDocument, VehicleDocumentType } from '../types'
import { ErrorText, OwnerField, PrivateField, useMembers } from './forms'
import { Button, Field, Input, Modal, MoneyInput, Select, Textarea, Toggle } from './ui'

// Forms for the Vehicle Companion. Each maps to an API endpoint we expect to
// build (e.g. addFuelLog → POST /api/vehicles/{id}/fuel).

const num = (v: string) => (v === '' ? '' : Number(v))

function PayerSelect({ value, onChange }: { value: Id; onChange: (v: Id) => void }) {
  const { raw } = useStore()
  const members = useMembers()
  if (members.length < 2) return null
  return (
    <Field label="Paid by">
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {members.map((u) => (
          <option key={u.id} value={u.id}>
            {u.id === raw.currentUserId ? 'You' : u.name}
          </option>
        ))}
      </Select>
    </Field>
  )
}

function Footer({ onClose, onSave, label }: { onClose: () => void; onSave: () => void; label: string }) {
  return (
    <>
      <Button variant="secondary" onClick={onClose}>
        Cancel
      </Button>
      <Button onClick={onSave}>{label}</Button>
    </>
  )
}

// ---------------------------------------------------------------- Vehicle

export function VehicleFormModal({ vehicle, onClose, onSaved }: { vehicle?: Vehicle; onClose: () => void; onSaved?: (id: Id) => void }) {
  const { raw, today, saveVehicle } = useStore()
  const members = useMembers()
  const [name, setName] = useState(vehicle?.name ?? '')
  const [type, setType] = useState<Vehicle['type']>(vehicle?.type ?? 'car')
  const [registration, setRegistration] = useState(vehicle?.registration ?? '')
  const [makeModel, setMakeModel] = useState(vehicle?.makeModel ?? '')
  const [purchaseDate, setPurchaseDate] = useState<ISODate>(vehicle?.purchaseDate ?? today)
  const [fuelType, setFuelType] = useState<FuelType>(vehicle?.fuelType ?? 'petrol')
  const [odometer, setOdometer] = useState<number | ''>(vehicle?.odometer ?? '')
  const [responsible, setResponsible] = useState<Id>(vehicle?.responsibleUserId ?? raw.currentUserId)
  const [isPrivate, setIsPrivate] = useState(!!vehicle?.isPrivate)
  const [owner, setOwner] = useState<Id>(vehicle?.ownerUserId ?? raw.currentUserId)
  const [error, setError] = useState('')

  const save = () => {
    if (!name.trim()) return setError('Give the vehicle a name, e.g. “Family car”.')
    if (!registration.trim()) return setError('Enter the registration number.')
    if (odometer === '' || odometer < 0) return setError('Enter the current odometer reading.')
    if (vehicle && odometer < vehicle.odometer) return setError(`Odometer can’t go below the last recorded ${number(vehicle.odometer)} km.`)
    const id = saveVehicle(
      {
        name: name.trim(),
        type,
        registration: registration.trim().toUpperCase(),
        makeModel: makeModel.trim(),
        purchaseDate,
        fuelType,
        odometer,
        ownerUserId: owner,
        responsibleUserId: responsible,
        isPrivate,
      },
      vehicle?.id,
    )
    onSaved?.(id)
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={vehicle ? `Edit ${vehicle.name}` : 'Add a vehicle'} footer={<Footer onClose={onClose} onSave={save} label={vehicle ? 'Save changes' : 'Add vehicle'} />}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Family car" autoFocus />
        </Field>
        <Field label="Type">
          <Select value={type} onChange={(e) => setType(e.target.value as Vehicle['type'])}>
            <option value="car">Car</option>
            <option value="bike">Bike / scooter</option>
          </Select>
        </Field>
        <Field label="Registration number">
          <Input value={registration} onChange={(e) => setRegistration(e.target.value)} placeholder="KA 01 AB 1234" />
        </Field>
        <Field label="Make & model">
          <Input value={makeModel} onChange={(e) => setMakeModel(e.target.value)} placeholder="e.g. Maruti Baleno" />
        </Field>
        <Field label="Fuel">
          <Select value={fuelType} onChange={(e) => setFuelType(e.target.value as FuelType)}>
            {Object.entries(fuelTypeLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Purchase date">
          <Input type="date" value={purchaseDate} max={today} onChange={(e) => setPurchaseDate(e.target.value)} />
        </Field>
        <Field label="Odometer (km)" hint={vehicle ? 'Fuel and service entries also update this.' : undefined}>
          <Input type="number" inputMode="numeric" min={0} value={odometer} onChange={(e) => setOdometer(num(e.target.value))} />
        </Field>
        <PrivateField checked={isPrivate} onChange={setIsPrivate} ownerUserId={vehicle?.ownerUserId} what="this vehicle, its fuel, service and documents" className="sm:col-span-2" />
        <OwnerField value={owner} onChange={setOwner} savedOwner={vehicle?.ownerUserId} isPrivate={isPrivate} className="sm:col-span-2" />
        {members.length > 1 && !isPrivate && (
          <Field label="Responsible" hint="Who looks after servicing and renewals.">
            <Select value={responsible} onChange={(e) => setResponsible(e.target.value)}>
              {members.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === raw.currentUserId ? `${u.name} (you)` : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

// ---------------------------------------------------------------- Fuel

export function FuelLogModal({ vehicle, onClose }: { vehicle: Vehicle; onClose: () => void }) {
  const { raw, today, addFuelLog } = useStore()
  const unit = fuelUnit(vehicle.fuelType)
  const [date, setDate] = useState<ISODate>(today)
  const [quantity, setQuantity] = useState<number | ''>('')
  const [total, setTotal] = useState<number | ''>('')
  const [odometer, setOdometer] = useState<number | ''>('')
  const [fullTank, setFullTank] = useState(true)
  const [station, setStation] = useState('')
  const [paidBy, setPaidBy] = useState<Id>(raw.currentUserId)
  const [error, setError] = useState('')

  const save = () => {
    if (quantity === '' || quantity <= 0) return setError(`Enter how many ${unit === 'L' ? 'litres' : 'kWh'} you filled.`)
    if (total === '' || total <= 0) return setError('Enter the total amount paid.')
    if (odometer === '' || odometer <= 0) return setError('Enter the odometer reading at the fill.')
    addFuelLog({ vehicleId: vehicle.id, date, litres: quantity, totalCost: total, odometer, fullTank, station: station.trim() || undefined, paidByUserId: paidBy })
    onClose()
  }

  const perUnit = quantity && total ? total / quantity : undefined

  return (
    <Modal
      open
      onClose={onClose}
      title={`Add fuel · ${vehicle.name}`}
      description={`Last odometer reading: ${number(vehicle.odometer)} km`}
      footer={<Footer onClose={onClose} onSave={save} label="Add entry" />}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Date">
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Odometer (km)">
          <Input type="number" inputMode="numeric" min={0} value={odometer} onChange={(e) => setOdometer(num(e.target.value))} placeholder={String(vehicle.odometer)} autoFocus />
        </Field>
        <Field label={unit === 'L' ? 'Litres' : 'kWh'}>
          <Input type="number" inputMode="decimal" min={0} step="0.01" value={quantity} onChange={(e) => setQuantity(num(e.target.value))} />
        </Field>
        <Field label="Total paid" hint={perUnit ? `≈ ₹${perUnit.toFixed(2)} per ${unit === 'L' ? 'litre' : 'kWh'}` : undefined}>
          <MoneyInput value={total} onChange={setTotal} />
        </Field>
        <Field label="Station (optional)">
          <Input value={station} onChange={(e) => setStation(e.target.value)} />
        </Field>
        <PayerSelect value={paidBy} onChange={setPaidBy} />
        <div className="sm:col-span-2">
          <Toggle checked={fullTank} onChange={setFullTank} label="Filled to full" description="Mileage is worked out between full fills; partial fills are added to the next one." />
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

// ---------------------------------------------------------------- Maintenance

export function MaintenanceModal({ vehicle, onClose }: { vehicle: Vehicle; onClose: () => void }) {
  const { raw, today, addMaintenance } = useStore()
  const [type, setType] = useState<MaintenanceType>('service')
  const [title, setTitle] = useState('')
  const [date, setDate] = useState<ISODate>(today)
  const [odometer, setOdometer] = useState<number | ''>(vehicle.odometer)
  const [cost, setCost] = useState<number | ''>('')
  const [centre, setCentre] = useState('')
  const [notes, setNotes] = useState('')
  const [nextDate, setNextDate] = useState<ISODate | ''>('')
  const [nextKm, setNextKm] = useState<number | ''>('')
  const [paidBy, setPaidBy] = useState<Id>(raw.currentUserId)
  const [error, setError] = useState('')

  const save = () => {
    if (odometer === '' || odometer <= 0) return setError('Enter the odometer reading at the service.')
    if (cost === '' || cost < 0) return setError('Enter the cost (0 if it was free).')
    if (nextDate && nextDate <= date) return setError('The next service date should be after this one.')
    if (nextKm !== '' && nextKm <= odometer) return setError('The next service reading should be above this one.')
    addMaintenance({
      vehicleId: vehicle.id,
      type,
      title: title.trim() || maintenanceTypeLabel[type],
      date,
      odometer,
      cost,
      serviceCentre: centre.trim() || undefined,
      notes: notes.trim() || undefined,
      nextDueDate: nextDate || undefined,
      nextDueOdometer: nextKm === '' ? undefined : nextKm,
      paidByUserId: paidBy,
    })
    onClose()
  }

  return (
    <Modal open onClose={onClose} title={`Add service · ${vehicle.name}`} size="lg" footer={<Footer onClose={onClose} onSave={save} label="Add record" />}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Type">
          <Select
            value={type}
            onChange={(e) => {
              const t = e.target.value as MaintenanceType
              setType(t)
              // Suggest the usual interval for a periodic service.
              if (t === 'service' && !nextDate) setNextDate(addMonths(date, 6))
            }}
          >
            {Object.entries(maintenanceTypeLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Title (optional)">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={maintenanceTypeLabel[type]} />
        </Field>
        <Field label="Date">
          <Input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Odometer (km)">
          <Input type="number" inputMode="numeric" min={0} value={odometer} onChange={(e) => setOdometer(num(e.target.value))} />
        </Field>
        <Field label="Cost">
          <MoneyInput value={cost} onChange={setCost} autoFocus />
        </Field>
        <Field label="Service centre (optional)">
          <Input value={centre} onChange={(e) => setCentre(e.target.value)} />
        </Field>
        <PayerSelect value={paidBy} onChange={setPaidBy} />
        <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 p-3 sm:col-span-2 sm:grid-cols-2">
          <p className="text-sm font-medium text-slate-700 sm:col-span-2">Next due (optional) — whichever comes first</p>
          <Field label="Date">
            <Input type="date" value={nextDate} min={date} onChange={(e) => setNextDate(e.target.value)} />
          </Field>
          <Field label="Odometer (km)">
            <Input type="number" inputMode="numeric" min={0} value={nextKm} onChange={(e) => setNextKm(num(e.target.value))} placeholder={odometer ? String(Number(odometer) + 10000) : ''} />
          </Field>
        </div>
        <Field label="Notes (optional)" className="sm:col-span-2">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}

// ---------------------------------------------------------------- Documents

export function DocumentModal({ vehicle, doc, onClose }: { vehicle: Vehicle; doc?: VehicleDocument; onClose: () => void }) {
  const { today, saveVehicleDocument } = useStore()
  const [type, setType] = useState<VehicleDocumentType>(doc?.type ?? 'insurance')
  const [label, setLabel] = useState(doc?.label ?? '')
  // Renewing: start from a year after the old expiry (6 months for PUC).
  const [expiresOn, setExpiresOn] = useState<ISODate>(doc ? addMonths(doc.expiresOn, doc.type === 'puc' ? 6 : 12) : addMonths(today, 12))
  const [reference, setReference] = useState(doc?.reference ?? '')
  const [error, setError] = useState('')

  const save = () => {
    if (!expiresOn) return setError('Enter the expiry date.')
    if (doc && expiresOn <= doc.expiresOn) return setError('The new expiry should be after the current one.')
    saveVehicleDocument(
      { vehicleId: vehicle.id, type, label: label.trim() || documentTypeLabel[type], expiresOn, reference: reference.trim() || undefined },
      doc?.id,
    )
    onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={doc ? `Renew ${documentTypeLabel[doc.type].toLowerCase()} · ${vehicle.name}` : `Add document · ${vehicle.name}`}
      description={doc ? `Currently valid until ${formatDateLong(doc.expiresOn)}. Reminders move to the new date.` : 'You’ll get reminders 30 and 7 days before it expires.'}
      footer={<Footer onClose={onClose} onSave={save} label={doc ? 'Save renewal' : 'Add document'} />}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Document">
          <Select value={type} onChange={(e) => setType(e.target.value as VehicleDocumentType)} disabled={!!doc}>
            {Object.entries(documentTypeLabel).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Label (optional)">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={type === 'insurance' ? 'e.g. ICICI Lombard comprehensive' : documentTypeLabel[type]} />
        </Field>
        <Field label={doc ? 'New expiry date' : 'Expires on'}>
          <Input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} autoFocus />
        </Field>
        <Field label="Policy / certificate no. (optional)">
          <Input value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
      </div>
      <ErrorText>{error}</ErrorText>
    </Modal>
  )
}
