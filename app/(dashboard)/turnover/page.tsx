"use client";

import {
  CheckCheck,
  Download,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/shell/page-header";
import { DateRangePicker } from "@/components/common/date-range-picker";
import { TableSkeleton } from "@/components/shell/loading-state";
import { EmptyState, StatCard } from "@/components/shell/stat-card";
import { StatusBadge } from "@/components/shell/status-badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useCustomers } from "@/hooks/inventory/useCustomers";
import { useDeliveryNotes } from "@/hooks/inventory/useDeliveryNotes";
import {
  useCreateTurnover,
  useTurnovers,
  useVerifyTurnover,
} from "@/hooks/inventory/useTurnovers";
import { formatDate, inRange } from "@/lib/format";
import { authClient } from "@/services/auth/authClients";
import type { Turnover } from "@/types/inventory";

const WORK_ACTIVITIES = ["RT", "PT", "FIN", "MPT", "UT", "OTHER"] as const;

type ActivityLine = {
  key: string;
  date: string;
  customerId: string;
  activities: string[];
  personnelIds: string[];
  note: string;
};

const USAGE_FIELDS = [
  { field: "used", label: "Terpakai" },
  { field: "returned", label: "Kembali" },
  { field: "damaged", label: "Rusak / hilang" },
] as const;

export default function TurnoverPage() {
  const { data: notes = [] } = useDeliveryNotes();
  const { data: customers = [] } = useCustomers();
  const { data: turnovers = [], isLoading } = useTurnovers();
  const createTurnover = useCreateTurnover();
  const verifyTurnover = useVerifyTurnover();
  const { data: session } = authClient.useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const isAdmin = role === "ADMIN";

  const [noteId, setNoteId] = useState("");
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [values, setValues] = useState<
    Record<string, { used: string; returned: string; damaged: string }>
  >({});
  const [lines, setLines] = useState<ActivityLine[]>([]);
  const [detail, setDetail] = useState<Turnover | null>(null);

  const available = notes.filter(
    (row) => row.status === "CONFIRMED" && !row.turnover,
  );
  const selected = available.find((row) => row.id === noteId);
  const pending = turnovers.filter((row) => row.status === "SUBMITTED");

  const query = search.trim().toLowerCase();
  const filtered = turnovers.filter((row) => {
    const matchesSearch =
      !query ||
      row.deliveryNote.number.toLowerCase().includes(query) ||
      row.deliveryNote.request.site.toLowerCase().includes(query) ||
      row.deliveryNote.request.leader.name.toLowerCase().includes(query) ||
      (row.deliveryNote.request.customer?.name ?? "")
        .toLowerCase()
        .includes(query) ||
      (row.deliveryNote.request.customer?.company ?? "")
        .toLowerCase()
        .includes(query) ||
      row.submittedBy.name.toLowerCase().includes(query);
    return (
      matchesSearch &&
      (statusFilter === "ALL" || row.status === statusFilter) &&
      inRange(row.submittedAt, dateFrom, dateTo)
    );
  });

  function buildLine(note: (typeof notes)[number] | undefined): ActivityLine {
    return {
      key: crypto.randomUUID(),
      date: new Date().toISOString().slice(0, 10),
      customerId: note?.request.customer?.id ?? "",
      activities: ["RT"],
      personnelIds: (note?.request.crew ?? [])
        .map((member) => member.personnelId)
        .filter((id): id is string => Boolean(id)),
      note: "",
    };
  }

  function updateLine(key: string, patch: Partial<ActivityLine>) {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  }

  function toggleLineValue(
    line: ActivityLine,
    field: "activities" | "personnelIds",
    value: string,
  ) {
    const next = line[field].includes(value)
      ? line[field].filter((entry) => entry !== value)
      : [...line[field], value];
    updateLine(line.key, { [field]: next });
  }

  function valueFor(itemId: string) {
    return values[itemId] ?? { used: "", returned: "", damaged: "" };
  }

  async function submit() {
    if (!selected) {
      toast.error("Pilih surat jalan yang sudah dikonfirmasi.");
      return;
    }

    const rows = selected.items.map((row) => {
      const value = valueFor(row.itemId);
      return {
        itemId: row.itemId,
        brought: row.qty,
        used: Number(value.used || 0),
        returned: Number(value.returned || 0),
        damaged: Number(value.damaged || 0),
      };
    });

    if (
      rows.some((row) => row.used + row.returned + row.damaged !== row.brought)
    ) {
      toast.error(
        "Terpakai + kembali + rusak harus sama dengan jumlah dibawa.",
      );
      return;
    }

    const invalidLine = lines.find(
      (line) =>
        !line.date ||
        !line.customerId ||
        line.activities.length === 0 ||
        line.personnelIds.length === 0,
    );
    if (invalidLine) {
      toast.error(
        "Lengkapi tanggal, PT, aktivitas, dan personel pada Aktivitas Kerja.",
      );
      return;
    }

    await createTurnover.mutateAsync({
      deliveryNoteId: selected.id,
      note: note || undefined,
      items: rows,
      activities: lines.map((line) => ({
        date: line.date,
        customerId: line.customerId,
        activities: line.activities,
        personnelIds: line.personnelIds,
        ...(line.note ? { note: line.note } : {}),
      })),
    });
    toast.success("Laporan turnover dan timesheet dikirim ke Admin.");
    setNoteId("");
    setNote("");
    setValues({});
    setLines([]);
  }

  return (
    <div className="flex flex-col gap-5 pb-24 md:pb-0">
      <PageHeader
        title="Turnover Barang"
        description="Laporkan barang terpakai, sisa yang dikembalikan, serta barang rusak atau hilang setelah inspeksi."
        actions={
          !isAdmin ? (
            <Button onClick={submit} disabled={createTurnover.isPending}>
              <Send />
              {createTurnover.isPending ? "Mengirim…" : "Kirim Laporan"}
            </Button>
          ) : null
        }
      />

      <Dialog
        open={Boolean(detail)}
        onOpenChange={(open) => !open && setDetail(null)}
      >
        <DialogContent className="max-h-[88vh] gap-4 overflow-y-auto sm:max-w-2xl">
          {detail ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
                  {detail.deliveryNote.number}
                  <StatusBadge status={detail.status} />
                </DialogTitle>
                <DialogDescription>
                  {detail.deliveryNote.request.site}
                  {" · "}
                  {detail.deliveryNote.request.customer?.company ||
                    detail.deliveryNote.request.customer?.name ||
                    "—"}
                </DialogDescription>
              </DialogHeader>

              <section className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-[11.5px] sm:grid-cols-3">
                {[
                  [
                    "Tanggal surat jalan",
                    formatDate(detail.deliveryNote.issuedAt),
                  ],
                  [
                    "Dikonfirmasi",
                    detail.deliveryNote.confirmedAt
                      ? formatDate(detail.deliveryNote.confirmedAt)
                      : "—",
                  ],
                  ["Kendaraan", detail.deliveryNote.vehicle || "—"],
                  ["Metode", detail.deliveryNote.request.method || "—"],
                  ["No. PO", detail.deliveryNote.request.poNo || "—"],
                  ["Project", detail.deliveryNote.request.project || "—"],
                  ["Lokasi", detail.deliveryNote.request.location || "—"],
                  [
                    "No. Surat Tugas",
                    detail.deliveryNote.request.letterNo || "—",
                  ],
                  [
                    "Tanggal surat tugas",
                    detail.deliveryNote.request.letterDate
                      ? formatDate(detail.deliveryNote.request.letterDate)
                      : "—",
                  ],
                  ["Leader", detail.deliveryNote.request.leader.name],
                  ["Dikirim oleh", detail.submittedBy.name],
                  ["Diverifikasi oleh", detail.verifiedBy?.name || "—"],
                ].map(([label, value]) => (
                  <div key={label} className="min-w-0">
                    <p className="text-muted-foreground text-[10px]">{label}</p>
                    <p className="font-medium break-words">{value}</p>
                  </div>
                ))}
              </section>

              {(detail.deliveryNote.request.crew ?? []).length > 0 ? (
                <section className="flex flex-col gap-1.5">
                  <p className="text-[12.5px] font-semibold">Personel Dibawa</p>
                  <div className="flex flex-wrap gap-1.5">
                    {(detail.deliveryNote.request.crew ?? []).map(
                      (member, index) => (
                        <span
                          key={`${member.name}-${index}`}
                          className="bg-muted rounded-md px-2 py-1 text-[10.5px]"
                        >
                          {member.name}
                          {member.position ? ` · ${member.position}` : ""}
                        </span>
                      ),
                    )}
                  </div>
                </section>
              ) : null}

              <section className="flex flex-col gap-1.5">
                <p className="text-[12.5px] font-semibold">
                  Barang di Surat Jalan
                </p>
                <div className="divide-border divide-y rounded-lg border">
                  {detail.deliveryNote.items.map((row) => (
                    <div
                      key={row.id}
                      className="flex items-start justify-between gap-3 p-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-[11.5px] font-medium">
                          {row.item.name}
                        </p>
                        <p className="text-muted-foreground text-[10px]">
                          {row.item.code}
                          {row.item.serialNo
                            ? ` · SN ${row.item.serialNo}`
                            : ""}
                          {row.item.expireAt
                            ? ` · Exp ${formatDate(row.item.expireAt)}`
                            : ""}
                        </p>
                      </div>
                      <p className="shrink-0 text-[11.5px] font-semibold tabular-nums">
                        {row.qty} {row.item.unit}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="flex flex-col gap-1.5">
                <p className="text-[12.5px] font-semibold">Rincian Pemakaian</p>
                <div className="divide-border divide-y rounded-lg border">
                  {detail.items.map((row) => (
                    <div key={row.id} className="flex flex-col gap-1.5 p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[11.5px] font-medium">
                          {row.item.name}
                        </p>
                        <p className="text-muted-foreground text-[10px]">
                          Dibawa {row.brought} {row.item.unit}
                        </p>
                      </div>
                      <dl className="grid grid-cols-4 gap-1.5 text-center">
                        {[
                          ["Terpakai", row.used, ""],
                          ["Kembali", row.returned, ""],
                          [
                            "Rusak",
                            row.damaged,
                            row.damaged > 0
                              ? "text-destructive font-medium"
                              : "",
                          ],
                          [
                            "Sisa",
                            row.brought - row.used - row.returned - row.damaged,
                            "",
                          ],
                        ].map(([label, value, cls]) => (
                          <div
                            key={String(label)}
                            className="bg-muted/60 rounded-md py-1.5"
                          >
                            <dt className="text-muted-foreground text-[9.5px]">
                              {label}
                            </dt>
                            <dd className={`text-xs tabular-nums ${cls}`}>
                              {value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  ))}
                </div>
              </section>

              {(detail.timesheetEntries ?? []).length > 0 ? (
                <section className="flex flex-col gap-1.5">
                  <p className="text-[12.5px] font-semibold">
                    Aktivitas Kerja (Timesheet)
                  </p>
                  <div className="divide-border divide-y rounded-lg border">
                    {(detail.timesheetEntries ?? []).map((entry) => (
                      <div key={entry.id} className="flex flex-col gap-1 p-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11.5px] font-medium">
                              {formatDate(entry.date)} ·{" "}
                              {entry.timesheet.personnel.name}
                            </p>
                            <p className="text-muted-foreground text-[10px]">
                              {entry.customer?.company ||
                                entry.customer?.name ||
                                "—"}
                            </p>
                          </div>
                          <div className="flex flex-wrap justify-end gap-1">
                            {entry.activities.map((activity) => (
                              <span
                                key={activity}
                                className="bg-primary/10 text-primary rounded px-1.5 py-0.5 text-[9.5px] font-medium"
                              >
                                {activity}
                              </span>
                            ))}
                          </div>
                        </div>
                        {entry.note ? (
                          <p className="text-muted-foreground text-[10.5px]">
                            {entry.note}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {detail.note ? (
                <section className="flex flex-col gap-1">
                  <p className="text-[12.5px] font-semibold">Catatan Leader</p>
                  <p className="bg-muted text-muted-foreground rounded-lg px-3 py-2 text-[11px]">
                    {detail.note}
                  </p>
                </section>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                <p className="text-muted-foreground text-[10.5px]">
                  Dikirim{" "}
                  {detail.submittedAt ? formatDate(detail.submittedAt) : "—"}
                  {detail.verifiedAt
                    ? ` · Diverifikasi ${formatDate(detail.verifiedAt)}`
                    : ""}
                </p>
                {detail.items.some((item) => item.damaged > 0) ? (
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={`/api/turnovers/${detail.id}/pdf`}
                      download={`BA-Rusak-${detail.deliveryNote.number}.pdf`}
                    >
                      <Download />
                      PDF Berita Acara Rusak
                    </a>
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Menunggu Turnover"
          value={`${available.length} surat jalan`}
          icon={RotateCcw}
        />
        <StatCard
          label="Menunggu Verifikasi"
          value={`${pending.length} laporan`}
          icon={Send}
        />
        <StatCard
          label="Terverifikasi"
          value={`${turnovers.filter((row) => row.status === "VERIFIED").length} laporan`}
          icon={CheckCheck}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-4">
          {!isAdmin ? (
            <div className="bg-card border-border flex flex-col gap-3 rounded-xl border p-4">
              <div>
                <p className="text-[13.5px] font-semibold">Rincian Pemakaian</p>
                <p className="text-muted-foreground text-[11.5px]">
                  Pilih surat jalan, lalu isi jumlah terpakai, kembali, dan
                  rusak/hilang.
                </p>
              </div>

              <div className="grid gap-1.5">
                <Label className="text-[11.5px]">Surat jalan</Label>
                <SearchableSelect
                  value={noteId}
                  onValueChange={(value) => {
                    setNoteId(value);
                    setValues({});
                    const picked = available.find((row) => row.id === value);
                    setLines(picked ? [buildLine(picked)] : []);
                  }}
                  placeholder="Pilih surat jalan terkonfirmasi"
                  searchPlaceholder="Cari surat jalan, site, atau leader…"
                  options={available.map((row) => ({
                    value: row.id,
                    label: row.number,
                    hint: `${row.request.site} · ${row.request.leader.name}`,
                  }))}
                  className="w-full"
                />
                {available.length === 0 ? (
                  <p className="text-muted-foreground text-[10.5px]">
                    Belum ada surat jalan yang siap di-turnover.
                  </p>
                ) : null}
              </div>

              {selected ? (
                <>
                  <div className="divide-border divide-y rounded-lg border">
                    {selected.items.map((row) => {
                      const value = valueFor(row.itemId);
                      return (
                        <div key={row.id} className="flex flex-col gap-2.5 p-3">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-medium">
                              {row.item.name}
                            </p>
                            <p className="text-muted-foreground shrink-0 text-[10.5px]">
                              Dibawa {row.qty} {row.item.unit}
                            </p>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            {USAGE_FIELDS.map(({ field, label }) => (
                              <label
                                key={field}
                                className="flex min-w-0 flex-col gap-1"
                              >
                                <span className="text-muted-foreground text-[10px]">
                                  {label}
                                </span>
                                <Input
                                  type="number"
                                  min={0}
                                  max={row.qty}
                                  inputMode="numeric"
                                  placeholder="0"
                                  className="input-number h-9 w-full px-2 text-xs"
                                  value={value[field]}
                                  onChange={(event) =>
                                    setValues((current) => ({
                                      ...current,
                                      [row.itemId]: {
                                        ...value,
                                        [field]: event.target.value,
                                      },
                                    }))
                                  }
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid gap-1.5">
                    <Label className="text-[11.5px]">Catatan Leader</Label>
                    <Textarea
                      rows={2}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="Contoh: 1 box rusak karena terkena air saat pengujian."
                    />
                  </div>

                  <div className="border-border flex flex-col gap-3 border-t pt-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[13px] font-semibold">
                          Aktivitas Kerja (Timesheet)
                        </p>
                        <p className="text-muted-foreground text-[10.5px]">
                          Isi tanggal, PT, jenis pekerjaan, dan personel yang
                          ikut. Leader ikut tercentang otomatis.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() =>
                          setLines((current) => [
                            ...current,
                            buildLine(selected),
                          ])
                        }
                      >
                        <Plus />
                        Hari
                      </Button>
                    </div>

                    {lines.map((line) => (
                      <div
                        key={line.key}
                        className="border-border flex flex-col gap-2.5 rounded-lg border p-3"
                      >
                        <div className="flex items-end gap-2">
                          <label className="grid flex-1 gap-1">
                            <span className="text-muted-foreground text-[10px]">
                              Tanggal
                            </span>
                            <Input
                              type="date"
                              className="h-9 text-xs"
                              value={line.date}
                              onChange={(event) =>
                                updateLine(line.key, {
                                  date: event.target.value,
                                })
                              }
                            />
                          </label>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="text-muted-foreground h-9 w-9"
                            aria-label="Hapus hari"
                            disabled={lines.length === 1}
                            onClick={() =>
                              setLines((current) =>
                                current.filter((row) => row.key !== line.key),
                              )
                            }
                          >
                            <Trash2 />
                          </Button>
                        </div>

                        <div className="grid gap-1">
                          <span className="text-muted-foreground text-[10px]">
                            PT / Pelanggan
                          </span>
                          <SearchableSelect
                            value={line.customerId}
                            onValueChange={(value) =>
                              updateLine(line.key, { customerId: value })
                            }
                            placeholder="Pilih PT"
                            searchPlaceholder="Cari pelanggan…"
                            options={customers.map((customer) => ({
                              value: customer.id,
                              label: customer.company || customer.name,
                              hint: customer.name,
                            }))}
                            className="w-full"
                          />
                        </div>

                        <div className="grid gap-1">
                          <span className="text-muted-foreground text-[10px]">
                            Aktivitas
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {WORK_ACTIVITIES.map((activity) => {
                              const active = line.activities.includes(activity);
                              return (
                                <button
                                  key={activity}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() =>
                                    toggleLineValue(
                                      line,
                                      "activities",
                                      activity,
                                    )
                                  }
                                  className={`rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                                    active
                                      ? "border-primary bg-primary text-primary-foreground"
                                      : "border-border text-muted-foreground"
                                  }`}
                                >
                                  {activity}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid gap-1">
                          <span className="text-muted-foreground text-[10px]">
                            Personel
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {(selected.request.crew ?? []).map((member) => {
                              const id = member.personnelId;
                              if (!id) return null;
                              const active = line.personnelIds.includes(id);
                              return (
                                <button
                                  key={id}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() =>
                                    toggleLineValue(line, "personnelIds", id)
                                  }
                                  className={`rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                                    active
                                      ? "border-primary bg-primary text-primary-foreground"
                                      : "border-border text-muted-foreground"
                                  }`}
                                >
                                  {member.name}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <Input
                          className="h-9 text-xs"
                          placeholder="Keterangan pekerjaan (opsional)"
                          value={line.note}
                          onChange={(event) =>
                            updateLine(line.key, { note: event.target.value })
                          }
                        />
                      </div>
                    ))}

                    <p className="bg-muted text-muted-foreground rounded-lg px-3 py-2 text-[10.5px]">
                      Aktivitas otomatis masuk ke timesheet bulanan personel.
                      Tanggal di luar bulan berjalan masuk ke bulan
                      masing-masing.
                    </p>
                  </div>

                  <p className="bg-muted text-muted-foreground rounded-lg px-3 py-2 text-[10.5px]">
                    Aturan: terpakai + kembali + rusak/hilang harus sama dengan
                    jumlah dibawa. Sisa barang wajib dikembalikan ke gudang.
                  </p>
                </>
              ) : null}
            </div>
          ) : (
            <div className="bg-card border-border flex flex-col gap-3 rounded-xl border p-4">
              <div>
                <p className="text-[13.5px] font-semibold">
                  Verifikasi Turnover
                </p>
                <p className="text-muted-foreground text-[11.5px]">
                  Periksa laporan Leader sebelum menyesuaikan stok.
                </p>
              </div>

              {pending.length === 0 ? (
                <EmptyState
                  title="Tidak ada laporan menunggu"
                  description="Turnover dari Leader akan tampil di sini."
                />
              ) : (
                <div className="flex flex-col gap-2">
                  {pending.map((row) => (
                    <div
                      key={row.id}
                      className="border-border flex flex-col gap-2 rounded-lg border p-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-medium">
                            {row.deliveryNote.number}
                          </p>
                          <p className="text-muted-foreground text-[10.5px]">
                            {row.deliveryNote.request.site} ·{" "}
                            {row.submittedBy.name} ·{" "}
                            {formatDate(row.submittedAt)}
                          </p>
                        </div>
                        <StatusBadge status={row.status} />
                      </div>
                      <div className="divide-border divide-y rounded-lg border">
                        {row.items.map((item) => (
                          <div
                            key={item.id}
                            className="flex flex-col gap-1.5 p-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-medium">
                                {item.item.name}
                              </p>
                              <p className="text-muted-foreground text-[10.5px]">
                                {item.item.unit}
                              </p>
                            </div>
                            <dl className="grid grid-cols-4 gap-1.5 text-center">
                              <div>
                                <dt className="text-muted-foreground text-[9.5px]">
                                  Dibawa
                                </dt>
                                <dd className="text-xs tabular-nums">
                                  {item.brought}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground text-[9.5px]">
                                  Dipakai
                                </dt>
                                <dd className="text-xs font-medium tabular-nums">
                                  {item.used}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground text-[9.5px]">
                                  Kembali
                                </dt>
                                <dd className="text-xs tabular-nums">
                                  {item.returned}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-muted-foreground text-[9.5px]">
                                  Rusak
                                </dt>
                                <dd
                                  className={`text-xs tabular-nums ${
                                    item.damaged > 0
                                      ? "text-destructive font-medium"
                                      : ""
                                  }`}
                                >
                                  {item.damaged}
                                </dd>
                              </div>
                            </dl>
                          </div>
                        ))}
                      </div>
                      {row.items.some(
                        (item) =>
                          item.brought !==
                          item.used + item.returned + item.damaged,
                      ) ? (
                        <p className="text-destructive text-[10.5px]">
                          Jumlah dipakai + kembali + rusak tidak sama dengan
                          yang dibawa.
                        </p>
                      ) : null}
                      <Button
                        size="sm"
                        className="w-fit"
                        onClick={async () => {
                          await verifyTurnover.mutateAsync(row.id);
                          toast.success(
                            "Turnover diverifikasi. Stok telah disesuaikan.",
                          );
                        }}
                        disabled={verifyTurnover.isPending}
                      >
                        <CheckCheck />
                        Verifikasi &amp; Perbarui Stok
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="bg-card border-border flex flex-col gap-3 rounded-xl border p-4">
            <p className="text-[13.5px] font-semibold">Riwayat Turnover</p>

            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <div className="border-border flex min-w-[200px] flex-1 items-center gap-2 rounded-lg border px-3">
                <Search className="text-muted-foreground size-3.5" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Cari surat jalan, site, leader, pelanggan, atau pengirim…"
                  className="h-9 border-0 bg-transparent px-0 text-xs shadow-none focus-visible:ring-0"
                />
              </div>
              <SearchableSelect
                value={statusFilter}
                onValueChange={setStatusFilter}
                searchPlaceholder="Cari status…"
                options={[
                  { value: "ALL", label: "Semua status" },
                  { value: "DRAFT", label: "Draft" },
                  { value: "SUBMITTED", label: "Menunggu Verifikasi" },
                  { value: "VERIFIED", label: "Terverifikasi" },
                ]}
                className="h-9 w-full text-xs sm:w-[170px]"
              />
              <DateRangePicker
                from={dateFrom}
                to={dateTo}
                onChange={({ from, to }) => {
                  setDateFrom(from);
                  setDateTo(to);
                }}
                className="w-full sm:w-[250px]"
              />
            </div>

            {isLoading ? (
              <TableSkeleton rows={5} columns={5} />
            ) : filtered.length === 0 ? (
              <EmptyState title="Belum ada turnover" />
            ) : (
              <>
                <div className="flex flex-col gap-2.5 md:hidden">
                  {filtered.map((row) => {
                    const damaged = row.items.reduce(
                      (sum, item) => sum + item.damaged,
                      0,
                    );
                    return (
                      <div
                        key={row.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setDetail(row)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setDetail(row);
                          }
                        }}
                        className="border-border hover:bg-muted/40 focus-visible:ring-ring cursor-pointer rounded-lg border p-3 transition-colors focus-visible:ring-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[12.5px] leading-snug font-semibold">
                              {row.deliveryNote.number}
                            </p>
                            <p className="text-muted-foreground text-[10.5px]">
                              {formatDate(row.submittedAt)}
                            </p>
                          </div>
                          <StatusBadge status={row.status} />
                        </div>
                        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                          <div className="min-w-0">
                            <dt className="text-muted-foreground text-[10px]">
                              Site
                            </dt>
                            <dd
                              className="truncate"
                              title={row.deliveryNote.request.site}
                            >
                              {row.deliveryNote.request.site}
                            </dd>
                          </div>
                          <div className="min-w-0">
                            <dt className="text-muted-foreground text-[10px]">
                              Leader
                            </dt>
                            <dd
                              className="truncate"
                              title={row.submittedBy.name}
                            >
                              {row.submittedBy.name}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground text-[10px]">
                              Rusak
                            </dt>
                            <dd className="tabular-nums">
                              {damaged > 0 ? `${damaged} unit` : "—"}
                            </dd>
                          </div>
                        </dl>
                        <div className="mt-3 flex items-center justify-between gap-2 border-t pt-2.5">
                          <span className="text-primary text-[11px] font-medium">
                            Lihat detail surat jalan →
                          </span>
                          {damaged > 0 ? (
                            <span onClick={(event) => event.stopPropagation()}>
                              <Button
                                asChild
                                variant="outline"
                                size="xs"
                                className="h-8"
                              >
                                <a
                                  href={`/api/turnovers/${row.id}/pdf`}
                                  download={`BA-Rusak-${row.deliveryNote.number}.pdf`}
                                >
                                  <Download />
                                  PDF
                                </a>
                              </Button>
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="px-3">Surat Jalan</TableHead>
                        <TableHead className="px-3">Site</TableHead>
                        <TableHead className="px-3">Status</TableHead>
                        <TableHead className="hidden px-3 xl:table-cell">
                          Rusak
                        </TableHead>
                        <TableHead className="px-3 text-right">Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filtered.map((row) => {
                        const damaged = row.items.reduce(
                          (sum, item) => sum + item.damaged,
                          0,
                        );
                        return (
                          <TableRow
                            key={row.id}
                            onClick={() => setDetail(row)}
                            className="hover:bg-muted/40 cursor-pointer"
                          >
                            <TableCell className="px-3 whitespace-normal">
                              <p className="text-xs font-medium">
                                {row.deliveryNote.number}
                              </p>
                              <p className="text-muted-foreground text-[10.5px]">
                                {formatDate(row.submittedAt)}
                              </p>
                            </TableCell>
                            <TableCell className="text-muted-foreground px-3 text-xs whitespace-normal">
                              <p>{row.deliveryNote.request.site}</p>
                              <p className="text-[10.5px]">
                                {row.submittedBy.name}
                              </p>
                            </TableCell>
                            <TableCell className="px-3">
                              <StatusBadge status={row.status} />
                            </TableCell>
                            <TableCell className="hidden px-3 text-xs tabular-nums xl:table-cell">
                              {damaged > 0 ? `${damaged} unit` : "—"}
                            </TableCell>
                            <TableCell
                              className="px-3 text-right whitespace-nowrap"
                              onClick={(event) => event.stopPropagation()}
                            >
                              {damaged > 0 ? (
                                <Button
                                  asChild
                                  variant="outline"
                                  size="xs"
                                  className="h-8"
                                >
                                  <a
                                    href={`/api/turnovers/${row.id}/pdf`}
                                    download={`BA-Rusak-${row.deliveryNote.number}.pdf`}
                                  >
                                    <Download />
                                    PDF
                                  </a>
                                </Button>
                              ) : (
                                <span className="text-primary text-[11px] font-medium">
                                  Detail →
                                </span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex h-fit flex-col gap-4">
          <div className="bg-card border-border flex flex-col gap-2 rounded-xl border p-4">
            <p className="text-[13.5px] font-semibold">Dampak ke Stok</p>
            <p className="text-muted-foreground text-[11.5px]">
              Dihitung otomatis saat Admin memverifikasi.
            </p>
            <div className="text-muted-foreground flex justify-between border-b py-1.5 text-[11px]">
              <span>Terpakai</span>
              <span className="text-foreground font-medium">
                keluar dari operasional
              </span>
            </div>
            <div className="text-muted-foreground flex justify-between border-b py-1.5 text-[11px]">
              <span>Kembali</span>
              <span className="text-foreground font-medium">
                masuk ke gudang
              </span>
            </div>
            <div className="text-muted-foreground flex justify-between py-1.5 text-[11px]">
              <span>Rusak / hilang</span>
              <span className="text-foreground font-medium">
                dicatat sebagai kerugian
              </span>
            </div>
          </div>

          <div className="bg-muted flex flex-col gap-2 rounded-xl p-4">
            <p className="text-[11.5px] font-semibold">Aturan Pengisian</p>
            {[
              "Terpakai + kembali + rusak/hilang = jumlah dibawa.",
              "Sisa barang wajib dikembalikan ke gudang.",
              "Barang rusak atau hilang dicatat terpisah.",
            ].map((text) => (
              <p
                key={text}
                className="text-muted-foreground text-[10.5px] leading-4"
              >
                • {text}
              </p>
            ))}
          </div>
        </div>
      </div>

      {!isAdmin ? (
        <div className="bg-card/95 border-border fixed inset-x-3 bottom-3 z-20 flex items-center justify-between gap-3 rounded-xl border p-3 shadow-lg backdrop-blur md:hidden">
          <div className="min-w-0">
            <p className="text-[12px] font-semibold">
              {selected ? selected.number : "Belum pilih surat jalan"}
            </p>
            <p className="text-muted-foreground truncate text-[10.5px]">
              {selected
                ? `${selected.request.site} · ${selected.items.length} item`
                : "Pilih surat jalan dulu di atas"}
            </p>
          </div>
          <Button
            onClick={submit}
            disabled={!selected || createTurnover.isPending}
          >
            <Send />
            {createTurnover.isPending ? "Mengirim…" : "Kirim"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
