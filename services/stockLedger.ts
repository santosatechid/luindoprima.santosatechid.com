import type { Prisma } from "@/prisma/generated/client";

export type LedgerType =
  | "INCOMING"
  | "HANDOVER"
  | "USAGE"
  | "RETURN"
  | "DAMAGE"
  | "TRANSFER"
  | "ADJUSTMENT";

export type LedgerLeg = {
  itemId: string;
  /** null = gudang */
  holderId: string | null;
  qty: number;
  type: LedgerType;
  occurredAt?: Date;
  customerId?: string | null;
  requestId?: string | null;
  deliveryNoteId?: string | null;
  turnoverId?: string | null;
  note?: string | null;
  idempotencyKey?: string | null;
};

export class InsufficientStockError extends Error {}

function legKey(leg: LedgerLeg) {
  return `${leg.itemId}:${leg.holderId ?? "gudang"}`;
}

async function balanceOf(
  tx: Prisma.TransactionClient,
  itemId: string,
  holderId: string | null,
) {
  const agg = await tx.stockLedger.aggregate({
    where: { itemId, holderId },
    _sum: { qty: true },
  });
  return agg._sum.qty ?? 0;
}

/**
 * Satu-satunya pintu mutasi stok. Menulis baris ledger DAN menyesuaikan
 * counter Item (gudang untuk holder null, operasional untuk holder user)
 * dalam transaksi pemanggil. Qty bertanda; saldo tidak boleh negatif.
 */
export async function postLedger(
  tx: Prisma.TransactionClient,
  legs: LedgerLeg[],
  actorId: string,
) {
  if (legs.length === 0) return [];

  const keys = legs
    .map((leg) => leg.idempotencyKey)
    .filter((key): key is string => Boolean(key));
  const seen = keys.length
    ? new Set(
        (
          await tx.stockLedger.findMany({
            where: { idempotencyKey: { in: keys } },
            select: { idempotencyKey: true },
          })
        ).map((row) => row.idempotencyKey),
      )
    : new Set<string | null>();
  const fresh = legs.filter(
    (leg) => !leg.idempotencyKey || !seen.has(leg.idempotencyKey),
  );
  if (fresh.length === 0) return [];

  const deltas = new Map<string, { itemId: string; holderId: string | null; qty: number }>();
  for (const leg of fresh) {
    const key = legKey(leg);
    const current = deltas.get(key) ?? {
      itemId: leg.itemId,
      holderId: leg.holderId,
      qty: 0,
    };
    current.qty += leg.qty;
    deltas.set(key, current);
  }

  const negative = [...deltas.values()].filter((row) => row.qty < 0);
  if (negative.length > 0) {
    const itemIds = [...new Set(negative.map((row) => row.itemId))];
    const items = await tx.item.findMany({
      where: { id: { in: itemIds } },
      select: { id: true, name: true, unit: true },
    });
    for (const row of negative) {
      const current = await balanceOf(tx, row.itemId, row.holderId);
      if (current + row.qty < 0) {
        const item = items.find((value) => value.id === row.itemId);
        throw new InsufficientStockError(
          `Stok ${item?.name ?? "item"} tidak cukup. Tersedia ${current} ${item?.unit ?? "unit"}, dibutuhkan ${Math.abs(row.qty)}.`,
        );
      }
    }
  }

  await tx.stockLedger.createMany({
    data: fresh.map((leg) => ({
      itemId: leg.itemId,
      holderId: leg.holderId,
      qty: leg.qty,
      type: leg.type,
      occurredAt: leg.occurredAt ?? new Date(),
      customerId: leg.customerId ?? null,
      requestId: leg.requestId ?? null,
      deliveryNoteId: leg.deliveryNoteId ?? null,
      turnoverId: leg.turnoverId ?? null,
      note: leg.note ?? null,
      idempotencyKey: leg.idempotencyKey ?? null,
      createdById: actorId,
    })),
  });

  const perItem = new Map<string, { gudang: number; lapangan: number }>();
  for (const leg of fresh) {
    const current = perItem.get(leg.itemId) ?? { gudang: 0, lapangan: 0 };
    if (leg.holderId === null) current.gudang += leg.qty;
    else current.lapangan += leg.qty;
    perItem.set(leg.itemId, current);
  }
  for (const [itemId, delta] of perItem) {
    if (delta.gudang === 0 && delta.lapangan === 0) continue;
    await tx.item.update({
      where: { id: itemId },
      data: {
        stockGudang: { increment: delta.gudang },
        stockOperasional: { increment: delta.lapangan },
      },
    });
  }

  return fresh;
}
