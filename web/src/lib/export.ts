import { frequencyOf, monthlyEquivalent, scheduleText, sipFrequencyLabel } from "./sip";
import type { AppData, Id } from "../types";
import {
  billCategoryLabel,
  frequencyLabel,
  fuelTypeLabel,
  paymentMethodLabel,
  savingsKindLabel,
} from "./format";
import {
  categorySourceLabel,
  countsAsSpending,
  reviewStatusLabel,
  spendingPeriods,
  upiCategories,
  upiCategoryLabel,
  weekStartOf,
  type Grouping,
} from "./upi";

export type CsvValue = string | number | boolean | null | undefined;

/**
 * Builds a CSV that opens cleanly in Excel / Google Sheets: UTF-8 BOM (so ₹ and names
 * survive), quoted fields, and text that starts with = + - @ is prefixed with ' so a
 * merchant name can never run as a spreadsheet formula.
 */
export function toCsv(columns: string[], rows: CsvValue[][]): string {
  const cell = (v: CsvValue) => {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
    if (typeof v === "boolean") return v ? "Yes" : "No";
    let s = v;
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return (
    "\uFEFF" + [columns, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")
  );
}

export function downloadFile(
  fileName: string,
  content: string,
  type = "text/csv;charset=utf-8",
) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(
  name: string,
  today: string,
  columns: string[],
  rows: CsvValue[][],
) {
  downloadFile(`kleanaspect-${name}-${today}.csv`, toCsv(columns, rows));
}

// ---------------------------------------------------------------- per-module exports

const person = (data: AppData) => {
  const names = new Map(data.users.map((u) => [u.id, u.name]));
  return (id: Id | undefined) =>
    id ? (names.get(id) ?? "Removed profile") : "";
};

export function exportBills(data: AppData, today: string) {
  const who = person(data);
  downloadCsv(
    "bills",
    today,
    [
      "Name",
      "Category",
      "Amount",
      "Amount type",
      "Repeats",
      "Starts",
      "Ends",
      "Payment method",
      "Priority",
      "Status",
      "Owner",
      "Responsible",
      "Notes",
    ],
    data.bills.map((b) => [
      b.name,
      billCategoryLabel[b.category],
      b.amount,
      b.amountType,
      b.recurrence.frequency === "custom"
        ? `Every ${b.recurrence.intervalDays} days`
        : frequencyLabel[b.recurrence.frequency],
      b.recurrence.startDate,
      b.recurrence.endDate,
      b.paymentMethod ? paymentMethodLabel[b.paymentMethod] : "",
      b.priority,
      b.status,
      who(b.ownerUserId),
      who(b.responsibleUserId),
      b.notes,
    ]),
  );
}

/** Every recorded payment (bills and subscription renewals), newest first. */
export function exportPayments(
  data: AppData,
  today: string,
  kind?: "bill" | "subscription",
) {
  const who = person(data);
  const bills = new Map(data.bills.map((b) => [b.id, b.name]));
  const subs = new Map(data.subscriptions.map((s) => [s.id, s.name]));
  const occ = new Map(data.occurrences.map((o) => [o.id, o.dueDate]));
  const rows = data.payments
    .filter((p) => !kind || p.itemKind === kind)
    .sort((a, b) => b.paidOn.localeCompare(a.paidOn))
    .map((p) => [
      p.paidOn,
      p.itemKind === "bill" ? "Bill" : "Subscription",
      (p.itemKind === "bill" ? bills.get(p.itemId) : subs.get(p.itemId)) ??
        "Deleted item",
      p.occurrenceId ? occ.get(p.occurrenceId) : "",
      p.amount,
      p.method ? paymentMethodLabel[p.method] : "",
      who(p.paidByUserId),
      p.note,
      p.receipt ? p.receipt.fileName : "",
    ]);
  downloadCsv(
    kind === "subscription" ? "renewals" : "payments",
    today,
    [
      "Paid on",
      "Type",
      "Item",
      "For period due",
      "Amount",
      "Method",
      "Paid by",
      "Note",
      "Receipt",
    ],
    rows,
  );
}

export function exportSubscriptions(data: AppData, today: string) {
  const who = person(data);
  downloadCsv(
    "subscriptions",
    today,
    [
      "Name",
      "Category",
      "Price",
      "Billing cycle",
      "Next renewal",
      "Trial ends",
      "Auto-renew",
      "Payment method",
      "Status",
      "Owner",
      "Responsible",
      "Notes",
    ],
    data.subscriptions.map((s) => [
      s.name,
      s.category,
      s.price,
      s.billingCycle,
      s.nextRenewalDate,
      s.trialEndsOn,
      s.autoRenew,
      s.paymentMethod ? paymentMethodLabel[s.paymentMethod] : "",
      s.status,
      who(s.ownerUserId),
      who(s.responsibleUserId),
      s.notes,
    ]),
  );
}

export function exportVehicles(data: AppData, today: string) {
  const who = person(data);
  downloadCsv(
    "vehicles",
    today,
    [
      "Name",
      "Type",
      "Registration",
      "Make & model",
      "Purchased",
      "Fuel",
      "Odometer (km)",
      "Owner",
      "Responsible",
    ],
    data.vehicles.map((v) => [
      v.name,
      v.type,
      v.registration,
      v.makeModel,
      v.purchaseDate,
      fuelTypeLabel[v.fuelType],
      v.odometer,
      who(v.ownerUserId),
      who(v.responsibleUserId),
    ]),
  );
}

export function exportFuelLogs(data: AppData, today: string) {
  const who = person(data);
  const vehicles = new Map(data.vehicles.map((v) => [v.id, v]));
  downloadCsv(
    "fuel-log",
    today,
    [
      "Date",
      "Vehicle",
      "Quantity",
      "Unit",
      "Total cost",
      "Odometer (km)",
      "Full tank",
      "Station",
      "Paid by",
    ],
    [...data.fuelLogs]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((f) => {
        const v = vehicles.get(f.vehicleId);
        return [
          f.date,
          v?.name ?? "Deleted vehicle",
          f.litres,
          v?.fuelType === "electric" ? "kWh" : "litres",
          f.totalCost,
          f.odometer,
          f.fullTank,
          f.station,
          who(f.paidByUserId ?? v?.responsibleUserId),
        ];
      }),
  );
}

export function exportMaintenance(data: AppData, today: string) {
  const who = person(data);
  const vehicles = new Map(data.vehicles.map((v) => [v.id, v]));
  downloadCsv(
    "vehicle-service",
    today,
    [
      "Date",
      "Vehicle",
      "Type",
      "Work done",
      "Cost",
      "Odometer (km)",
      "Service centre",
      "Next due date",
      "Next due (km)",
      "Paid by",
      "Notes",
    ],
    [...data.maintenance]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((m) => {
        const v = vehicles.get(m.vehicleId);
        return [
          m.date,
          v?.name ?? "Deleted vehicle",
          m.type,
          m.title,
          m.cost,
          m.odometer,
          m.serviceCentre,
          m.nextDueDate,
          m.nextDueOdometer,
          who(m.paidByUserId ?? v?.responsibleUserId),
          m.notes,
        ];
      }),
  );
}

export function exportVehicleDocuments(data: AppData, today: string) {
  const vehicles = new Map(data.vehicles.map((v) => [v.id, v.name]));
  downloadCsv(
    "vehicle-documents",
    today,
    ["Vehicle", "Document", "Label", "Expires on", "Reference"],
    data.vehicleDocuments.map((d) => [
      vehicles.get(d.vehicleId) ?? "Deleted vehicle",
      d.type,
      d.label,
      d.expiresOn,
      d.reference,
    ]),
  );
}

export function exportSavingsGoals(data: AppData, today: string) {
  const who = person(data);
  downloadCsv(
    "savings-goals",
    today,
    [
      "Name",
      "Kind",
      "Target",
      "Instalment",
      "Frequency",
      "Schedule",
      "Per month",
      "Target date",
      "Status",
      "Saved so far",
      "SIP current value",
      "Folio",
      "Owner",
      "Responsible",
    ],
    data.savingsGoals.map((g) => {
      const saved = data.savingsTransactions
        .filter((t) => t.goalId === g.id)
        .reduce(
          (s, t) => s + (t.type === "contribution" ? t.amount : -t.amount),
          0,
        );
      return [
        g.name,
        savingsKindLabel[g.kind],
        g.targetAmount || "",
        g.plannedMonthly,
        sipFrequencyLabel[frequencyOf(g)],
        scheduleText(g, "").trim(),
        Math.round(monthlyEquivalent(g)),
        g.targetDate,
        g.status,
        saved,
        g.currentValue,
        g.folio,
        who(g.ownerUserId),
        who(g.responsibleUserId),
      ];
    }),
  );
}

export function exportSavingsTransactions(data: AppData, today: string) {
  const who = person(data);
  const goals = new Map(data.savingsGoals.map((g) => [g.id, g.name]));
  downloadCsv(
    "savings-transactions",
    today,
    ["Date", "Goal / SIP", "Type", "Amount", "By", "Note"],
    [...data.savingsTransactions]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((t) => [
        t.date,
        goals.get(t.goalId) ?? "Deleted goal",
        t.type,
        t.amount,
        who(t.byUserId),
        t.note,
      ]),
  );
}

export function exportUpiTransactions(
  data: AppData,
  today: string,
  list = data.upiTransactions,
) {
  const who = person(data);
  downloadCsv(
    "upi-payments",
    today,
    [
      "Date",
      "Time",
      "Merchant",
      "Original narration",
      "Amount",
      "Direction",
      "Category",
      "Category source",
      "Status",
      "UPI reference",
      "Account",
      "Person",
      "Note",
    ],
    [...list]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((t) => [
        t.date,
        t.time,
        t.merchantNormalised,
        t.merchantRaw,
        t.amount,
        t.direction,
        upiCategoryLabel[t.category],
        categorySourceLabel[t.categorySource],
        reviewStatusLabel[t.reviewStatus],
        t.upiReference,
        t.accountLabel,
        who(t.paidByUserId),
        t.note,
      ]),
  );
}

export function exportMerchantRules(data: AppData, today: string) {
  downloadCsv(
    "merchant-rules",
    today,
    ["Merchant", "Category", "Active", "Created", "Updated"],
    data.merchantMappings.map((m) => [
      m.merchantKey,
      upiCategoryLabel[m.category],
      m.isActive,
      m.createdAt.slice(0, 10),
      m.updatedAt.slice(0, 10),
    ]),
  );
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Week-wise or month-wise spending between two dates: one row per period, a column per category.
 * Only confirmed outgoing payments count (same rule as the totals on screen).
 */
export function exportSpendingSummary(
  data: AppData,
  from: string,
  to: string,
  grouping: Grouping,
) {
  const periods = spendingPeriods(data.upiTransactions, from, to, grouping);
  const cats = upiCategories.filter(
    (c) =>
      c.value !== "transfers" && periods.some((p) => p.byCategory[c.value]),
  );
  const label = grouping === "week" ? "Week" : "Month";
  const rows: CsvValue[][] = periods.map((p) => [
    grouping === "week" ? `${p.start} to ${p.end}` : p.start.slice(0, 7),
    p.start,
    p.end,
    ...cats.map((c) => round2(p.byCategory[c.value] ?? 0)),
    round2(p.total),
    p.count,
  ]);
  rows.push([
    "Total",
    from,
    to,
    ...cats.map((c) =>
      round2(periods.reduce((s, p) => s + (p.byCategory[c.value] ?? 0), 0)),
    ),
    round2(periods.reduce((s, p) => s + p.total, 0)),
    periods.reduce((s, p) => s + p.count, 0),
  ]);
  downloadFile(
    `kleanaspect-upi-${grouping}-wise-${from}-to-${to}.csv`,
    toCsv(
      [
        label,
        "From",
        "To",
        ...cats.map((c) => c.label),
        "Total spent",
        "Payments",
      ],
      rows,
    ),
  );
}

/** Every UPI payment between two dates, with the week and month it falls in. */
export function exportUpiRange(data: AppData, from: string, to: string) {
  const who = person(data);
  const list = data.upiTransactions
    .filter((t) => t.date >= from && t.date <= to)
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.time ?? "").localeCompare(b.time ?? ""),
    );
  downloadFile(
    `kleanaspect-upi-payments-${from}-to-${to}.csv`,
    toCsv(
      [
        "Date",
        "Time",
        "Week starting",
        "Month",
        "Merchant",
        "Original narration",
        "Amount",
        "Direction",
        "Category",
        "Status",
        "Counted as spending",
        "UPI reference",
        "Account",
        "Person",
        "Note",
      ],
      list.map((t) => [
        t.date,
        t.time,
        weekStartOf(t.date),
        t.date.slice(0, 7),
        t.merchantNormalised,
        t.merchantRaw,
        t.amount,
        t.direction,
        upiCategoryLabel[t.category],
        reviewStatusLabel[t.reviewStatus],
        countsAsSpending(t) ? "Yes" : "No",
        t.upiReference,
        t.accountLabel,
        who(t.paidByUserId),
        t.note,
      ]),
    ),
  );
}
