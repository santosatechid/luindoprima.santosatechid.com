import { type NextRequest, NextResponse } from "next/server";

import { bad, guard } from "@/lib/authGuard";
import { handlePrismaError } from "@/services/errorHandler";
import { notifyUser } from "@/services/notifications";
import { prisma } from "@/services/prisma";
import {
  InsufficientStockError,
  postLedger,
  type LedgerLeg,
} from "@/services/stockLedger";

type TransferInput = { itemId: string; qty: number };

export async function POST(request: NextRequest) {
  const g = await guard(["LEADER"]);
  if (g.error) return g.error;

  try {
    const body = await request.json();
    const toLeaderId = String(body.toLeaderId ?? "");
    const input: TransferInput[] = Array.isArray(body.items) ? body.items : [];
    const note = body.note ? String(body.note) : null;

    if (!toLeaderId) return bad("Leader tujuan wajib dipilih.");
    if (toLeaderId === g.user.id) {
      return bad("Tidak dapat mentransfer barang ke diri sendiri.");
    }
    if (input.length === 0) {
      return bad("Minimal satu item harus ditransfer.");
    }

    const target = await prisma.user.findUnique({
      where: { id: toLeaderId },
      select: { id: true, name: true, role: true },
    });
    if (!target) return bad("Leader tujuan tidak ditemukan.", 404);
    if (target.role !== "LEADER") {
      return bad("Tujuan transfer harus leader.");
    }

    const totals = new Map<string, number>();
    for (const row of input) {
      const itemId = String(row.itemId ?? "");
      const qty = Number(row.qty);
      if (!itemId) return bad("Item wajib dipilih.");
      if (!Number.isInteger(qty) || qty <= 0) {
        return bad("Jumlah transfer harus bilangan bulat lebih dari nol.");
      }
      totals.set(itemId, (totals.get(itemId) ?? 0) + qty);
    }

    const occurredAt = new Date();
    const legs: LedgerLeg[] = [];
    for (const [itemId, qty] of totals) {
      legs.push(
        {
          itemId,
          holderId: g.user.id,
          qty: -qty,
          type: "TRANSFER",
          occurredAt,
          note,
        },
        {
          itemId,
          holderId: toLeaderId,
          qty,
          type: "TRANSFER",
          occurredAt,
          note,
        },
      );
    }

    const created = await prisma.$transaction(async (tx) => {
      const rows = await postLedger(tx, legs, g.user.id);
      await tx.auditLog.create({
        data: {
          actorId: g.user.id,
          action: "TRANSFER",
          entity: "stock_ledger",
          entityId: rows[0]?.itemId ?? toLeaderId,
          meta: JSON.stringify({ toLeaderId, items: input.length }),
        },
      });
      return rows;
    });

    const totalQty = [...totals.values()].reduce((sum, qty) => sum + qty, 0);
    await notifyUser(target.id, {
      subject: "Transfer barang masuk",
      message: `${g.user.name} mentransfer ${totalQty} unit barang kepada Anda. Buka Trace Barang untuk rincian.`,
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
