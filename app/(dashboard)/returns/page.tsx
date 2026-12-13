"use client";

import { Loader2, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/shell/page-header";
import { EmptyState, StatCard } from "@/components/shell/stat-card";
import { TableSkeleton } from "@/components/shell/loading-state";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useCreateReturn, useHeldEquipment } from "@/hooks/inventory/useTrace";
import { formatDate } from "@/lib/format";

type Value = { qty: string; damaged: string };

export default function ReturnsPage() {
  const { data = [], isLoading } = useHeldEquipment();
  const createReturn = useCreateReturn();
  const [values, setValues] = useState<Record<string, Value>>({});
  const [note, setNote] = useState("");

  const totalHeld = useMemo(
    () => data.reduce((sum, row) => sum + row.qty, 0),
    [data],
  );
  const filled = useMemo(
    () =>
      data.filter((row) => {
        const value = values[row.itemId];
        return value && Number(value.qty) > 0;
      }),
    [data, values],
  );

  function valueFor(itemId: string): Value {
    return values[itemId] ?? { qty: "", damaged: "" };
  }

  function update(itemId: string, patch: Partial<Value>) {
    setValues((current) => ({
      ...current,
      [itemId]: { ...valueFor(itemId), ...patch },
    }));
  }

  async function submit() {
    const rows = filled.map((row) => {
      const value = valueFor(row.itemId);
      return {
        itemId: row.itemId,
        qty: Number(value.qty),
        damaged: Number(value.damaged || 0),
      };
    });
    if (rows.length === 0) {
      toast.error("Isi jumlah alat yang dikembalikan.");
      return;
    }
    const invalid = rows.find((row) => {
      const held = data.find((item) => item.itemId === row.itemId);
      return (
        !Number.isInteger(row.qty) ||
        row.qty <= 0 ||
        row.qty > (held?.qty ?? 0) ||
        row.damaged < 0 ||
        row.damaged > row.qty
      );
    });
    if (invalid) {
      toast.error("Jumlah kembali/rusak melebihi alat yang dipegang.");
      return;
    }

    await createReturn.mutateAsync({ items: rows, ...(note ? { note } : {}) });
    toast.success("Pengembalian alat dikirim. Admin sudah dinotifikasi.");
    setValues({});
    setNote("");
  }

  return (
    <div className="flex flex-col gap-5 pb-24 md:pb-0">
      <PageHeader
        title="Pengembalian Alat"
        description="Alat yang masih Anda pegang setelah inspeksi. Kembalikan ke gudang dan tandai bila ada yang rusak."
        actions={
          <Button
            onClick={submit}
            disabled={createReturn.isPending || filled.length === 0}
            className="hidden md:inline-flex"
          >
            {createReturn.isPending ? <Loader2 className="animate-spin" /> : <Undo2 />}
            {createReturn.isPending ? "Mengirim…" : "Kirim Pengembalian"}
          </Button>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Jenis alat dipegang" value={`${data.length} item`} icon={Undo2} />
        <StatCard label="Total unit" value={`${totalHeld} unit`} icon={Undo2} />
        <StatCard label="Akan dikembalikan" value={`${filled.length} baris`} icon={Undo2} />
      </div>

      {isLoading ? (
        <TableSkeleton rows={4} />
      ) : data.length === 0 ? (
        <EmptyState
          title="Tidak ada alat yang perlu dikembalikan"
          description="Semua alat sudah kembali ke gudang. Tugas pengembalian otomatis hilang dari dashboard."
        />
      ) : (
        <>
          <div className="bg-card border-border hidden overflow-hidden rounded-xl border md:block">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Alat</TableHead>
                    <TableHead>PT terakhir</TableHead>
                    <TableHead className="w-24 text-right">Dipegang</TableHead>
                    <TableHead className="w-32">Kembali</TableHead>
                    <TableHead className="w-32">Rusak</TableHead>
                    <TableHead className="w-28">Terakhir</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((row) => {
                    const value = valueFor(row.itemId);
                    return (
                      <TableRow key={row.itemId}>
                        <TableCell>
                          <p className="text-xs font-medium">{row.item.name}</p>
                          <p className="text-muted-foreground text-[10.5px]">
                            {row.item.code} · {row.item.unit}
                          </p>
                        </TableCell>
                        <TableCell className="text-xs">
                          {row.customer ? row.customer.company || row.customer.name : "—"}
                        </TableCell>
                        <TableCell className="text-right text-xs font-semibold tabular-nums">
                          {row.qty}
                        </TableCell>
                        {(["qty", "damaged"] as const).map((field) => (
                          <TableCell key={field}>
                            <Input
                              type="number"
                              min={0}
                              max={row.qty}
                              inputMode="numeric"
                              placeholder="0"
                              className="input-number h-8 w-full min-w-[76px] px-2"
                              value={value[field]}
                              onChange={(event) =>
                                update(row.itemId, { [field]: event.target.value })
                              }
                            />
                          </TableCell>
                        ))}
                        <TableCell className="text-muted-foreground text-[11px]">
                          {row.lastOccurredAt ? formatDate(row.lastOccurredAt) : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>

          <div className="flex flex-col gap-3 md:hidden">
            {data.map((row) => {
              const value = valueFor(row.itemId);
              return (
                <div
                  key={row.itemId}
                  className="bg-card border-border flex flex-col gap-3 rounded-xl border p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold">{row.item.name}</p>
                      <p className="text-muted-foreground text-[11px]">
                        {row.item.code} · {row.customer?.company || row.customer?.name || "Tanpa PT"}
                      </p>
                    </div>
                    <span className="bg-muted shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                      {row.qty} {row.item.unit}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="grid gap-1">
                      <Label className="text-[11px]">Kembali</Label>
                      <Input
                        type="number"
                        min={0}
                        max={row.qty}
                        inputMode="numeric"
                        placeholder="0"
                        className="input-number h-9"
                        value={value.qty}
                        onChange={(event) => update(row.itemId, { qty: event.target.value })}
                      />
                    </div>
                    <div className="grid gap-1">
                      <Label className="text-[11px]">Rusak</Label>
                      <Input
                        type="number"
                        min={0}
                        max={row.qty}
                        inputMode="numeric"
                        placeholder="0"
                        className="input-number h-9"
                        value={value.damaged}
                        onChange={(event) => update(row.itemId, { damaged: event.target.value })}
                      />
                    </div>
                  </div>
                  <p className="text-muted-foreground text-[10.5px]">
                    Terakhir dipakai: {row.lastOccurredAt ? formatDate(row.lastOccurredAt) : "—"}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="grid gap-1.5">
            <Label className="text-[11.5px]">Catatan</Label>
            <Textarea
              rows={2}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Contoh: 1 unit rusak karena jatuh saat bongkar muat."
            />
          </div>

          <div className="bg-card border-border sticky bottom-3 z-10 flex items-center justify-between gap-3 rounded-xl border p-3 shadow-sm md:hidden">
            <div className="min-w-0">
              <p className="text-[12px] font-semibold">{filled.length} baris dipilih</p>
              <p className="text-muted-foreground text-[10.5px]">
                {filled.reduce((sum, row) => sum + Number(valueFor(row.itemId).qty || 0), 0)} unit kembali
              </p>
            </div>
            <Button
              onClick={submit}
              disabled={createReturn.isPending || filled.length === 0}
            >
              {createReturn.isPending ? <Loader2 className="animate-spin" /> : null}
              {createReturn.isPending ? "Mengirim…" : "Kirim"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
