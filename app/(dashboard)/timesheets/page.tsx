"use client";

import {
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  Plus,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { PageSkeleton } from "@/components/shell/loading-state";
import { PageHeader } from "@/components/shell/page-header";
import { EmptyState, StatCard } from "@/components/shell/stat-card";
import { StatusBadge } from "@/components/shell/status-badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  roleFromSession,
  TIMESHEET_ACTIVITIES,
  TIMESHEET_STATUS_LABEL,
  useCreateTimesheet,
  useTimesheetPersonnelOptions,
  useTimesheets,
  type Timesheet,
} from "@/hooks/inventory/useTimesheets";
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

const STATUS_OPTIONS = ["DRAFT", "SUBMITTED", "CHECKED", "APPROVED"];

function periodLabel(row: Timesheet) {
  return `${MONTHS[row.month - 1] ?? row.month} ${row.year}`;
}

function totalsLabel(row: Timesheet) {
  const items = TIMESHEET_ACTIVITIES.filter(
    (activity) => (row.totals?.[activity] ?? 0) > 0,
  ).map((activity) => `${activity} ${row.totals?.[activity] ?? 0}`);
  return items.length > 0 ? items.join(" · ") : "—";
}

export default function TimesheetsPage() {
  const router = useRouter();
  const { data: session } = authClient.useSession();
  const role = roleFromSession(session);
  const isLeader = role === "LEADER";

  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [personnelFilter, setPersonnelFilter] = useState("");
  const [status, setStatus] = useState("ALL");
  const [createPersonnel, setCreatePersonnel] = useState("");
  const [createMonth, setCreateMonth] = useState(now.getMonth() + 1);
  const [createYear, setCreateYear] = useState(now.getFullYear());

  const { data: personnelOptions = [] } = useTimesheetPersonnelOptions();
  const { data: rows = [], isLoading } = useTimesheets({
    year,
    month: month || undefined,
    personnelId: personnelFilter || undefined,
    status: status === "ALL" ? undefined : status,
  });
  const createTimesheet = useCreateTimesheet();

  const years = Array.from({ length: 4 }, (_, index) => now.getFullYear() - index);
  const draftCount = rows.filter((row) => row.status === "DRAFT").length;
  const submittedCount = rows.filter(
    (row) => row.status === "SUBMITTED",
  ).length;
  const approvedCount = rows.filter((row) => row.status === "APPROVED").length;

  const personnelChoices = personnelOptions.map((person) => ({
    value: person.id,
    label: person.name,
    hint: person.position,
  }));

  async function create() {
    if (!createPersonnel) {
      toast.error("Pilih personel terlebih dahulu.");
      return;
    }
    try {
      const created = await createTimesheet.mutateAsync({
        personnelId: createPersonnel,
        year: createYear,
        month: createMonth,
      });
      toast.success(`Timesheet ${periodLabel(created)} dibuat.`);
      router.push(`/timesheets/${created.id}`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Gagal membuat timesheet.",
      );
    }
  }

  if (isLoading) return <PageSkeleton stats={3} columns={5} />;

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Timesheet"
        description="Rekap kehadiran dan aktivitas personel per bulan. Leader mengisi, Admin memeriksa, Direktur menyetujui."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Draft" value={draftCount} icon={ClipboardList} />
        <StatCard
          label="Menunggu Pemeriksaan"
          value={submittedCount}
          icon={ClipboardCheck}
        />
        <StatCard label="Disetujui" value={approvedCount} icon={CalendarDays} />
      </div>

      {isLeader ? (
        <div className="bg-card border-border flex flex-col gap-3 rounded-xl border p-4">
          <div>
            <p className="text-sm font-medium">Buat timesheet baru</p>
            <p className="text-muted-foreground text-xs">
              Pilih personel dalam tim Anda dan periode bulan.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_150px_120px_auto]">
            <div className="flex flex-col gap-1.5">
              <Label>Personel</Label>
              <SearchableSelect
                value={createPersonnel}
                onValueChange={setCreatePersonnel}
                options={personnelChoices}
                placeholder="Pilih personel…"
                searchPlaceholder="Cari personel…"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Bulan</Label>
              <Select
                value={String(createMonth)}
                onValueChange={(value) => setCreateMonth(Number(value))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MONTHS.map((label, index) => (
                    <SelectItem key={label} value={String(index + 1)}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Tahun</Label>
              <Select
                value={String(createYear)}
                onValueChange={(value) => setCreateYear(Number(value))}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map((value) => (
                    <SelectItem key={value} value={String(value)}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end">
              <Button
                className="w-full sm:w-auto"
                onClick={create}
                disabled={createTimesheet.isPending}
              >
                <Plus />
                {createTimesheet.isPending ? "Membuat…" : "Buat Timesheet"}
              </Button>
            </div>
          </div>
          {personnelOptions.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              Belum ada personel dalam tim Anda. Hubungi Admin untuk mengatur
              roster personel.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="bg-card border-border grid gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex flex-col gap-1.5">
          <Label>Bulan</Label>
          <Select
            value={String(month)}
            onValueChange={(value) => setMonth(Number(value))}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="0">Semua bulan</SelectItem>
              {MONTHS.map((label, index) => (
                <SelectItem key={label} value={String(index + 1)}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>Tahun</Label>
          <Select
            value={String(year)}
            onValueChange={(value) => setYear(Number(value))}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {years.map((value) => (
                <SelectItem key={value} value={String(value)}>
                  {value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>Personel</Label>
          <SearchableSelect
            value={personnelFilter}
            onValueChange={setPersonnelFilter}
            options={[
              { value: "", label: "Semua personel" },
              ...personnelChoices,
            ]}
            placeholder="Semua personel"
            searchPlaceholder="Cari personel…"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>Status</Label>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">Semua status</SelectItem>
              {STATUS_OPTIONS.map((value) => (
                <SelectItem key={value} value={value}>
                  {TIMESHEET_STATUS_LABEL[value] ?? value}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="Belum ada timesheet"
          description={
            isLeader
              ? "Buat timesheet baru untuk personel tim Anda."
              : "Timesheet akan muncul setelah Leader membuat dan mengajukannya."
          }
        />
      ) : (
        <>
          <div className="bg-card border-border hidden overflow-hidden rounded-xl border md:block">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Personel</TableHead>
                    <TableHead>Periode</TableHead>
                    <TableHead className="text-center">Hari</TableHead>
                    <TableHead>Aktivitas</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">
                            {row.personnel.name}
                          </span>
                          <span className="text-muted-foreground text-xs">
                            {row.personnel.position}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>{periodLabel(row)}</TableCell>
                      <TableCell className="text-center">
                        {row.days ?? 0}
                      </TableCell>
                      <TableCell className="text-muted-foreground max-w-[260px] truncate text-xs">
                        {totalsLabel(row)}
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          status={row.status}
                          label={TIMESHEET_STATUS_LABEL[row.status] ?? row.status}
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/timesheets/${row.id}`}>Buka</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          <div className="flex flex-col gap-3 md:hidden">
            {rows.map((row) => (
              <Link
                key={row.id}
                href={`/timesheets/${row.id}`}
                className="bg-card border-border flex flex-col gap-2 rounded-xl border p-4 active:bg-muted/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {row.personnel.name}
                    </p>
                    <p className="text-muted-foreground text-xs">
                      {row.personnel.position} · {periodLabel(row)}
                    </p>
                  </div>
                  <StatusBadge
                    status={row.status}
                    label={TIMESHEET_STATUS_LABEL[row.status] ?? row.status}
                  />
                </div>
                <div className="text-muted-foreground flex items-center justify-between text-xs">
                  <span>{row.days ?? 0} hari tercatat</span>
                  <span className="truncate text-right">{totalsLabel(row)}</span>
                </div>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
