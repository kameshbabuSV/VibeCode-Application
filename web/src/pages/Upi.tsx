import {
  AlertTriangle,
  BookMarked,
  CalendarDays,
  Check,
  CircleSlash,
  FileSpreadsheet,
  HandCoins,
  IndianRupee,
  Plus,
  RotateCcw,
  Search,
  Smartphone,
  Trash2,
  Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ExportMenu } from "../components/ExportMenu";
import { RowMenu } from "../components/RowMenu";
import {
  CategorySelect,
  ImportStatementModal,
  RememberPrompt,
  UpiEntryModal,
} from "../components/upiForms";
import { UpiReport } from "../components/UpiReport";
import { UpiMatches } from "../components/UpiMatches";
import { BudgetsCard } from "../components/Budgets";
import { SetForModal, useHouseholdMembers } from "../components/settleForms";
import { canSetUpiFor, creditFromMember, usualFor } from "../lib/settle";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  PageHeader,
  Person,
  PersonName,
  Select,
  StatCard,
  Tabs,
  Toggle,
  cx,
  useConfirm,
  PrivateMark,
} from "../components/ui";
import { addDays, formatDate, formatMonth, startOfMonth } from "../lib/dates";
import { exportMerchantRules, exportUpiTransactions } from "../lib/export";
import { money } from "../lib/format";
import {
  categorySourceLabel,
  countsAsSpending,
  spendingByCategory,
  upiCategories,
  upiCategoryColor,
  upiCategoryLabel,
} from "../lib/upi";
import { useStore } from "../store/AppStore";
import type { Id, SettleEntry, UpiCategory, UpiTransaction } from "../types";

type View = "review" | "all" | "excluded";

const statusTone = {
  "needs-review": "amber",
  confirmed: "emerald",
  excluded: "slate",
} as const;
const statusText = {
  "needs-review": "Needs review",
  confirmed: "Confirmed",
  excluded: "Excluded",
} as const;

export function UpiPayments() {
  const {
    data,
    today,
    updateUpiTransactions,
    deleteUpiTransactions,
    setUpiFor,
    recordUpiRepayment,
  } = useStore();
  // "For" (Settle up) on UPI rows needs someone else in the household.
  const members = useHouseholdMembers();
  const shared = members.length > 1;
  const [forIds, setForIds] = useState<Id[] | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const [dialog, setDialog] = useState<"import" | "add" | null>(null);
  const all = data.upiTransactions;
  const reviewCount = all.filter(
    (t) => t.reviewStatus === "needs-review",
  ).length;
  const [params] = useSearchParams();
  const [view, setView] = useState<View>(
    reviewCount && !params.get("q") ? "review" : "all",
  );
  const [section, setSection] = useState<"payments" | "report">("payments");
  const [month, setMonth] = useState<string>(
    params.get("m") ?? today.slice(0, 7),
  );
  const [category, setCategory] = useState<UpiCategory | "">("");
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [selected, setSelected] = useState<Set<Id>>(new Set());
  const [prompt, setPrompt] = useState<{
    merchantKey: string;
    category: UpiCategory;
  } | null>(null);

  const months = useMemo(() => {
    const set = new Set(all.map((t) => t.date.slice(0, 7)));
    set.add(today.slice(0, 7));
    return [...set].sort().reverse();
  }, [all, today]);

  // Spending figures only ever use confirmed outgoing payments.
  const spent = (from: string, to = today) =>
    all
      .filter((t) => countsAsSpending(t) && t.date >= from && t.date <= to)
      .reduce((s, t) => s + t.amount, 0);
  const weekStart = addDays(
    today,
    -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7),
  ); // Monday
  const monthList = all.filter((t) => t.date.startsWith(month));
  const breakdown = spendingByCategory(monthList);
  const monthTotal = breakdown.reduce((s, c) => s + c.total, 0);

  const q = query.trim().toUpperCase();
  const rows = all
    .filter((t) =>
      view === "review"
        ? t.reviewStatus === "needs-review"
        : view === "excluded"
          ? t.reviewStatus === "excluded"
          : true,
    )
    .filter((t) => view === "review" || !month || t.date.startsWith(month))
    .filter((t) => !category || t.category === category)
    .filter(
      (t) =>
        !q ||
        t.merchantNormalised.includes(q) ||
        t.merchantRaw.toUpperCase().includes(q) ||
        (t.upiReference ?? "").includes(q),
    )
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (b.time ?? "").localeCompare(a.time ?? "") ||
        b.createdAt.localeCompare(a.createdAt),
    );

  const changeCategory = (t: UpiTransaction, c: UpiCategory) => {
    // Choosing a category is the user's confirmation (unless they chose "Uncategorized").
    updateUpiTransactions([t.id], {
      category: c,
      reviewStatus:
        t.direction === "credit"
          ? t.reviewStatus
          : c === "uncategorized"
            ? "needs-review"
            : t.reviewStatus === "excluded"
              ? "excluded"
              : "confirmed",
    });
    const hasRule = data.merchantMappings.some(
      (m) =>
        m.isActive &&
        m.merchantKey === t.merchantNormalised &&
        m.category === c,
    );
    setPrompt(
      c !== "uncategorized" && t.direction === "debit" && !hasRule
        ? { merchantKey: t.merchantNormalised, category: c }
        : null,
    );
  };

  const toggle = (id: Id, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  // Bulk actions only apply to ticked rows that are visible with the current filters.
  const visibleIds = new Set(rows.map((t) => t.id));
  const ids = [...selected].filter((id) => visibleIds.has(id));
  const allSelected = rows.length > 0 && ids.length === rows.length;
  const bulkCategory = (c: UpiCategory) => {
    updateUpiTransactions(ids, {
      category: c,
      reviewStatus: c === "uncategorized" ? "needs-review" : "confirmed",
    });
    setSelected(new Set());
  };
  const remove = (list: Id[]) => {
    const linked = data.settleEntries.filter(
      (e) => e.upiTransactionId && list.includes(e.upiTransactionId),
    ).length;
    confirm({
      title: `Delete ${list.length === 1 ? "this payment" : `${list.length} payments`}?`,
      message: `They disappear from your totals and reports. Re-importing the statement brings them back.${
        linked
          ? ` ${linked === 1 ? "Its Settle up entry is" : `${linked} Settle up entries are`} removed too, which changes who owes what.`
          : ""
      }`,
      confirmLabel: "Delete",
      tone: "danger",
      onConfirm: () => {
        deleteUpiTransactions(list);
        setSelected(new Set());
      },
    });
  };
  const forEligible = ids.filter((id) => {
    const t = all.find((x) => x.id === id);
    return t && canSetUpiFor(t);
  });

  return (
    <>
      <PageHeader
        title="UPI Payments"
        description="Everyday spending from your UPI statements, sorted into categories. Only confirmed payments count in totals."
        actions={
          // With no payments yet, the empty state below carries these actions.
          all.length > 0 && (
            <>
              <ExportMenu
                options={[
                  {
                    label: "Payments in this view",
                    hint: `${rows.length}`,
                    run: () => exportUpiTransactions(data, today, rows),
                  },
                  {
                    label: "All UPI payments",
                    hint: `${all.length}`,
                    run: () => exportUpiTransactions(data, today),
                  },
                  {
                    label: "Merchant rules",
                    hint: `${data.merchantMappings.length}`,
                    run: () => exportMerchantRules(data, today),
                  },
                ]}
              />
              <Button
                variant="secondary"
                icon={Plus}
                onClick={() => setDialog("add")}
              >
                Add payment
              </Button>
              <Button
                icon={FileSpreadsheet}
                onClick={() => setDialog("import")}
              >
                Import statement
              </Button>
            </>
          )
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatCard
          label="Today"
          value={money(spent(today))}
          icon={IndianRupee}
          tone="brand"
        />
        <StatCard
          label="This week"
          value={money(spent(weekStart))}
          hint="Since Monday"
          icon={CalendarDays}
        />
        <StatCard
          label="This month"
          value={money(spent(startOfMonth(today)))}
          hint={formatMonth(today)}
          icon={Wallet}
          tone="success"
        />
        <StatCard
          label="Needs review"
          value={reviewCount}
          hint={
            reviewCount
              ? "Not counted until you choose a category"
              : "All sorted"
          }
          icon={AlertTriangle}
          tone={reviewCount ? "danger" : "default"}
        />
      </div>

      {all.length === 0 ? (
        <Card className="mt-6">
          <EmptyState icon={Smartphone} title="No UPI payments yet">
            Import a PDF or CSV statement from your UPI app or bank. Known
            merchants are categorised automatically; anything unclear waits for
            you.
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button
                icon={FileSpreadsheet}
                onClick={() => setDialog("import")}
              >
                Import statement
              </Button>
              <Button
                variant="secondary"
                icon={Plus}
                onClick={() => setDialog("add")}
              >
                Add payment
              </Button>
            </div>
          </EmptyState>
        </Card>
      ) : (
        <>
          <UpiMatches className="mt-6" />
          <div className="mt-6">
            <Tabs
              value={section}
              onChange={setSection}
              tabs={[
                { value: "payments", label: "Payments" },
                { value: "report", label: "Spending report" },
              ]}
            />
          </div>
          {section === "report" ? (
            <div className="mt-6">
              <UpiReport
                onReview={() => (
                  setSection("payments"),
                  setView("review"),
                  setSelected(new Set())
                )}
              />
            </div>
          ) : (
            <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <div className="px-5 pt-2">
                  <Tabs
                    value={view}
                    onChange={(v) => {
                      setView(v);
                      setSelected(new Set());
                    }}
                    tabs={[
                      {
                        value: "review",
                        label: "Needs review",
                        count: reviewCount,
                      },
                      { value: "all", label: "All" },
                      {
                        value: "excluded",
                        label: "Excluded",
                        count: all.filter((t) => t.reviewStatus === "excluded")
                          .length,
                      },
                    ]}
                  />
                </div>
                <div className="grid grid-cols-1 gap-2 border-b border-slate-100 px-5 py-3 sm:grid-cols-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Merchant or reference"
                      className="pl-9"
                    />
                  </div>
                  <Select
                    value={view === "review" ? "" : month}
                    onChange={(e) => setMonth(e.target.value)}
                    disabled={view === "review"}
                    aria-label="Month"
                  >
                    {view === "review" && <option value="">All months</option>}
                    {months.map((m) => (
                      <option key={m} value={m}>
                        {formatMonth(`${m}-01`)}
                      </option>
                    ))}
                  </Select>
                  <Select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as UpiCategory | "")
                    }
                    aria-label="Category"
                  >
                    <option value="">All categories</option>
                    {upiCategories.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </Select>
                </div>

                {prompt && (
                  <RememberPrompt
                    merchantKey={prompt.merchantKey}
                    category={prompt.category}
                    onDone={() => setPrompt(null)}
                  />
                )}

                {ids.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-5 py-2 text-sm">
                    <input
                      type="checkbox"
                      aria-label={
                        allSelected
                          ? "Clear selection"
                          : `Select all ${rows.length} payments`
                      }
                      checked={allSelected}
                      ref={(el) => {
                        if (el) el.indeterminate = !allSelected;
                      }}
                      onChange={() =>
                        setSelected(
                          allSelected
                            ? new Set()
                            : new Set(rows.map((t) => t.id)),
                        )
                      }
                      className="size-4 rounded border-slate-300"
                    />
                    <span className="font-medium text-slate-700">
                      {ids.length} selected
                    </span>
                    {allSelected ? (
                      <button
                        type="button"
                        onClick={() => setSelected(new Set())}
                        className="text-xs font-medium text-brand-600 hover:text-brand-700"
                      >
                        Clear
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setSelected(new Set(rows.map((t) => t.id)))
                        }
                        className="text-xs font-medium text-brand-600 hover:text-brand-700"
                      >
                        Select all {rows.length}
                      </button>
                    )}
                    <CategorySelect
                      value="uncategorized"
                      onChange={bulkCategory}
                      compact
                      className="w-44"
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Check}
                      onClick={() => (
                        updateUpiTransactions(ids, {
                          reviewStatus: "confirmed",
                        }),
                        setSelected(new Set())
                      )}
                    >
                      Confirm
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={CircleSlash}
                      onClick={() => (
                        updateUpiTransactions(ids, {
                          reviewStatus: "excluded",
                        }),
                        setSelected(new Set())
                      )}
                    >
                      Exclude
                    </Button>
                    {shared && forEligible.length > 0 && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={HandCoins}
                        onClick={() => setForIds(ids)}
                      >
                        Set For…
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Trash2}
                      onClick={() => remove(ids)}
                    >
                      Delete
                    </Button>
                  </div>
                )}

                {rows.length ? (
                  <ul className="divide-y divide-slate-100">
                    {rows.map((t) => (
                      <UpiRow
                        key={t.id}
                        t={t}
                        selected={selected.has(t.id)}
                        onSelect={(on) => toggle(t.id, on)}
                        onCategory={(c) => changeCategory(t, c)}
                        onStatus={(s) =>
                          updateUpiTransactions([t.id], { reviewStatus: s })
                        }
                        onDelete={() => remove([t.id])}
                        settleEntry={data.settleEntries.find(
                          (e) => e.upiTransactionId === t.id,
                        )}
                        canFor={shared && canSetUpiFor(t)}
                        suggestedFor={
                          shared && canSetUpiFor(t)
                            ? usualFor(
                                data,
                                t.merchantNormalised,
                                t.paidByUserId,
                                t.id,
                              )
                            : undefined
                        }
                        creditFrom={
                          shared ? creditFromMember(t, members) : undefined
                        }
                        onFor={(u) => setUpiFor([t.id], u)}
                        onRepayment={(u) => recordUpiRepayment(t.id, u)}
                        onNote={(note) =>
                          updateUpiTransactions([t.id], {
                            note: note || undefined,
                          })
                        }
                      />
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    icon={view === "review" ? Check : Search}
                    title={
                      view === "review"
                        ? "Nothing waiting for review"
                        : "No payments match"
                    }
                  />
                )}
              </Card>

              <div className="space-y-6">
                <Card>
                  <CardHeader
                    title={`Spending · ${formatMonth(`${month}-01`)}`}
                    subtitle={`${money(monthTotal)} confirmed`}
                    icon={Wallet}
                  />
                  {breakdown.length ? (
                    <ul className="space-y-3 px-5 py-4">
                      {breakdown.map((c) => (
                        <li key={c.category}>
                          <button
                            type="button"
                            onClick={() => (
                              setCategory(c.category),
                              setView("all")
                            )}
                            className="w-full text-left"
                          >
                            <div className="flex items-baseline justify-between gap-2 text-sm">
                              <span className="flex items-center gap-2 text-slate-700">
                                <span
                                  className={cx(
                                    "size-2.5 rounded-full",
                                    upiCategoryColor[c.category],
                                  )}
                                />
                                {upiCategoryLabel[c.category]}
                                <span className="text-xs text-slate-400">
                                  {c.count}
                                </span>
                              </span>
                              <span className="tabular font-medium text-slate-900">
                                {money(c.total)}
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={cx(
                                  "h-full rounded-full",
                                  upiCategoryColor[c.category],
                                )}
                                style={{
                                  width: `${(c.total / monthTotal) * 100}%`,
                                }}
                              />
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <EmptyState
                      icon={Wallet}
                      title="No confirmed spending this month"
                    />
                  )}
                </Card>
                <BudgetsCard month={month} />
                <MerchantRules />
              </div>
            </div>
          )}
        </>
      )}

      {confirmDialog}
      {forIds && (
        <SetForModal
          ids={forIds}
          onClose={() => setForIds(null)}
          onDone={() => setSelected(new Set())}
        />
      )}
      {dialog === "import" && (
        <ImportStatementModal onClose={() => setDialog(null)} />
      )}
      {dialog === "add" && <UpiEntryModal onClose={() => setDialog(null)} />}
    </>
  );
}

function UpiRow({
  t,
  selected,
  onSelect,
  onCategory,
  onStatus,
  onDelete,
  settleEntry,
  canFor,
  suggestedFor,
  creditFrom,
  onFor,
  onRepayment,
  onNote,
}: {
  t: UpiTransaction;
  selected: boolean;
  onSelect: (on: boolean) => void;
  onCategory: (c: UpiCategory) => void;
  onStatus: (s: UpiTransaction["reviewStatus"]) => void;
  onDelete: () => void;
  /** The Settle up entry made from this payment, if any. */
  settleEntry?: SettleEntry;
  /** Show the "For" chip (shared debit that isn't a bill payment). */
  canFor: boolean;
  /** "Usually for X" from this merchant's recent payments. */
  suggestedFor?: Id;
  /** Money received that seems to come from this member. */
  creditFrom?: Id;
  onFor: (userId: Id) => void;
  onRepayment: (fromUserId: Id) => void;
  onNote: (note: string) => void;
}) {
  const { raw } = useStore();
  const members = useHouseholdMembers();
  const me = raw.currentUserId;
  const credit = t.direction === "credit";
  const forUser =
    settleEntry?.kind === "expense" ? settleEntry.forUserId : t.paidByUserId;
  const forOther = forUser !== t.paidByUserId;
  return (
    <li className={cx("flex gap-3 px-5 py-3", selected && "bg-brand-50/40")}>
      <input
        type="checkbox"
        aria-label="Select"
        checked={selected}
        onChange={(e) => onSelect(e.target.checked)}
        className="mt-1 size-4 shrink-0 rounded border-slate-300"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">
              {t.merchantNormalised}
              {t.isPrivate && <PrivateMark />}
            </p>
            <p
              className="truncate text-xs text-slate-500"
              title={t.merchantRaw}
            >
              {formatDate(t.date)}
              {t.time ? ` ${t.time}` : ""}
              {t.upiReference ? ` · Ref ${t.upiReference}` : ""}
              {t.sourceType === "manual" ? " · Added by hand" : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <span
              className={cx(
                "tabular text-sm font-semibold",
                credit
                  ? "text-emerald-700"
                  : t.reviewStatus === "excluded"
                    ? "text-slate-400 line-through"
                    : "text-slate-900",
              )}
            >
              {credit ? "+" : ""}
              {money(t.amount)}
            </span>
            <RowMenu
              items={[
                t.reviewStatus !== "confirmed" &&
                  !credit &&
                  t.category !== "uncategorized" && {
                    label: "Confirm",
                    icon: Check,
                    onClick: () => onStatus("confirmed"),
                  },
                t.reviewStatus !== "excluded" && {
                  label: "Exclude from totals",
                  icon: CircleSlash,
                  onClick: () => onStatus("excluded"),
                },
                t.reviewStatus === "excluded" &&
                  !credit && {
                    label: "Include again",
                    icon: RotateCcw,
                    onClick: () =>
                      onStatus(
                        t.category === "uncategorized"
                          ? "needs-review"
                          : "confirmed",
                      ),
                  },
                {
                  label: "Delete",
                  icon: Trash2,
                  danger: true,
                  separated: true,
                  onClick: onDelete,
                },
              ]}
            />
          </div>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <CategorySelect
            value={t.category}
            onChange={onCategory}
            compact
            className="w-44"
          />
          <Badge tone={statusTone[t.reviewStatus]}>
            {credit ? "Received" : statusText[t.reviewStatus]}
          </Badge>
          <span className="text-xs text-slate-500">
            {t.categoryReason ?? categorySourceLabel[t.categorySource]}
          </span>
          {raw.users.length > 1 && (
            <span className="text-xs">
              <Person userId={t.paidByUserId} />
            </span>
          )}
          {canFor && (
            <label className="flex items-center gap-1 text-xs text-slate-500">
              For
              <Select
                value={forUser}
                onChange={(e) => onFor(e.target.value)}
                aria-label="For"
                className={cx(
                  "!w-auto !py-1 !text-xs",
                  forOther && "!bg-sky-50 !text-sky-800 ring-sky-300",
                )}
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id === me ? "Me" : m.name}
                    {m.id === t.paidByUserId && m.id !== me ? " (own)" : ""}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {settleEntry && (
            <Link to="/settle-up">
              <Badge
                tone={settleEntry.query ? "amber" : "blue"}
                icon={HandCoins}
              >
                {settleEntry.kind === "settlement" ? "Paid back · " : ""}
                {settleEntry.query ? "Queried" : "Settle up"}
              </Badge>
            </Link>
          )}
        </div>
        {canFor && !forOther && suggestedFor && (
          <p className="mt-2 text-xs text-slate-600">
            Usually for <PersonName userId={suggestedFor} /> —{" "}
            <button
              type="button"
              className="font-medium text-brand-700 hover:underline"
              onClick={() => onFor(suggestedFor)}
            >
              apply
            </button>
          </p>
        )}
        {credit && creditFrom && !settleEntry && (
          <p className="mt-2 text-xs text-slate-600">
            Record as <PersonName userId={creditFrom} /> paying{" "}
            {t.paidByUserId === me ? (
              "you"
            ) : (
              <PersonName userId={t.paidByUserId} />
            )}{" "}
            back?{" "}
            <button
              type="button"
              className="font-medium text-brand-700 hover:underline"
              onClick={() => onRepayment(creditFrom)}
            >
              Add to Settle up
            </button>
          </p>
        )}
        {t.category === "uncategorized" ? (
          <NoteInput value={t.note ?? ""} onSave={onNote} />
        ) : (
          t.note && <p className="mt-1 text-xs text-slate-500">{t.note}</p>
        )}
      </div>
    </li>
  );
}

/** "What was this for?" — a note for payments without a category. Saves when you leave the box. */
function NoteInput({
  value,
  onSave,
}: {
  value: string;
  onSave: (note: string) => void;
}) {
  const [text, setText] = useState(value);
  return (
    <Input
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => text.trim() !== value && onSave(text.trim())}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      placeholder="What was this for? (add a note)"
      aria-label="What was this for?"
      className="mt-2 !py-1 !text-xs"
    />
  );
}

/** Remembered merchant → category rules. Users can change, pause or delete them. */
function MerchantRules() {
  const { data, updateMerchantMapping, deleteMerchantMapping } = useStore();
  const rules = [...data.merchantMappings].sort((a, b) =>
    a.merchantKey.localeCompare(b.merchantKey),
  );
  return (
    <Card>
      <CardHeader
        title="Merchant rules"
        subtitle="Checked first on every import"
        icon={BookMarked}
      />
      {rules.length ? (
        <ul className="divide-y divide-slate-100">
          {rules.map((m) => (
            <li
              key={m.id}
              className={cx("space-y-2 px-5 py-3", !m.isActive && "opacity-60")}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium text-slate-800">
                  {m.merchantKey}
                </span>
                <button
                  type="button"
                  onClick={() => deleteMerchantMapping(m.id)}
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                  aria-label={`Delete rule for ${m.merchantKey}`}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              <div className="flex items-center gap-3">
                <CategorySelect
                  value={m.category}
                  onChange={(c) => updateMerchantMapping(m.id, { category: c })}
                  compact
                  className="flex-1"
                />
                <Toggle
                  checked={m.isActive}
                  onChange={(on) =>
                    updateMerchantMapping(m.id, { isActive: on })
                  }
                  label="On"
                />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-4 text-sm text-slate-500">
          When you choose a category for a merchant, you can ask the app to
          remember it. Rules appear here.
        </p>
      )}
    </Card>
  );
}
