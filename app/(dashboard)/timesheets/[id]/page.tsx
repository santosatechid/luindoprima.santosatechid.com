"use client";

import {
  ArrowLeft,
  CheckCheck,
  CheckCircle2,
  Download,
  RotateCcw,
  Save,
  Send,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { PageSkeleton } from "@/components/shell/loading-state";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState } from "@/components/shell/stat-card";
import { StatusBadge } from "@/components/shell/status-badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useCustomers } from "@/hooks/inventory/useCustomers";
import {
  roleFromSession,
  TIMESHEET_ACTIVITIES,
  TIMESHEET_STATUS_LABEL,
  useTimesheet,
  useUpdateTimesheet,
  type Timesheet,
  type TimesheetEntryInput,
} from "@/hooks/inventory/useTimesheets";
import { formatDate } from "@/lib/format";
import { authClient } from "@/services/auth/authClients";

const MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

type DayRow = {
  date: string;
  customerId: string;
  activities: string[];
  note: string;
  source: string | null;
};

type CustomerFieldProps = {
  value: string;
  options: { value: string; label: string; hint?: string }[];
  disabled: boolean;
  onChange: (value: string) => void;
};

function CustomerField({
  value,
  options,
  disabled,
  onChange,
}: CustomerFieldProps) {
  return (
    <SearchableSelect
      value={value}
      onValueChange={onChange}
      options={options}
      placeholder="Pilih pelanggan…"
      searchPlaceholder="Cari pelanggan…"
      disabled={disabled}
    />
  );
}

function NoteField({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <Input
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder="Catatan…"
      disabled={disabled}
    />
  );
}

function buildRows(timesheet: Timesheet): DayRow[] {
  const byDate = new Map(
    timesheet.entries.map((entry) => [entry.date.slice(0, 10), entry]),
  );
  const days = new Date(
    Date.UTC(timesheet.year, timesheet.month, 0),
  ).getUTCDate();
  return Array.from({ length: days }, (_, index) => {
    const day = String(index + 1).padStart(2, "0");
    const month = String(timesheet.month).padStart(2, "0");
    const date = `${timesheet.year}-${month}-${day}`;
    const entry = byDate.get(date);
    return {
      date,
      customerId: entry?.customerId ?? "",
      activities: entry?.activities ? [...entry.activities] : [],
      note: entry?.note ?? "",
      source: entry?.turnover?.deliveryNote?.number ?? null,
    };
  });
}

export default function TimesheetDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const { data: session } = authClient.useSession();
  const role = roleFromSession(session);
  const { data, isLoading, isError } = useTimesheet(id);
  const { data: customers = [] } = useCustomers();
  const updateTimesheet = useUpdateTimesheet(id);

  const [rows, setRows] = useState<DayRow[]>([]);

  useEffect(() => {
    if (data) setRows(buildRows(data));
  }, [data]);

  if (isLoading) return <PageSkeleton stats={1} columns={5} />;
  if (isError || !data) {
    return (
      <EmptyState
        title="Timesheet tidak dapat dibuka"
        description="Data tidak ditemukan atau Anda tidak memiliki akses."
      />
    );
  }

  const isOwner = data.createdById === session?.user?.id;
  const canEdit = role === "LEADER" && isOwner && data.status === "DRAFT";
  const period = `${MONTHS[data.month - 1] ?? data.month} ${data.year}`;
  const customerOptions = customers.map((customer) => ({
    value: customer.id,
    label: customer.company || customer.name,
    hint: customer.company ? customer.name : undefined,
  }));

  function updateDate(date: string, patch: Partial<DayRow>) {
    setRows((previous) =>
      previous.map((row) => (row.date === date ? { ...row, ...patch } : row)),
    );
  }

  function toggleActivity(date: string, activity: string) {
    setRows((previous) =>
      previous.map((row) => {
        if (row.date !== date) return row;
        return row.activities.includes(activity)
          ? {
              ...row,
              activities: row.activities.filter((item) => item !== activity),
            }
          : { ...row, activities: [...row.activities, activity] };
      }),
    );
  }

  const totals = TIMESHEET_ACTIVITIES.map((activity) => ({
    activity,
    count: rows.filter((row) => row.activities.includes(activity)).length,
  }));
  const activeDays = rows.filter((row) => row.activities.length > 0).length;

  async function saveEntries() {
    const missingCustomer = rows.find(
      (row) => row.activities.length > 0 && !row.customerId,
    );
    if (missingCustomer) {
      toast.error(
        `Pelanggan wajib dipilih untuk tanggal ${formatDate(missingCustomer.date)}.`,
      );
      return false;
    }

    const entries: TimesheetEntryInput[] = rows
      .filter(
        (row) =>
          row.activities.length > 0 ||
          row.note.trim().length > 0 ||
          Boolean(row.customerId),
      )
      .map((row) => ({
        date: row.date,
        customerId: row.customerId || null,
        activities: TIMESHEET_ACTIVITIES.filter((activity) =>
          row.activities.includes(activity),
        ),
        note: row.note.trim() || null,
      }));

    try {
      await updateTimesheet.mutateAsync({ entries });
      toast.success("Timesheet disimpan.");
      return true;
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Gagal menyimpan timesheet.",
      );
      return false;
    }
  }

  async function runAction(action: string, label: string) {
    if (action === "submit" && !(await saveEntries())) return;
    try {
      await updateTimesheet.mutateAsync({ action });
      toast.success(label);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Aksi timesheet gagal.",
      );
    }
  }

  const actions: {
    action: string;
    label: string;
    success: string;
    icon: LucideIcon;
    variant: "default" | "outline";
  }[] = [];
  if (canEdit) {
    actions.push({
      action: "submit",
      label: "Ajukan",
      success: "Timesheet diajukan ke Admin.",
      icon: Send,
      variant: "default",
    });
  }
  if (role === "ADMIN" && data.status === "SUBMITTED") {
    actions.push({
      action: "check",
      label: "Periksa",
      success: "Timesheet diperiksa.",
      icon: CheckCheck,
      variant: "default",
    });
  }
  if (role === "ADMIN" && data.status === "CHECKED") {
    actions.push({
      action: "reopen",
      label: "Buka Kembali",
      success: "Timesheet dikembalikan ke Leader.",
      icon: RotateCcw,
      variant: "outline",
    });
  }
  if (role === "DIREKTUR" && data.status === "CHECKED") {
    actions.push({
      action: "approve",
      label: "Setujui",
      success: "Timesheet disetujui.",
      icon: CheckCircle2,
      variant: "default",
    });
  }
  if (role === "DIREKTUR" && data.status === "APPROVED") {
    actions.push({
      action: "reopen",
      label: "Buka Kembali",
      success: "Timesheet dibuka kembali.",
      icon: RotateCcw,
      variant: "outline",
    });
  }

  return (
    <div className="flex flex-col gap-5 pb-24 md:pb-0">
      <PageHeader
        title={`Timesheet ${data.personnel.name}`}
        description={`${period} · ${data.personnel.position}`}
        actions={
          <>
            <Button asChild size="sm" variant="outline">
              <Link href="/timesheets">
                <ArrowLeft />
                Kembali
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <a
                href={`/api/timesheets/${data.id}/pdf`}
                download={`Timesheet-${data.personnel.name}-${period.replace(/\s+/g, "-")}.pdf`}
              >
                <Download />
                PDF
              </a>
            </Button>
            {actions.map((action) => (
              <Button
                key={action.action}
                size="sm"
                variant={action.variant}
                disabled={updateTimesheet.isPending}
                onClick={() => runAction(action.action, action.success)}
              >
                <action.icon />
                {action.label}
              </Button>
            ))}
          </>
        }
      />

      <div className="bg-card border-border flex flex-col gap-4 rounded-xl border p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-muted-foreground text-[11px] uppercase">
              Status
            </span>
            <StatusBadge
              status={data.status}
              label={TIMESHEET_STATUS_LABEL[data.status] ?? data.status}
            />
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-4">
            <div>
              <p className="text-muted-foreground">Hari aktif</p>
              <p className="font-medium">{activeDays} hari</p>
            </div>
            <div>
              <p className="text-muted-foreground">Dibuat oleh</p>
              <p className="font-medium">{data.createdBy.name}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Diperiksa</p>
              <p className="font-medium">{data.checkedBy?.name ?? "—"}</p>
            </div>
            <div>
              <p className="text-muted-foreground">Disetujui</p>
              <p className="font-medium">{data.approvedBy?.name ?? "—"}</p>
            </div>
          </div>
        </div>
        {!canEdit ? (
          <p className="text-muted-foreground text-xs">
            {data.status === "DRAFT"
              ? "Timesheet hanya bisa diisi oleh Leader pembuatnya."
              : "Timesheet terkunci setelah diajukan. Hubungi Admin atau Direktur untuk membuka kembali."}
          </p>
        ) : null}
      </div>

      <div className="border-border bg-card hidden overflow-x-auto rounded-xl border lg:block">
        <Table className="min-w-[1000px]">
          <TableHeader>
            <TableRow>
              <TableHead className="w-32">Tanggal</TableHead>
              <TableHead className="min-w-[220px]">Pelanggan</TableHead>
              {TIMESHEET_ACTIVITIES.map((activity) => (
                <TableHead key={activity} className="text-center">
                  {activity}
                </TableHead>
              ))}
              <TableHead className="min-w-[220px]">Catatan</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.date}>
                <TableCell className="font-medium whitespace-nowrap">
                  {formatDate(row.date)}
                  {row.source ? (
                    <p className="text-muted-foreground text-[10px] font-normal">
                      {row.source}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="min-w-[220px]">
                  <CustomerField
                    value={row.customerId}
                    options={customerOptions}
                    disabled={!canEdit}
                    onChange={(value) =>
                      updateDate(row.date, { customerId: value })
                    }
                  />
                </TableCell>
                {TIMESHEET_ACTIVITIES.map((activity) => (
                  <TableCell key={activity} className="text-center">
                    <div className="flex justify-center">
                      <Checkbox
                        checked={row.activities.includes(activity)}
                        disabled={!canEdit}
                        onCheckedChange={() =>
                          toggleActivity(row.date, activity)
                        }
                        aria-label={`${activity} ${formatDate(row.date)}`}
                      />
                    </div>
                  </TableCell>
                ))}
                <TableCell className="min-w-[220px]">
                  <NoteField
                    value={row.note}
                    disabled={!canEdit}
                    onChange={(value) => updateDate(row.date, { note: value })}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-col gap-3 lg:hidden">
        {rows.map((row) => (
          <div
            key={row.date}
            className="bg-card border-border flex flex-col gap-3 rounded-xl border p-3"
          >
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">{formatDate(row.date)}</p>
                {row.source ? (
                  <p className="text-muted-foreground text-[10.5px]">
                    Dari {row.source}
                  </p>
                ) : null}
              </div>
              <span className="text-muted-foreground text-xs">
                {row.activities.length} aktivitas
              </span>
            </div>
            <CustomerField
              value={row.customerId}
              options={customerOptions}
              disabled={!canEdit}
              onChange={(value) => updateDate(row.date, { customerId: value })}
            />
            <div className="grid grid-cols-3 gap-2">
              {TIMESHEET_ACTIVITIES.map((activity) => (
                <label
                  key={activity}
                  className="border-border flex items-center gap-2 rounded-lg border px-2 py-2 text-xs"
                >
                  <Checkbox
                    checked={row.activities.includes(activity)}
                    disabled={!canEdit}
                    onCheckedChange={() => toggleActivity(row.date, activity)}
                  />
                  {activity}
                </label>
              ))}
            </div>
            <NoteField
              value={row.note}
              disabled={!canEdit}
              onChange={(value) => updateDate(row.date, { note: value })}
            />
          </div>
        ))}
      </div>

      <div className="bg-card border-border flex flex-wrap items-center gap-2 rounded-xl border p-3">
        <span className="text-xs font-medium">Total {activeDays} hari</span>
        {totals.map((total) => (
          <span
            key={total.activity}
            className="bg-secondary text-muted-foreground rounded-full px-2 py-0.5 text-[11px]"
          >
            {total.activity} {total.count}
          </span>
        ))}
      </div>

      {canEdit ? (
        <div className="border-border bg-card/95 sticky bottom-0 z-10 border-t p-3 backdrop-blur md:static md:border-0 md:bg-transparent md:p-0">
          <div className="flex flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-muted-foreground text-xs">
              Simpan perubahan sebelum mengajukan timesheet ke Admin.
            </p>
            <Button
              onClick={() => void saveEntries()}
              disabled={updateTimesheet.isPending}
              className="w-full sm:w-auto"
            >
              <Save />
              {updateTimesheet.isPending ? "Menyimpan…" : "Simpan Entri"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
