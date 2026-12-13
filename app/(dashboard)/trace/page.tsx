"use client";

import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  RotateCcw,
  Users,
  Warehouse,
} from "lucide-react";
import { useMemo, useState } from "react";

import { DateRangePicker } from "@/components/common/date-range-picker";
import { PageHeader } from "@/components/shell/page-header";
import { TableSkeleton } from "@/components/shell/loading-state";
import { EmptyState, StatCard } from "@/components/shell/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SearchableSelect } from "@/components/ui/searchable-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCustomers } from "@/hooks/inventory/useCustomers";
import { useItems } from "@/hooks/inventory/useItems";
import {
  type TraceFilters,
  type TraceRow,
  type TraceType,
  useTrace,
  useTraceCompare,
} from "@/hooks/inventory/useTrace";
import { useUsers } from "@/hooks/users/useUsers";
import { formatDateTime, todayInput } from "@/lib/format";
import { cn } from "@/lib/shadcn/utils";
import { authClient } from "@/services/auth/authClients";

const PAGE_SIZE = 50;

const TYPE_META: Record<string, { label: string; className: string }> = {
  INCOMING: {
    label: "Masuk",
    className: "border-success-border bg-success-surface text-success",
  },
  HANDOVER: {
    label: "Serah Terima",
    className: "border-border bg-secondary text-secondary-foreground",
  },
  USAGE: {
    label: "Pemakaian",
    className: "border-border bg-muted text-muted-foreground",
  },
  RETURN: {
    label: "Kembali",
    className: "border-success-border bg-success-surface text-success",
  },
  DAMAGE: {
    label: "Rusak",
    className:
      "border-destructive-border bg-destructive-surface text-destructive-strong",
  },
  TRANSFER: {
    label: "Transfer",
    className: "border-border bg-secondary text-secondary-foreground",
  },
  ADJUSTMENT: {
    label: "Koreksi",
    className: "border-border bg-muted text-muted-foreground",
  },
};

const TYPE_OPTIONS = [
  { value: "ALL", label: "Semua tipe" },
  ...Object.entries(TYPE_META).map(([value, meta]) => ({
    value,
    label: meta.label,
  })),
];

function TypeBadge({ type }: { type: string }) {
  const meta = TYPE_META[type] ?? {
    label: type,
    className: "border-border bg-muted text-muted-foreground",
  };
  return (
    <Badge variant="outline" className={cn("text-[10.5px]", meta.className)}>
      {meta.label}
    </Badge>
  );
}

function signedQty(value: number) {
  return value > 0 ? `+${value}` : String(value);
}

function qtyClass(value: number) {
  if (value > 0) return "text-success";
  if (value < 0) return "text-destructive-strong";
  return "text-muted-foreground";
}

function refsOf(row: TraceRow) {
  const refs: string[] = [];
  if (row.request) refs.push(`Req ${row.request.number}`);
  if (row.deliveryNote) refs.push(`SJ ${row.deliveryNote.number}`);
  if (row.turnover) refs.push("Turnover");
  return refs;
}

function AdminLeaderFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { data: users = [] } = useUsers();
  const leaders = useMemo(
    () => users.filter((user) => user.role === "LEADER"),
    [users],
  );
  return (
    <SearchableSelect
      value={value}
      onValueChange={onChange}
      searchPlaceholder="Cari leader…"
      options={[
        { value: "ALL", label: "Semua leader" },
        ...leaders.map((leader) => ({
          value: leader.id,
          label: leader.name,
          hint: leader.email,
        })),
      ]}
      className="h-9 w-full text-xs sm:w-[180px]"
    />
  );
}

function CompareTotalList({
  title,
  rows,
}: {
  title: string;
  rows: { key: string; label: string; masuk: number; keluar: number }[];
}) {
  return (
    <div className="bg-card border-border flex flex-col gap-2 rounded-xl border p-4">
      <p className="text-[13px] font-semibold">{title}</p>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-[11.5px]">
          Belum ada pergerakan pada rentang ini.
        </p>
      ) : (
        <div className="divide-border flex flex-col divide-y">
          {rows.map((row) => (
            <div
              key={row.key}
              className="flex flex-wrap items-center justify-between gap-2 py-2 text-[11.5px]"
            >
              <span className="min-w-0 break-words">{row.label}</span>
              <span className="text-muted-foreground flex flex-wrap items-center gap-2">
                <span className="text-success">+{row.masuk}</span>
                <span className="text-destructive-strong">-{row.keluar}</span>
                <span
                  className={cn(
                    "font-medium",
                    row.masuk - row.keluar < 0
                      ? "text-destructive-strong"
                      : "text-foreground",
                  )}
                >
                  Saldo {row.masuk - row.keluar}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function TracePage() {
  const { data: session } = authClient.useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const isAdmin = role === "ADMIN";

  const { data: items = [] } = useItems();
  const { data: customers = [] } = useCustomers();

  const [tab, setTab] = useState("ledger");
  const [itemId, setItemId] = useState("ALL");
  const [customerId, setCustomerId] = useState("ALL");
  const [holderId, setHolderId] = useState("ALL");
  const [type, setType] = useState("ALL");
  const [range, setRange] = useState(() => {
    const today = todayInput();
    return { from: `${today.slice(0, 7)}-01`, to: today };
  });
  const [page, setPage] = useState(1);

  const filters = useMemo<TraceFilters>(
    () => ({
      itemId: itemId === "ALL" ? undefined : itemId,
      customerId: customerId === "ALL" ? undefined : customerId,
      holderId: isAdmin && holderId !== "ALL" ? holderId : undefined,
      type: type === "ALL" ? undefined : (type as TraceType),
      from: range.from,
      to: range.to,
      page,
      size: PAGE_SIZE,
    }),
    [itemId, customerId, holderId, type, range, page, isAdmin],
  );

  const { data: trace, isLoading, isFetching, refetch } = useTrace(filters);
  const { data: compare, refetch: refetchCompare } = useTraceCompare(range);

  const rows = trace?.rows ?? [];
  const total = trace?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const totals = compare?.totals ?? { masuk: 0, keluar: 0, saldo: 0 };
  const gudangSaldo =
    compare?.totalsByLeader.find((row) => row.holderId === null)?.saldo ?? 0;
  const lapanganSaldo =
    compare?.totalsByLeader
      .filter((row) => row.holderId !== null)
      .reduce((sum, row) => sum + row.saldo, 0) ?? 0;

  const customerTotals = (compare?.totalsByCustomer ?? []).map((row) => ({
    key: row.customerId ?? "none",
    label: row.customer?.company || row.customer?.name || "Tanpa PT",
    masuk: row.masuk,
    keluar: row.keluar,
  }));
  const leaderTotals = (compare?.totalsByLeader ?? [])
    .filter((row) => row.holderId !== null)
    .map((row) => ({
      key: row.holderId ?? "none",
      label: row.holder?.name ?? "Leader",
      masuk: row.masuk,
      keluar: row.keluar,
    }));

  function resetFilters() {
    const today = todayInput();
    setItemId("ALL");
    setCustomerId("ALL");
    setHolderId("ALL");
    setType("ALL");
    setRange({ from: `${today.slice(0, 7)}-01`, to: today });
    setPage(1);
  }

  function change(setter: (value: string) => void) {
    return (value: string) => {
      setter(value);
      setPage(1);
    };
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Trace Barang"
        description="Jejak pergerakan barang antar gudang, leader, dan pelanggan."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              refetch();
              refetchCompare();
            }}
            disabled={isFetching}
          >
            <RefreshCw className={isFetching ? "animate-spin" : undefined} />
            Refresh
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Masuk" value={totals.masuk} icon={ArrowDownLeft} />
        <StatCard label="Keluar" value={totals.keluar} icon={ArrowUpRight} />
        <StatCard label="Saldo Gudang" value={gudangSaldo} icon={Warehouse} />
        <StatCard label="Saldo Lapangan" value={lapanganSaldo} icon={Users} />
      </div>

      <Tabs value={tab} onValueChange={setTab} className="gap-4">
        <TabsList className="h-auto flex-wrap justify-start gap-5 rounded-none bg-transparent p-0">
          {[
            ["ledger", "Jejak Transaksi", total],
            ["compare", "Matriks Banding", compare?.rows.length ?? 0],
          ].map(([value, label, count]) => (
            <TabsTrigger
              key={String(value)}
              value={String(value)}
              className="data-[state=active]:text-foreground text-muted-foreground data-[state=active]:border-foreground rounded-none border-0 border-b-2 border-transparent px-0 pb-2.5 text-[12.5px] data-[state=active]:bg-transparent data-[state=active]:shadow-none"
            >
              {label}
              <span className="bg-muted text-muted-foreground rounded-full px-1.5 py-0.5 text-[10.5px]">
                {count}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="ledger" className="flex flex-col gap-3">
          <div className="bg-card border-border flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:flex-wrap">
            <SearchableSelect
              value={itemId}
              onValueChange={change(setItemId)}
              searchPlaceholder="Cari item…"
              options={[
                { value: "ALL", label: "Semua item" },
                ...items.map((item) => ({
                  value: item.id,
                  label: item.name,
                  hint: `${item.code} · ${item.unit}`,
                })),
              ]}
              className="h-9 w-full text-xs sm:w-[220px]"
            />
            <SearchableSelect
              value={customerId}
              onValueChange={change(setCustomerId)}
              searchPlaceholder="Cari PT…"
              options={[
                { value: "ALL", label: "Semua PT" },
                ...customers.map((customer) => ({
                  value: customer.id,
                  label: customer.company || customer.name,
                  hint: customer.code,
                })),
              ]}
              className="h-9 w-full text-xs sm:w-[190px]"
            />
            {isAdmin ? (
              <AdminLeaderFilter
                value={holderId}
                onChange={change(setHolderId)}
              />
            ) : null}
            <SearchableSelect
              value={type}
              onValueChange={change(setType)}
              searchPlaceholder="Cari tipe…"
              options={TYPE_OPTIONS}
              className="h-9 w-full text-xs sm:w-[160px]"
            />
            <DateRangePicker
              from={range.from}
              to={range.to}
              onChange={(next) => {
                setRange(next);
                setPage(1);
              }}
              className="w-full sm:w-[250px]"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={resetFilters}
              className="h-9 w-full sm:w-auto"
            >
              <RotateCcw />
              Reset
            </Button>
          </div>

          <div className="bg-card border-border overflow-hidden rounded-xl border">
            {isLoading ? (
              <TableSkeleton rows={8} columns={7} />
            ) : rows.length === 0 ? (
              <EmptyState
                title="Belum ada jejak barang"
                description="Ubah filter atau rentang tanggal untuk melihat pergerakan lain."
              />
            ) : (
              <>
                <div className="hidden md:block">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/60">
                        <TableHead className="w-36">Waktu</TableHead>
                        <TableHead>Item</TableHead>
                        <TableHead className="w-28">Tipe</TableHead>
                        <TableHead className="w-40">PT</TableHead>
                        <TableHead className="w-32">Pemegang</TableHead>
                        <TableHead className="w-24 text-right">Qty</TableHead>
                        <TableHead className="w-24 text-right">Saldo</TableHead>
                        <TableHead className="hidden w-48 2xl:table-cell">
                          Referensi
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="text-muted-foreground text-[11.5px] whitespace-nowrap">
                            {formatDateTime(row.occurredAt)}
                          </TableCell>
                          <TableCell>
                            <p className="text-xs font-medium">
                              {row.item.name}
                            </p>
                            <p className="text-muted-foreground text-[10.5px]">
                              {row.item.code} · {row.item.unit}
                            </p>
                            {refsOf(row).length > 0 ? (
                              <p className="text-muted-foreground text-[10px] 2xl:hidden">
                                {refsOf(row).join(" · ")}
                              </p>
                            ) : null}
                          </TableCell>
                          <TableCell>
                            <TypeBadge type={row.type} />
                          </TableCell>
                          <TableCell className="text-xs">
                            {row.customer
                              ? row.customer.company || row.customer.name
                              : "—"}
                          </TableCell>
                          <TableCell className="text-xs">
                            {row.holder?.name ?? "Gudang"}
                          </TableCell>
                          <TableCell
                            className={cn(
                              "text-right text-xs font-medium tabular-nums",
                              qtyClass(row.qty),
                            )}
                          >
                            {signedQty(row.qty)}
                          </TableCell>
                          <TableCell className="text-right text-xs tabular-nums">
                            {row.balanceAfter}
                          </TableCell>
                          <TableCell className="text-muted-foreground hidden text-[10.5px] 2xl:table-cell">
                            {refsOf(row).join(" · ") || "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>

                <div className="flex flex-col gap-2 p-2 md:hidden">
                  {rows.map((row) => (
                    <article
                      key={row.id}
                      className="bg-card border-border flex flex-col gap-2 rounded-xl border p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium">
                            {row.item.name}
                          </p>
                          <p className="text-muted-foreground text-[10.5px]">
                            {row.item.code} · {row.item.unit}
                          </p>
                        </div>
                        <TypeBadge type={row.type} />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
                        <span className="text-muted-foreground">
                          {formatDateTime(row.occurredAt)}
                        </span>
                        <span className={cn("font-medium", qtyClass(row.qty))}>
                          {signedQty(row.qty)} {row.item.unit}
                        </span>
                        <span className="text-muted-foreground">
                          Saldo {row.balanceAfter}
                        </span>
                      </div>
                      <p className="text-muted-foreground text-[11px]">
                        {row.customer
                          ? row.customer.company || row.customer.name
                          : "Tanpa PT"}{" "}
                        · {row.holder?.name ?? "Gudang"}
                      </p>
                      {refsOf(row).length > 0 ? (
                        <p className="text-muted-foreground text-[10.5px] break-words">
                          Ref: {refsOf(row).join(" · ")}
                        </p>
                      ) : null}
                    </article>
                  ))}
                </div>

                <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2.5">
                  <p className="text-muted-foreground text-[11.5px]">
                    Halaman {page} dari {pageCount} · {total} baris
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={page <= 1}
                      onClick={() => setPage((value) => Math.max(1, value - 1))}
                    >
                      <ChevronLeft />
                      Sebelumnya
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={!trace?.hasMore}
                      onClick={() => setPage((value) => value + 1)}
                    >
                      Berikutnya
                      <ChevronRight />
                    </Button>
                  </div>
                </div>
              </>
            )}
          </div>

          {trace?.capped ? (
            <p className="text-muted-foreground text-[11.5px]">
              Menampilkan maksimal 5000 baris pertama pada filter ini. Persempit
              rentang tanggal untuk hasil lengkap.
            </p>
          ) : null}
        </TabsContent>

        <TabsContent value="compare" className="flex flex-col gap-4">
          <div className="bg-card border-border overflow-hidden rounded-xl border">
            {!compare ? (
              <div className="p-4">
                <TableSkeleton rows={6} columns={7} />
              </div>
            ) : compare.rows.length === 0 ? (
              <EmptyState
                title="Belum ada perbandingan"
                description="Tidak ada pergerakan barang pada rentang tanggal ini."
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/60">
                    <TableHead>Item</TableHead>
                    <TableHead className="w-40">PT</TableHead>
                    <TableHead className="w-32">Pemegang</TableHead>
                    <TableHead className="w-24 text-right">Masuk</TableHead>
                    <TableHead className="w-24 text-right">Keluar</TableHead>
                    <TableHead className="w-24 text-right">Saldo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {compare.rows.map((row) => (
                    <TableRow
                      key={`${row.itemId}:${row.customerId ?? ""}:${row.holderId ?? ""}`}
                    >
                      <TableCell>
                        <p className="text-xs font-medium">{row.item.name}</p>
                        <p className="text-muted-foreground text-[10.5px]">
                          {row.item.code} · {row.item.unit}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs">
                        {row.customer
                          ? row.customer.company || row.customer.name
                          : "—"}
                      </TableCell>
                      <TableCell className="text-xs">
                        {row.holder?.name ?? "Gudang"}
                      </TableCell>
                      <TableCell className="text-success text-right text-xs tabular-nums">
                        +{row.masuk}
                      </TableCell>
                      <TableCell className="text-destructive-strong text-right text-xs tabular-nums">
                        -{row.keluar}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right text-xs font-medium tabular-nums",
                          row.saldo < 0
                            ? "text-destructive-strong"
                            : "text-foreground",
                        )}
                      >
                        {row.saldo}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <CompareTotalList title="Total per PT" rows={customerTotals} />
            <CompareTotalList title="Total per Leader" rows={leaderTotals} />
          </div>

          <p className="text-muted-foreground text-[11.5px]">
            Masuk = qty positif, keluar = qty negatif pada rentang tanggal.
            Saldo adalah selisih keduanya.
          </p>
        </TabsContent>
      </Tabs>
    </div>
  );
}
