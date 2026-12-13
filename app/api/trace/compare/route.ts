import type { Prisma } from "@/prisma/generated/client";
import { type NextRequest, NextResponse } from "next/server";

import { bad, guard } from "@/lib/authGuard";
import { handlePrismaError } from "@/services/errorHandler";
import { prisma } from "@/services/prisma";

function parseDate(value: string, endOfDay: boolean) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}`)
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

type Bucket = {
  itemId: string;
  customerId: string | null;
  holderId: string | null;
  masuk: number;
  keluar: number;
};

export async function GET(request: NextRequest) {
  const g = await guard();
  if (g.error) return g.error;

  try {
    const params = request.nextUrl.searchParams;
    const now = new Date();
    const defaultFrom = new Date(now);
    defaultFrom.setDate(defaultFrom.getDate() - 29);
    defaultFrom.setHours(0, 0, 0, 0);

    const fromRaw = params.get("from");
    const toRaw = params.get("to");
    const from = fromRaw ? parseDate(fromRaw, false) : defaultFrom;
    const to = toRaw ? parseDate(toRaw, true) : now;
    if (fromRaw && !from) return bad("Tanggal awal tidak valid.");
    if (toRaw && !to) return bad("Tanggal akhir tidak valid.");
    if (!from || !to) return bad("Rentang tanggal tidak valid.");
    if (from > to) {
      return bad("Tanggal awal tidak boleh melewati tanggal akhir.");
    }

    const conditions: Prisma.StockLedgerWhereInput[] = [
      { occurredAt: { gte: from, lte: to } },
    ];
    if (g.user.role === "LEADER") {
      conditions.push({
        OR: [
          { holderId: g.user.id },
          { request: { leaderId: g.user.id } },
        ],
      });
    }
    const itemId = params.get("itemId");
    const customerId = params.get("customerId");
    const holderId = params.get("holderId");
    if (itemId) conditions.push({ itemId });
    if (customerId) conditions.push({ customerId });
    if (holderId) conditions.push({ holderId });

    const [positive, negative] = await Promise.all([
      prisma.stockLedger.groupBy({
        by: ["itemId", "customerId", "holderId"],
        where: { AND: [...conditions, { qty: { gt: 0 } }] },
        _sum: { qty: true },
      }),
      prisma.stockLedger.groupBy({
        by: ["itemId", "customerId", "holderId"],
        where: { AND: [...conditions, { qty: { lt: 0 } }] },
        _sum: { qty: true },
      }),
    ]);

    const buckets = new Map<string, Bucket>();
    const bucketFor = (row: {
      itemId: string;
      customerId: string | null;
      holderId: string | null;
    }) => {
      const key = `${row.itemId}:${row.customerId ?? ""}:${row.holderId ?? ""}`;
      const current = buckets.get(key) ?? {
        itemId: row.itemId,
        customerId: row.customerId,
        holderId: row.holderId,
        masuk: 0,
        keluar: 0,
      };
      buckets.set(key, current);
      return current;
    };

    for (const row of positive) {
      bucketFor(row).masuk += row._sum.qty ?? 0;
    }
    for (const row of negative) {
      bucketFor(row).keluar += Math.abs(row._sum.qty ?? 0);
    }

    const itemIds = [...new Set([...buckets.values()].map((row) => row.itemId))];
    const customerIds = [
      ...new Set(
        [...buckets.values()]
          .map((row) => row.customerId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const holderIds = [
      ...new Set(
        [...buckets.values()]
          .map((row) => row.holderId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    const [items, customers, holders] = await Promise.all([
      prisma.item.findMany({
        where: { id: { in: itemIds } },
        select: { id: true, code: true, name: true, unit: true },
      }),
      prisma.customer.findMany({
        where: { id: { in: customerIds } },
        select: { id: true, code: true, name: true, company: true },
      }),
      prisma.user.findMany({
        where: { id: { in: holderIds } },
        select: { id: true, name: true },
      }),
    ]);
    const itemById = new Map(items.map((row) => [row.id, row] as const));
    const customerById = new Map(
      customers.map((row) => [row.id, row] as const),
    );
    const holderById = new Map(holders.map((row) => [row.id, row] as const));

    const rows = [...buckets.values()]
      .map((row) => {
        const item = itemById.get(row.itemId);
        return {
          itemId: row.itemId,
          item: item ?? {
            id: row.itemId,
            code: "—",
            name: "Item terhapus",
            unit: "",
          },
          customerId: row.customerId,
          customer: row.customerId
            ? (customerById.get(row.customerId) ?? null)
            : null,
          holderId: row.holderId,
          holder: row.holderId
            ? (holderById.get(row.holderId) ?? null)
            : null,
          masuk: row.masuk,
          keluar: row.keluar,
          saldo: row.masuk - row.keluar,
        };
      })
      .sort(
        (a, b) =>
          a.item.code.localeCompare(b.item.code) ||
          (a.customerId ?? "").localeCompare(b.customerId ?? "") ||
          (a.holderId ?? "").localeCompare(b.holderId ?? ""),
      );

    const customerTotals = new Map<
      string,
      { customerId: string | null; masuk: number; keluar: number }
    >();
    const holderTotals = new Map<
      string,
      { holderId: string | null; masuk: number; keluar: number }
    >();
    let totalMasuk = 0;
    let totalKeluar = 0;
    for (const row of rows) {
      totalMasuk += row.masuk;
      totalKeluar += row.keluar;

      const customerKey = row.customerId ?? "none";
      const customerTotal = customerTotals.get(customerKey) ?? {
        customerId: row.customerId,
        masuk: 0,
        keluar: 0,
      };
      customerTotal.masuk += row.masuk;
      customerTotal.keluar += row.keluar;
      customerTotals.set(customerKey, customerTotal);

      const holderKey = row.holderId ?? "none";
      const holderTotal = holderTotals.get(holderKey) ?? {
        holderId: row.holderId,
        masuk: 0,
        keluar: 0,
      };
      holderTotal.masuk += row.masuk;
      holderTotal.keluar += row.keluar;
      holderTotals.set(holderKey, holderTotal);
    }

    const totalsByCustomer = [...customerTotals.values()]
      .map((row) => ({
        customerId: row.customerId,
        customer: row.customerId
          ? (customerById.get(row.customerId) ?? null)
          : null,
        masuk: row.masuk,
        keluar: row.keluar,
        saldo: row.masuk - row.keluar,
      }))
      .sort((a, b) =>
        (a.customer?.name ?? "Tanpa PT").localeCompare(
          b.customer?.name ?? "Tanpa PT",
        ),
      );

    const totalsByLeader = [...holderTotals.values()]
      .map((row) => ({
        holderId: row.holderId,
        holder: row.holderId
          ? (holderById.get(row.holderId) ?? null)
          : null,
        masuk: row.masuk,
        keluar: row.keluar,
        saldo: row.masuk - row.keluar,
      }))
      .sort((a, b) =>
        (a.holder?.name ?? "Gudang").localeCompare(
          b.holder?.name ?? "Gudang",
        ),
      );

    return NextResponse.json({
      from,
      to,
      rows,
      totals: {
        masuk: totalMasuk,
        keluar: totalKeluar,
        saldo: totalMasuk - totalKeluar,
      },
      totalsByCustomer,
      totalsByLeader,
    });
  } catch (error) {
    return handlePrismaError(error);
  }
}
