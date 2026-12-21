import { AlertTriangle, BarChart3, ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import {
  addDays,
  addMonths,
  endOfMonth,
  formatDate,
  formatDateLong,
  formatMonth,
  startOfMonth,
} from "../lib/dates";
import { exportSpendingSummary, exportUpiRange } from "../lib/export";
import { money } from "../lib/format";
import {
  countsAsSpending,
  spendingByCategory,
  spendingPeriods,
  upiCategories,
  upiCategoryColor,
  upiCategoryLabel,
  weekStartOf,
  type PeriodTotal,
} from "../lib/upi";
import { useStore } from "../store/AppStore";
import type { ISODate } from "../types";
import { ExportMenu } from "./ExportMenu";
import {
  Button,
  Card,
  CardHeader,
  Chips,
  EmptyState,
  Field,
  Input,
  Select,
  cx,
} from "./ui";

type View = "week" | "month" | "category";
type Preset =
  | "this-week"
  | "this-month"
  | "last-month"
  | "last-3"
  | "last-6"
  | "this-year"
  | "all"
  | "custom";

const presetLabels: Record<Preset, string> = {
  "this-week": "This week",
  "this-month": "This month",
  "last-month": "Last month",
  "last-3": "Last 3 months",
  "last-6": "Last 6 months",
  "this-year": "This year",
  all: "All time",
  custom: "Custom dates",
};

function presetRange(
  p: Preset,
  today: ISODate,
  earliest: ISODate,
): [ISODate, ISODate] | null {
  switch (p) {
    case "this-week":
      return [weekStartOf(today), today];
    case "this-month":
      return [startOfMonth(today), today];
    case "last-month": {
      const s = addMonths(startOfMonth(today), -1);
      return [s, endOfMonth(s)];
    }
    case "last-3":
      return [addMonths(startOfMonth(today), -2), today];
    case "last-6":
      return [addMonths(startOfMonth(today), -5), today];
    case "this-year":
      return [`${today.slice(0, 4)}-01-01`, today];
    case "all":
      return [earliest < today ? earliest : today, today];
    default:
      return null;
  }
}

/** Week-wise, month-wise and category totals of confirmed UPI spending between two dates, with CSV export. */
export function UpiReport({ onReview }: { onReview: () => void }) {
  const { data, today } = useStore();
  const all = data.upiTransactions;
  const earliest = useMemo(
    () => all.reduce((min, t) => (t.date < min ? t.date : min), today),
    [all, today],
  );
  const [view, setView] = useState<View>("week");
  const [preset, setPreset] = useState<Preset>("last-3");
  const [[from, to], setRange] = useState<[ISODate, ISODate]>(() =>
    presetRange("last-3", today, earliest)!,
  );
  const [open, setOpen] = useState<string | null>(null);

  const choosePreset = (p: Preset) => {
    setPreset(p);
    const r = presetRange(p, today, earliest);
    if (r) setRange(r);
  };
  const setDate = (which: "from" | "to", value: string) => {
    if (!value) return;
    setPreset("custom");
    setRange(which === "from" ? [value, to] : [from, value]);
  };

  const valid = from <= to;
  const inRange = all.filter((t) => t.date >= from && t.date <= to);
  const counted = inRange.filter(countsAsSpending);
  const total = counted.reduce((s, t) => s + t.amount, 0);
  const pending = inRange.filter(
    (t) => t.reviewStatus === "needs-review" && t.direction === "debit",
  );
  const periods =
    valid && view !== "category" ? spendingPeriods(all, from, to, view) : [];
  const shown = [...periods].reverse(); // newest first
  const max = Math.max(1, ...periods.map((p) => p.total));
  const breakdown = spendingByCategory(inRange);
  const periodCount = view === "category" ? 0 : periods.length;

  return (
    <Card>
      <CardHeader
        title="Spending report"
        subtitle={
          valid
            ? `${formatDateLong(from)} – ${formatDateLong(to)}`
            : "Choose a valid date range"
        }
        icon={BarChart3}
        action={
          valid && (
            <ExportMenu
              options={[
                {
                  label: "Week-wise totals",
                  hint: `${spendingPeriods(all, from, to, "week").length} weeks`,
                  run: () => exportSpendingSummary(data, from, to, "week"),
                },
                {
                  label: "Month-wise totals",
                  hint: `${spendingPeriods(all, from, to, "month").length} months`,
                  run: () => exportSpendingSummary(data, from, to, "month"),
                },
                {
                  label: "All payments in these dates",
                  hint: `${inRange.length}`,
                  run: () => exportUpiRange(data, from, to),
                },
              ]}
            />
          )
        }
      />

      <div className="space-y-3 border-b border-slate-100 px-5 py-4">
        <Chips<View>
          value={view}
          onChange={(v) => (setView(v), setOpen(null))}
          options={[
            { value: "week", label: "Week-wise" },
            { value: "month", label: "Month-wise" },
            { value: "category", label: "By category" },
          ]}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Period">
            <Select
              value={preset}
              onChange={(e) => choosePreset(e.target.value as Preset)}
            >
              {(Object.keys(presetLabels) as Preset[]).map((p) => (
                <option key={p} value={p}>
                  {presetLabels[p]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="From">
            <Input
              type="date"
              value={from}
              max={to}
              onChange={(e) => setDate("from", e.target.value)}
            />
          </Field>
          <Field label="To">
            <Input
              type="date"
              value={to}
              min={from}
              onChange={(e) => setDate("to", e.target.value)}
            />
          </Field>
        </div>
      </div>

      {!valid ? (
        <p className="px-5 py-4 text-sm text-rose-600">
          The start date is after the end date.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-px border-b border-slate-100 bg-slate-100 sm:grid-cols-3">
            <Stat label="Total spent" value={money(total)} strong />
            <Stat label="Payments counted" value={String(counted.length)} />
            <Stat
              className="col-span-2 sm:col-span-1"
              label={
                view === "month"
                  ? "Average per month"
                  : view === "week"
                    ? "Average per week"
                    : "Average per day"
              }
              value={money(
                view === "category"
                  ? total / (dayCount(from, to) || 1)
                  : total / (periodCount || 1),
              )}
            />
          </dl>

          {pending.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-b border-amber-100 bg-amber-50 px-5 py-2.5 text-sm text-amber-800">
              <AlertTriangle className="size-4 shrink-0" />
              <span className="flex-1">
                {pending.length} payment{pending.length === 1 ? "" : "s"} (
                {money(pending.reduce((s, t) => s + t.amount, 0))}) in these
                dates still need a category and aren't counted yet.
              </span>
              <Button size="sm" variant="secondary" onClick={onReview}>
                Review now
              </Button>
            </div>
          )}

          {view === "category" ? (
            breakdown.length ? (
              <CategoryBars
                items={breakdown}
                total={total}
                className="px-5 py-4"
              />
            ) : (
              <EmptyState
                icon={BarChart3}
                title="No confirmed spending in these dates"
              />
            )
          ) : total === 0 ? (
            <EmptyState
              icon={BarChart3}
              title="No confirmed spending in these dates"
            />
          ) : (
            <ul className="divide-y divide-slate-100">
              {shown.map((p) => (
                <PeriodRow
                  key={p.start}
                  p={p}
                  view={view}
                  max={max}
                  open={open === p.start}
                  onToggle={() => setOpen(open === p.start ? null : p.start)}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

const dayCount = (from: ISODate, to: ISODate) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

function Stat({
  label,
  value,
  strong,
  className,
}: {
  label: string;
  value: string;
  strong?: boolean;
  className?: string;
}) {
  return (
    <div className={cx("bg-white px-5 py-3", className)}>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd
        className={cx(
          "tabular mt-0.5",
          strong
            ? "text-lg font-semibold text-slate-900"
            : "font-medium text-slate-800",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

function periodLabel(p: PeriodTotal, view: "week" | "month") {
  if (view === "month") {
    const full =
      p.start === startOfMonth(p.start) && p.end === endOfMonth(p.start);
    return {
      title: formatMonth(p.start),
      sub: full
        ? undefined
        : `${formatDate(p.start)} – ${formatDate(p.end)} only`,
    };
  }
  const sameYear = p.start.slice(0, 4) === p.end.slice(0, 4);
  const full = addDays(p.start, 6) === p.end;
  return {
    title: `${sameYear ? formatDate(p.start) : formatDateLong(p.start)} – ${formatDateLong(p.end)}`,
    sub: full ? undefined : "Part week",
  };
}

function PeriodRow({
  p,
  view,
  max,
  open,
  onToggle,
}: {
  p: PeriodTotal;
  view: "week" | "month";
  max: number;
  open: boolean;
  onToggle: () => void;
}) {
  const { title, sub } = periodLabel(p, view);
  const cats = upiCategories
    .filter((c) => p.byCategory[c.value])
    .map((c) => ({
      category: c.value,
      total: p.byCategory[c.value]!,
      count: 0,
    }));
  cats.sort((a, b) => b.total - a.total);
  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        disabled={!p.count}
        className="w-full px-5 py-3 text-left enabled:hover:bg-slate-50"
        aria-expanded={open}
      >
        <div className="flex items-baseline justify-between gap-3">
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium text-slate-800">
              {title}
            </span>
            <span className="text-xs text-slate-500">
              {p.count
                ? `${p.count} payment${p.count === 1 ? "" : "s"}`
                : "No spending"}
              {sub ? ` · ${sub}` : ""}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <span
              className={cx(
                "tabular text-sm font-semibold",
                p.total ? "text-slate-900" : "text-slate-400",
              )}
            >
              {money(p.total)}
            </span>
            {p.count > 0 && (
              <ChevronDown
                className={cx(
                  "size-4 text-slate-400 transition-transform",
                  open && "rotate-180",
                )}
              />
            )}
          </span>
        </div>
        {p.total > 0 && (
          // One bar per period, split by category; its length compares the period with the biggest one.
          <div
            className="mt-2 flex h-2 overflow-hidden rounded-full bg-slate-100"
            style={{ width: `${Math.max(4, (p.total / max) * 100)}%` }}
          >
            {cats.map((c) => (
              <span
                key={c.category}
                className={upiCategoryColor[c.category]}
                style={{ width: `${(c.total / p.total) * 100}%` }}
                title={`${upiCategoryLabel[c.category]}: ${money(c.total)}`}
              />
            ))}
          </div>
        )}
      </button>
      {open && (
        <CategoryBars
          items={cats}
          total={p.total}
          className="bg-slate-50/60 px-5 pb-4 pt-1"
        />
      )}
    </li>
  );
}

function CategoryBars({
  items,
  total,
  className,
}: {
  items: {
    category: (typeof upiCategories)[number]["value"];
    total: number;
    count: number;
  }[];
  total: number;
  className?: string;
}) {
  return (
    <ul className={cx("space-y-3", className)}>
      {items.map((c) => (
        <li key={c.category}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="flex items-center gap-2 text-slate-700">
              <span
                className={cx(
                  "size-2.5 rounded-full",
                  upiCategoryColor[c.category],
                )}
              />
              {upiCategoryLabel[c.category]}
              {c.count > 0 && (
                <span className="text-xs text-slate-400">{c.count}</span>
              )}
            </span>
            <span className="tabular font-medium text-slate-900">
              {money(c.total)}{" "}
              <span className="text-xs font-normal text-slate-400">
                {Math.round((c.total / total) * 100)}%
              </span>
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={cx(
                "h-full rounded-full",
                upiCategoryColor[c.category],
              )}
              style={{ width: `${(c.total / total) * 100}%` }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
