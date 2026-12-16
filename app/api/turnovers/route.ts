import { type NextRequest, NextResponse } from "next/server";

import { bad, guard } from "@/lib/authGuard";
import { notifyRoles, notifyUser } from "@/services/notifications";
import { handlePrismaError } from "@/services/errorHandler";
import { ensureLeaderPersonnel } from "@/services/leaderPersonnel";
import { prisma } from "@/services/prisma";
import {
  InsufficientStockError,
  postLedger,
  type LedgerLeg,
} from "@/services/stockLedger";
import { formatItems, renderNotification } from "@/services/whatsapp/templates";

const ACTIVITY_ORDER = ["RT", "PT", "FIN", "MPT", "UT", "OTHER"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const include = {
  deliveryNote: {
    include: {
      request: {
        select: {
          id: true,
          number: true,
          poNo: true,
          site: true,
          leaderId: true,
          method: true,
          letterNo: true,
          letterDate: true,
          location: true,
          project: true,
          neededAt: true,
          createdAt: true,
          customer: {
            select: { id: true, code: true, name: true, company: true },
          },
          leader: { select: { name: true } },
          crew: {
            select: { personnelId: true, name: true, position: true },
            orderBy: { name: "asc" },
          },
        },
      },
      items: { include: { item: true } },
    },
  },
  submittedBy: { select: { name: true } },
  verifiedBy: { select: { name: true } },
  items: {
    include: {
      item: { include: { supplier: { select: { name: true } } } },
    },
  },
  timesheetEntries: {
    include: {
      customer: { select: { id: true, code: true, name: true, company: true } },
      timesheet: { select: { personnel: { select: { name: true } } } },
    },
    orderBy: { date: "asc" },
  },
} as const;

export async function GET(request: NextRequest) {
  const g = await guard();
  if (g.error) return g.error;

  // Stok gudang menampilkan pergerakan semua leader; leader hanya bisa baca.
  const all = request.nextUrl.searchParams.get("all") === "1";

  const rows = await prisma.turnover.findMany({
    where:
      g.user.role === "LEADER" && !all
        ? { deliveryNote: { request: { leaderId: g.user.id } } }
        : undefined,
    include,
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json(rows);
}

export async function POST(request: NextRequest) {
  const g = await guard(["LEADER"]);
  if (g.error) return g.error;

  try {
    const body = await request.json();
    const rows: {
      itemId: string;
      brought: number;
      used: number;
      returned: number;
      damaged: number;
    }[] = body.items ?? [];

    if (!body.deliveryNoteId || rows.length === 0) {
      return bad("Surat jalan dan rincian pemakaian wajib diisi.");
    }

    const note = await prisma.deliveryNote.findUnique({
      where: { id: body.deliveryNoteId },
      include: {
        items: true,
        request: {
          include: { crew: { select: { personnelId: true } } },
        },
        turnover: true,
      },
    });
    if (!note) return bad("Surat jalan tidak ditemukan.", 404);
    if (note.request.leaderId !== g.user.id) {
      return bad("Anda bukan Leader untuk surat jalan ini.", 403);
    }
    if (note.status !== "CONFIRMED") {
      return bad(
        "Turnover hanya dapat diisi setelah barang keluar dikonfirmasi.",
      );
    }
    if (note.turnover) return bad("Turnover untuk surat jalan ini sudah ada.");

    for (const row of rows) {
      const source = note.items.find((item) => item.itemId === row.itemId);
      if (!source) return bad("Item tidak ada pada surat jalan.");
      const total =
        Number(row.used) + Number(row.returned) + Number(row.damaged);
      if (total !== Number(row.brought) || Number(row.brought) !== source.qty) {
        return bad(
          "Jumlah terpakai + kembali + rusak harus sama dengan jumlah dibawa.",
        );
      }
    }

    const rawActivities: unknown[] = Array.isArray(body.activities)
      ? body.activities
      : [];
    const today = new Date().toISOString().slice(0, 10);
    const requestStart = note.request.createdAt.toISOString().slice(0, 10);

    const leaderPersonnel = await ensureLeaderPersonnel(note.request.leaderId);
    const allowedPersonnel = new Set<string>();
    if (leaderPersonnel) allowedPersonnel.add(leaderPersonnel.id);
    for (const crew of note.request.crew) {
      if (crew.personnelId) allowedPersonnel.add(crew.personnelId);
    }

    const customerByDate = new Map<string, string>();
    const activityLines: {
      dateText: string;
      date: Date;
      customerId: string;
      activities: string[];
      personnelIds: string[];
      note: string | null;
    }[] = [];

    for (const raw of rawActivities) {
      if (!raw || typeof raw !== "object") {
        return bad("Rincian aktivitas tidak valid.");
      }
      const dateText = String("date" in raw ? raw.date : "").slice(0, 10);
      if (!DATE_RE.test(dateText)) {
        return bad("Tanggal aktivitas tidak valid.");
      }
      if (dateText < requestStart) {
        return bad("Tanggal aktivitas tidak boleh sebelum request dibuat.");
      }
      if (dateText > today) {
        return bad("Tanggal aktivitas tidak boleh di masa depan.");
      }
      const date = new Date(`${dateText}T00:00:00.000Z`);
      if (Number.isNaN(date.getTime())) {
        return bad("Tanggal aktivitas tidak valid.");
      }

      const customerId = String(
        "customerId" in raw ? (raw.customerId ?? "") : "",
      ).trim();
      if (!customerId) {
        return bad("Pelanggan aktivitas wajib diisi.");
      }
      const previousCustomer = customerByDate.get(dateText);
      if (previousCustomer && previousCustomer !== customerId) {
        return bad(
          `Tanggal ${dateText} tidak boleh memakai pelanggan berbeda.`,
        );
      }
      customerByDate.set(dateText, customerId);

      const rawAct =
        "activities" in raw && Array.isArray(raw.activities)
          ? raw.activities
          : [];
      const activities: string[] = [];
      for (const value of rawAct) {
        const token = String(value);
        if (!ACTIVITY_ORDER.includes(token)) {
          return bad("Aktivitas harus RT, PT, FIN, MPT, UT, atau OTHER.");
        }
        if (!activities.includes(token)) activities.push(token);
      }
      if (activities.length === 0) {
        return bad("Pilih minimal satu aktivitas per tanggal.");
      }

      const rawPersonnel =
        "personnelIds" in raw && Array.isArray(raw.personnelIds)
          ? raw.personnelIds
          : [];
      const personnelIds = [
        ...new Set(rawPersonnel.map((value) => String(value)).filter(Boolean)),
      ];
      if (personnelIds.length === 0) {
        return bad("Pilih minimal satu personel per tanggal.");
      }
      for (const personnelId of personnelIds) {
        if (!allowedPersonnel.has(personnelId)) {
          return bad(
            "Ada personel di luar tim surat tugas pada rincian aktivitas.",
            403,
          );
        }
      }

      const noteValue =
        "note" in raw && raw.note !== null && raw.note !== undefined
          ? String(raw.note).trim()
          : "";
      activityLines.push({
        dateText,
        date,
        customerId,
        activities,
        personnelIds,
        note: noteValue || null,
      });
    }

    const customerIds = [
      ...new Set(activityLines.map((row) => row.customerId)),
    ];
    if (customerIds.length > 0) {
      const found = await prisma.customer.count({
        where: { id: { in: customerIds } },
      });
      if (found !== customerIds.length) {
        return bad("Ada pelanggan pada aktivitas yang tidak ditemukan.");
      }
    }

    if (activityLines.length > 0) {
      const keys = new Map<
        string,
        { personnelId: string; year: number; month: number }
      >();
      for (const line of activityLines) {
        const year = Number(line.dateText.slice(0, 4));
        const month = Number(line.dateText.slice(5, 7));
        for (const personnelId of line.personnelIds) {
          keys.set(`${personnelId}:${year}:${month}`, {
            personnelId,
            year,
            month,
          });
        }
      }
      const existing = await prisma.timesheet.findMany({
        where: { OR: [...keys.values()] },
        select: { status: true },
      });
      if (existing.some((row) => row.status !== "DRAFT")) {
        return bad(
          "Timesheet personel pada periode ini sudah dikunci (bukan draft).",
          409,
        );
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const turnover = await tx.turnover.create({
        data: {
          deliveryNoteId: note.id,
          submittedById: g.user.id,
          status: "SUBMITTED",
          submittedAt: new Date(),
          note: body.note || null,
          items: {
            create: rows.map((row) => ({
              itemId: row.itemId,
              brought: Number(row.brought),
              used: Number(row.used),
              returned: Number(row.returned),
              damaged: Number(row.damaged),
            })),
          },
        },
        include,
      });

      for (const line of activityLines) {
        const year = Number(line.dateText.slice(0, 4));
        const month = Number(line.dateText.slice(5, 7));
        for (const personnelId of line.personnelIds) {
          const timesheet = await tx.timesheet.upsert({
            where: {
              personnelId_year_month: { personnelId, year, month },
            },
            update: {},
            create: {
              personnelId,
              year,
              month,
              status: "DRAFT",
              createdById: g.user.id,
            },
            select: { id: true },
          });

          const current = await tx.timesheetEntry.findUnique({
            where: {
              timesheetId_date: { timesheetId: timesheet.id, date: line.date },
            },
            select: { activities: true, note: true },
          });
          const mergedActivities = ACTIVITY_ORDER.filter(
            (activity) =>
              line.activities.includes(activity) ||
              (current?.activities.includes(activity) ?? false),
          );
          const noteParts = new Set<string>();
          for (const value of [current?.note, line.note]) {
            if (!value) continue;
            for (const part of value.split(" · ")) {
              const trimmed = part.trim();
              if (trimmed) noteParts.add(trimmed);
            }
          }
          const mergedNote =
            noteParts.size > 0 ? [...noteParts].join(" · ") : null;

          await tx.timesheetEntry.upsert({
            where: {
              timesheetId_date: { timesheetId: timesheet.id, date: line.date },
            },
            update: {
              customerId: line.customerId,
              activities: mergedActivities,
              turnoverId: turnover.id,
              leaderId: note.request.leaderId,
              note: mergedNote,
            },
            create: {
              timesheetId: timesheet.id,
              date: line.date,
              customerId: line.customerId,
              activities: mergedActivities,
              turnoverId: turnover.id,
              leaderId: note.request.leaderId,
              note: mergedNote,
            },
          });
        }
      }

      return turnover;
    });

    await notifyRoles(["ADMIN"], {
      subject: "Turnover menunggu verifikasi",
      message: renderNotification("turnoverSubmitted", {
        number: note.number,
        site: note.request.site,
        leader: g.user.name,
        damaged: `${rows.filter((row) => row.damaged > 0).length} jenis`,
        items: formatItems(created.items),
      }),
      entity: "turnover",
      entityId: created.id,
    });

    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    return handlePrismaError(error);
  }
}

export async function PATCH(request: NextRequest) {
  const g = await guard(["ADMIN"]);
  if (g.error) return g.error;

  try {
    const body = await request.json();
    if (!body.id || body.action !== "verify") {
      return bad("Aksi tidak valid.");
    }

    const turnover = await prisma.turnover.findUnique({
      where: { id: body.id },
      include: {
        items: true,
        deliveryNote: {
          include: {
            request: { select: { id: true, leaderId: true, customerId: true } },
          },
        },
      },
    });
    if (!turnover) return bad("Turnover tidak ditemukan.", 404);
    if (turnover.status !== "SUBMITTED") {
      return bad("Turnover ini tidak menunggu verifikasi.");
    }

    const occurredAt = new Date();
    const leaderId = turnover.deliveryNote.request.leaderId;
    const shared = {
      occurredAt,
      customerId: turnover.deliveryNote.request.customerId,
      requestId: turnover.deliveryNote.requestId,
      deliveryNoteId: turnover.deliveryNoteId,
      turnoverId: turnover.id,
    };

    const verified = await prisma.$transaction(async (tx) => {
      const legs: LedgerLeg[] = [];
      for (const row of turnover.items) {
        if (row.used > 0) {
          legs.push({
            ...shared,
            itemId: row.itemId,
            holderId: leaderId,
            qty: -row.used,
            type: "USAGE",
            idempotencyKey: `USAGE:${turnover.id}:${row.itemId}`,
          });
        }
        if (row.damaged > 0) {
          legs.push({
            ...shared,
            itemId: row.itemId,
            holderId: leaderId,
            qty: -row.damaged,
            type: "DAMAGE",
            idempotencyKey: `DAMAGE:${turnover.id}:${row.itemId}`,
          });
        }
        if (row.returned > 0) {
          legs.push({
            ...shared,
            itemId: row.itemId,
            holderId: leaderId,
            qty: -row.returned,
            type: "RETURN",
            idempotencyKey: `RETURN:${turnover.id}:${row.itemId}:leader`,
          });
          legs.push({
            ...shared,
            itemId: row.itemId,
            holderId: null,
            qty: row.returned,
            type: "RETURN",
            idempotencyKey: `RETURN:${turnover.id}:${row.itemId}:gudang`,
          });
        }
      }
      await postLedger(tx, legs, g.user.id);

      await tx.deliveryNote.update({
        where: { id: turnover.deliveryNoteId },
        data: { status: "COMPLETED" },
      });
      await tx.request.update({
        where: { id: turnover.deliveryNote.requestId },
        data: { status: "COMPLETED" },
      });

      const updated = await tx.turnover.update({
        where: { id: turnover.id },
        data: {
          status: "VERIFIED",
          verifiedById: g.user.id,
          verifiedAt: new Date(),
        },
        include,
      });

      await tx.auditLog.create({
        data: {
          actorId: g.user.id,
          action: "VERIFY",
          entity: "turnover",
          entityId: turnover.id,
        },
      });

      return updated;
    });

    await notifyUser(turnover.deliveryNote.request.leaderId, {
      subject: "Turnover diverifikasi",
      message: renderNotification("turnoverVerified", {
        number: verified.deliveryNote.number,
        poNo: verified.deliveryNote.request.poNo,
        site: verified.deliveryNote.request.site,
        items: formatItems(verified.items),
      }),
      entity: "turnover",
      entityId: verified.id,
    });

    return NextResponse.json(verified);
  } catch (error) {
    if (error instanceof InsufficientStockError) {
      return bad(error.message, 409);
    }
    return handlePrismaError(error);
  }
}
