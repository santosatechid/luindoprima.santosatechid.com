import type { Prisma } from "@/prisma/generated/client";
import { type NextRequest, NextResponse } from "next/server";

import { bad, guard } from "@/lib/authGuard";
import { handlePrismaError } from "@/services/errorHandler";
import { prisma } from "@/services/prisma";

const TYPES = [
  "INCOMING",
  "HANDOVER",
  "USAGE",
  "RETURN",
  "DAMAGE",
  "TRANSFER",
  "ADJUSTMENT",
] as const;

const MAX_ROWS = 5000;
const MAX_PAGE_SIZE = 200;

const include = {
  item: {
    select: { id: true, code: true, name: true, unit: true, kind: true },
  },
  holder: { select: { id: true, name: true } },
  customer: { select: { id: true, code: true, name: true, company: true } },
  request: {
    select: { id: true, number: true, poNo: true, site: true, leaderId: true },
  },
  deliveryNote: { select: { id: true, number: true, status: true } },
  turnover: { select: { id: true, status: true } },
} as const;

function parseDate(value: string, endOfDay: boolean) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}`)
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function GET(request: NextRequest) {
  const g = await guard();
  if (g.error) return g.error;

  try {
    const params = request.nextUrl.searchParams;
    const page = Math.max(1, Number(params.get("page")) || 1);
    const size = Math.min(
      MAX_PAGE_SIZE,
      Math.max(1, Number(params.get("size")) || 50),
    );

    const conditions: Prisma.StockLedgerWhereInput[] = [];
    // Leader hanya melihat jejak miliknya sendiri.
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

    const type = params.get("type");
    if (type) {
      if (!(TYPES as readonly string[]).includes(type)) {
        return bad("Tipe transaksi tidak valid.");
      }
      conditions.push({ type });
    }

    const fromRaw = params.get("from");
    const toRaw = params.get("to");
    const from = fromRaw ? parseDate(fromRaw, false) : null;
    const to = toRaw ? parseDate(toRaw, true) : null;
    if (fromRaw && !from) return bad("Tanggal awal tidak valid.");
    if (toRaw && !to) return bad("Tanggal akhir tidak valid.");
    if (from && to && from > to) {
      return bad("Tanggal awal tidak boleh melewati tanggal akhir.");
    }
    if (from || to) {
      conditions.push({
        occurredAt: {
          ...(from ? { gte: from } : {}),
          ...(to ? { lte: to } : {}),
        },
      });
    }

    const where: Prisma.StockLedgerWhereInput =
      conditions.length > 0 ? { AND: conditions } : {};

    // Urut kronologis dulu supaya saldo berjalan benar, baru dibalik untuk layar.
    const rows = await prisma.stockLedger.findMany({
      where,
      include,
      orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
      take: MAX_ROWS,
    });

    const balances = new Map<string, number>();
    const enriched = rows.map((row) => {
      const key = `${row.itemId}:${row.holderId ?? "gudang"}`;
      const balanceAfter = (balances.get(key) ?? 0) + row.qty;
      balances.set(key, balanceAfter);
      return { ...row, balanceAfter };
    });
    enriched.reverse();

    const total = enriched.length;
    const start = (page - 1) * size;
    const paged = enriched.slice(start, start + size);

    return NextResponse.json({
      rows: paged,
      page,
      size,
      total,
      hasMore: start + size < total,
      capped: rows.length === MAX_ROWS,
    });
  } catch (error) {
    return handlePrismaError(error);
  }
}
