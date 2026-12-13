/**
 * Backfill ledger dari riwayat surat jalan & turnover, lalu buka saldo awal.
 * Idempoten: baris dengan idempotencyKey yang sudah ada dilewati.
 *
 * Jalankan sekali setelah migrasi:
 *   bun --env-file=.env prisma/backfill-stock-ledger.ts
 */
import { PrismaPg } from "@prisma/adapter-pg";

import { PrismaClient } from "../prisma/generated/client";

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

type Row = {
  itemId: string;
  holderId: string | null;
  qty: number;
  type: string;
  occurredAt: Date;
  customerId: string | null;
  requestId: string | null;
  deliveryNoteId: string | null;
  turnoverId: string | null;
  note: string | null;
  idempotencyKey: string;
};

async function main() {
  const actor = await prisma.user.findFirst({ select: { id: true } });
  if (!actor) throw new Error("Tidak ada user untuk createdById.");

  const [notes, turnovers] = await Promise.all([
    prisma.deliveryNote.findMany({
      where: { status: { in: ["CONFIRMED", "COMPLETED"] } },
      include: {
        items: true,
        request: { select: { id: true, leaderId: true, customerId: true } },
      },
      orderBy: { issuedAt: "asc" },
    }),
    prisma.turnover.findMany({
      where: { status: "VERIFIED" },
      include: {
        items: true,
        deliveryNote: {
          include: {
            request: { select: { id: true, leaderId: true, customerId: true } },
          },
        },
      },
      orderBy: { verifiedAt: "asc" },
    }),
  ]);

  const rows: Row[] = [];

  for (const note of notes) {
    const at = note.confirmedAt ?? note.issuedAt;
    for (const item of note.items) {
      const base = {
        itemId: item.itemId,
        occurredAt: at,
        customerId: note.request.customerId,
        requestId: note.request.id,
        deliveryNoteId: note.id,
        turnoverId: null,
        note: `Backfill ${note.number}`,
      };
      rows.push(
        {
          ...base,
          holderId: null,
          qty: -item.qty,
          type: "HANDOVER",
          idempotencyKey: `HANDOVER:${note.id}:${item.itemId}:out`,
        },
        {
          ...base,
          holderId: note.request.leaderId,
          qty: item.qty,
          type: "HANDOVER",
          idempotencyKey: `HANDOVER:${note.id}:${item.itemId}:in`,
        },
      );
    }
  }

  for (const turnover of turnovers) {
    const at = turnover.verifiedAt ?? turnover.createdAt;
    const request = turnover.deliveryNote.request;
    for (const item of turnover.items) {
      const base = {
        itemId: item.itemId,
        occurredAt: at,
        customerId: request.customerId,
        requestId: request.id,
        deliveryNoteId: turnover.deliveryNoteId,
        turnoverId: turnover.id,
        note: `Backfill turnover ${turnover.id.slice(-6)}`,
      };
      if (item.used > 0)
        rows.push({
          ...base,
          holderId: request.leaderId,
          qty: -item.used,
          type: "USAGE",
          idempotencyKey: `USAGE:${turnover.id}:${item.itemId}`,
        });
      if (item.damaged > 0)
        rows.push({
          ...base,
          holderId: request.leaderId,
          qty: -item.damaged,
          type: "DAMAGE",
          idempotencyKey: `DAMAGE:${turnover.id}:${item.itemId}`,
        });
      if (item.returned > 0) {
        rows.push(
          {
            ...base,
            holderId: request.leaderId,
            qty: -item.returned,
            type: "RETURN",
            idempotencyKey: `RETURN:${turnover.id}:${item.itemId}:out`,
          },
          {
            ...base,
            holderId: null,
            qty: item.returned,
            type: "RETURN",
            idempotencyKey: `RETURN:${turnover.id}:${item.itemId}:in`,
          },
        );
      }
    }
  }

  const inserted = await prisma.stockLedger.createMany({
    data: rows.map((row) => ({ ...row, createdById: actor.id })),
    skipDuplicates: true,
  });
  console.log(`Ledger replay: ${inserted.count} baris baru dari ${rows.length} baris.`);

  const items = await prisma.item.findMany({ select: { id: true, name: true, stockGudang: true, stockOperasional: true } });
  let opening = 0;
  const mismatch: string[] = [];
  for (const item of items) {
    const [gudang, lapangan] = await Promise.all([
      prisma.stockLedger.aggregate({ where: { itemId: item.id, holderId: null }, _sum: { qty: true } }),
      prisma.stockLedger.aggregate({ where: { itemId: item.id, holderId: { not: null } }, _sum: { qty: true } }),
    ]);
    const gudangSum = gudang._sum.qty ?? 0;
    const lapanganSum = lapangan._sum.qty ?? 0;
    const diff = item.stockGudang - gudangSum;
    if (diff !== 0) {
      await prisma.stockLedger.create({
        data: {
          itemId: item.id,
          holderId: null,
          qty: diff,
          type: "ADJUSTMENT",
          occurredAt: new Date(),
          note: "Opening balance",
          idempotencyKey: `OPENING:${item.id}`,
          createdById: actor.id,
        },
      });
      opening += 1;
    }
    if (item.stockOperasional !== lapanganSum) {
      const diffLapangan = item.stockOperasional - lapanganSum;
      const lastNote = await prisma.deliveryNoteItem.findFirst({
        where: {
          itemId: item.id,
          deliveryNote: { status: { in: ["CONFIRMED", "COMPLETED"] } },
        },
        orderBy: { deliveryNote: { confirmedAt: "desc" } },
        select: { deliveryNote: { select: { request: { select: { leaderId: true } } } } },
      });
      const holderId = lastNote?.deliveryNote.request.leaderId;
      if (holderId) {
        await prisma.stockLedger.create({
          data: {
            itemId: item.id,
            holderId,
            qty: diffLapangan,
            type: "ADJUSTMENT",
            occurredAt: new Date(),
            note: "Opening balance lapangan (atribusi leader terakhir)",
            idempotencyKey: `OPENING-LAPANGAN:${item.id}`,
            createdById: actor.id,
          },
        });
        console.log(
          ` - ${item.name}: +${diffLapangan} ke leader terakhir (${holderId.slice(-6)}).`,
        );
      } else {
        mismatch.push(`${item.name}: counter ${item.stockOperasional}, ledger ${lapanganSum}`);
      }
    }
  }
  console.log(`Opening balance: ${opening} item disesuaikan ke stok gudang.`);
  if (mismatch.length) {
    console.log("Selisih stok operasional tanpa leader (perlu review manual):");
    mismatch.forEach((row) => console.log(" -", row));
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
