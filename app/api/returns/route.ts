import { type NextRequest, NextResponse } from "next/server";

import { bad, guard } from "@/lib/authGuard";
import { handlePrismaError } from "@/services/errorHandler";
import { notifyRoles } from "@/services/notifications";
import { prisma } from "@/services/prisma";
import {
  InsufficientStockError,
  postLedger,
  type LedgerLeg,
} from "@/services/stockLedger";

const itemSelect = {
  id: true,
  code: true,
  name: true,
  unit: true,
  kind: true,
} as const;

export async function GET() {
  const g = await guard(["LEADER"]);
  if (g.error) return g.error;

  const grouped = await prisma.stockLedger.groupBy({
    by: ["itemId"],
    where: { holderId: g.user.id },
    _sum: { qty: true },
    _max: { occurredAt: true },
  });
  const held = new Map<
    string,
    { qty: number; lastOccurredAt: Date | null }
  >();
  for (const row of grouped) {
    const qty = row._sum.qty ?? 0;
    if (qty > 0) {
      held.set(row.itemId, { qty, lastOccurredAt: row._max.occurredAt });
    }
  }
  if (held.size === 0) return NextResponse.json([]);

  const itemIds = [...held.keys()];
  const [items, latest] = await Promise.all([
    prisma.item.findMany({
      where: { id: { in: itemIds }, kind: "EQUIPMENT", deletedAt: null },
      select: itemSelect,
    }),
    prisma.stockLedger.findMany({
      where: {
        holderId: g.user.id,
        itemId: { in: itemIds },
        customerId: { not: null },
      },
      distinct: ["itemId"],
      orderBy: { occurredAt: "desc" },
      select: {
        itemId: true,
        customer: { select: { id: true, code: true, name: true, company: true } },
      },
    }),
  ]);

  const customerByItem = new Map<
    string,
    (typeof latest)[number]["customer"]
  >();
  for (const row of latest) {
    if (!customerByItem.has(row.itemId)) {
      customerByItem.set(row.itemId, row.customer);
    }
  }
  const rows = items
    .map((item) => {
      const balance = held.get(item.id);
      return {
        itemId: item.id,
        qty: balance?.qty ?? 0,
        saldo: balance?.qty ?? 0,
        item,
        customer: customerByItem.get(item.id) ?? null,
        lastOccurredAt: balance?.lastOccurredAt ?? null,
      };
    })
    .sort((a, b) => a.item.name.localeCompare(b.item.name));

  return NextResponse.json(rows);
}

type ReturnInput = {
  itemId: string;
  qty: number;
  damaged: number;
  note?: string | null;
};

export async function POST(request: NextRequest) {
  const g = await guard(["LEADER"]);
  if (g.error) return g.error;

  try {
    const body = await request.json();
    const globalNote =
      typeof body.note === "string" && body.note.trim()
        ? body.note.trim()
        : null;
    const input: ReturnInput[] = Array.isArray(body.items) ? body.items : [];
    if (input.length === 0) {
      return bad("Minimal satu item harus dikembalikan.");
    }

    const totals = new Map<
      string,
      { qty: number; damaged: number; note: string | null }
    >();
    for (const row of input) {
      const itemId = String(row.itemId ?? "");
      const qty = Number(row.qty);
      const damaged = Number(row.damaged ?? 0);
      if (!itemId) return bad("Item wajib dipilih.");
      if (!Number.isInteger(qty) || qty <= 0) {
        return bad("Jumlah kembali harus bilangan bulat lebih dari nol.");
      }
      if (!Number.isInteger(damaged) || damaged < 0) {
        return bad("Jumlah rusak harus bilangan bulat nol atau lebih.");
      }
      if (damaged > qty) {
        return bad("Jumlah rusak tidak boleh melebihi jumlah kembali.");
      }
      const current = totals.get(itemId) ?? {
        qty: 0,
        damaged: 0,
        note: globalNote,
      };
      current.qty += qty;
      current.damaged += damaged;
      if (row.note) current.note = String(row.note);
      totals.set(itemId, current);
    }

    const itemIds = [...totals.keys()];
    const grouped = await prisma.stockLedger.groupBy({
      by: ["itemId"],
      where: { holderId: g.user.id, itemId: { in: itemIds } },
      _sum: { qty: true },
    });
    const balances = new Map(
      grouped.map((row) => [row.itemId, row._sum.qty ?? 0] as const),
    );

    for (const [itemId, row] of totals) {
      const held = balances.get(itemId) ?? 0;
      if (held <= 0) {
        return bad("Item ini tidak sedang Anda pegang.", 409);
      }
      if (row.qty + row.damaged > held) {
        return bad(
          `Jumlah kembali dan rusak melebihi saldo yang Anda pegang (${held}).`,
          409,
        );
      }
    }

    const occurredAt = new Date();
    const legs: LedgerLeg[] = [];
    for (const [itemId, row] of totals) {
      legs.push(
        {
          itemId,
          holderId: g.user.id,
          qty: -row.qty,
          type: "RETURN",
          occurredAt,
          note: row.note,
        },
        {
          itemId,
          holderId: null,
          qty: row.qty,
          type: "RETURN",
          occurredAt,
          note: row.note,
        },
      );
      if (row.damaged > 0) {
        legs.push({
          itemId,
          holderId: g.user.id,
          qty: -row.damaged,
          type: "DAMAGE",
          occurredAt,
          note: row.note,
        });
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const rows = await postLedger(tx, legs, g.user.id);
      await tx.auditLog.create({
        data: {
          actorId: g.user.id,
          action: "RETURN",
          entity: "stock_ledger",
          entityId: rows[0]?.itemId ?? g.user.id,
          meta: JSON.stringify({
            items: [...totals.values()].reduce(
              (sum, row) => sum + row.qty,
              0,
            ),
          }),
        },
      });
      return rows;
    });

    await notifyRoles(["ADMIN"], {
      subject: "Barang dikembalikan",
      message: `${g.user.name} mengembalikan barang ke gudang. Buka Trace Barang untuk rincian.`,
      entity: "stock_ledger",
      entityId: created[0]?.itemId,
    });

    return NextResponse.json({ rows: created }, { status: 201 });
  } catch (error) {
    if (error instanceof InsufficientStockError) {
      return bad(error.message, 409);
    }
    return handlePrismaError(error);
  }
}
