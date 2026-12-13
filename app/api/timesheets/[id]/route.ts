import { type NextRequest, NextResponse } from "next/server";

import { bad, guard, type SessionUser } from "@/lib/authGuard";
import type { Prisma } from "@/prisma/generated/client";
import { handlePrismaError } from "@/services/errorHandler";
import { notifyRoles, notifyUser } from "@/services/notifications";
import { prisma } from "@/services/prisma";
import { renderNotification } from "@/services/whatsapp/templates";

const ACTIVITIES = ["RT", "PT", "FIN", "MPT", "UT", "OTHER"] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const detailInclude = {
  personnel: {
    select: { id: true, name: true, position: true, userId: true },
  },
  createdBy: { select: { id: true, name: true } },
  checkedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  entries: {
    include: {
      customer: { select: { id: true, code: true, name: true, company: true } },
      turnover: {
        select: { deliveryNote: { select: { number: true } } },
      },
    },
    orderBy: { date: "asc" },
  },
} as const;

type TimesheetDetail = Prisma.TimesheetGetPayload<{
  include: typeof detailInclude;
}>;

function canView(timesheet: TimesheetDetail, user: SessionUser) {
  if (user.role !== "LEADER") return true;
  return (
    timesheet.createdById === user.id ||
    timesheet.personnel.userId === user.id ||
    timesheet.entries.some((entry) => entry.leaderId === user.id)
  );
}

function parseDate(value: unknown) {
  const text = String(value ?? "").slice(0, 10);
  if (!DATE_RE.test(text)) return null;
  const date = new Date(`${text}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  return { text, date };
}

type EntryInput = {
  date: Date;
  dateText: string;
  customerId: string | null;
  activities: string[];
  note: string | null;
};

function normalizeEntries(value: unknown, timesheet: TimesheetDetail) {
  if (!Array.isArray(value)) {
    return { error: "Daftar entri tidak valid." as const };
  }

  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set<string>();
  const rows: EntryInput[] = [];

  for (const raw of value) {
    if (!raw || typeof raw !== "object") {
      return { error: "Entri harus berupa objek." as const };
    }
    const parsed = parseDate("date" in raw ? raw.date : undefined);
    if (!parsed) {
      return { error: "Tanggal entri tidak valid." as const };
    }
    if (
      parsed.date.getUTCFullYear() !== timesheet.year ||
      parsed.date.getUTCMonth() + 1 !== timesheet.month
    ) {
      return { error: "Tanggal entri harus di bulan timesheet." as const };
    }
    if (parsed.text > today) {
      return { error: "Tanggal entri tidak boleh di masa depan." as const };
    }
    if (seen.has(parsed.text)) {
      return { error: "Tanggal entri tidak boleh dobel." as const };
    }
    seen.add(parsed.text);

    const rawActivities = "activities" in raw ? raw.activities : undefined;
    if (!Array.isArray(rawActivities)) {
      return { error: "Aktivitas entri tidak valid." as const };
    }
    const activities: string[] = [];
    for (const activity of rawActivities) {
      const token = String(activity);
      if (!(ACTIVITIES as readonly string[]).includes(token)) {
        return {
          error: "Aktivitas harus RT, PT, FIN, MPT, UT, atau OTHER." as const,
        };
      }
      if (!activities.includes(token)) activities.push(token);
    }

    const rawCustomerId = "customerId" in raw ? raw.customerId : undefined;
    const customerId =
      rawCustomerId !== null &&
      rawCustomerId !== undefined &&
      String(rawCustomerId).trim()
        ? String(rawCustomerId).trim()
        : null;
    if (activities.length > 0 && !customerId) {
      return { error: "Pelanggan wajib dipilih jika ada aktivitas." as const };
    }

    const note = "note" in raw ? raw.note : undefined;
    rows.push({
      date: parsed.date,
      dateText: parsed.text,
      customerId,
      activities,
      note:
        note === null || note === undefined
          ? null
          : String(note).trim() || null,
    });
  }

  return { rows };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const g = await guard();
  if (g.error) return g.error;

  const { id } = await params;
  const timesheet = await prisma.timesheet.findUnique({
    where: { id },
    include: detailInclude,
  });
  if (!timesheet) return bad("Timesheet tidak ditemukan.", 404);
  if (!canView(timesheet, g.user)) {
    return bad("Anda tidak memiliki akses ke timesheet ini.", 403);
  }
  return NextResponse.json(timesheet);
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const g = await guard();
  if (g.error) return g.error;

  try {
    const { id } = await params;
    const timesheet = await prisma.timesheet.findUnique({
      where: { id },
      include: detailInclude,
    });
    if (!timesheet) return bad("Timesheet tidak ditemukan.", 404);

    const body = await request.json();

    if (body.entries !== undefined) {
      if (g.user.role !== "LEADER") {
        return bad("Hanya Leader yang boleh mengisi entri timesheet.", 403);
      }
      if (timesheet.createdById !== g.user.id) {
        return bad("Anda bukan pembuat timesheet ini.", 403);
      }
      if (timesheet.status !== "DRAFT") {
        return bad("Entri hanya bisa diubah saat timesheet masih draft.");
      }

      const normalized = normalizeEntries(body.entries, timesheet);
      if ("error" in normalized) {
        return bad(normalized.error ?? "Entri timesheet tidak valid.");
      }
      const rows = normalized.rows;

      const customerIds = [
        ...new Set(
          rows
            .map((row) => row.customerId)
            .filter((row): row is string => Boolean(row)),
        ),
      ];
      if (customerIds.length > 0) {
        const found = await prisma.customer.count({
          where: { id: { in: customerIds } },
        });
        if (found !== customerIds.length) {
          return bad("Ada pelanggan yang tidak ditemukan.");
        }
      }

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.timesheetEntry.findMany({
          where: { timesheetId: id },
          select: { date: true, turnoverId: true, leaderId: true },
        });
        const linkByDate = new Map(
          existing.map((entry) => [
            entry.date.toISOString().slice(0, 10),
            { turnoverId: entry.turnoverId, leaderId: entry.leaderId },
          ]),
        );

        await tx.timesheetEntry.deleteMany({ where: { timesheetId: id } });
        if (rows.length > 0) {
          await tx.timesheetEntry.createMany({
            data: rows.map((row) => {
              const link = linkByDate.get(row.dateText);
              return {
                timesheetId: id,
                date: row.date,
                customerId: row.customerId,
                activities: row.activities,
                note: row.note,
                turnoverId: link?.turnoverId ?? null,
                leaderId: link?.leaderId ?? g.user.id,
              };
            }),
          });
        }

        await tx.auditLog.create({
          data: {
            actorId: g.user.id,
            action: "UPDATE_ENTRIES",
            entity: "timesheet",
            entityId: id,
            meta: JSON.stringify({ entries: rows.length }),
          },
        });

        return tx.timesheet.findUnique({
          where: { id },
          include: detailInclude,
        });
      });

      return NextResponse.json(updated);
    }

    const action = String(body.action ?? "");

    if (action === "submit") {
      if (g.user.role !== "LEADER") {
        return bad("Hanya Leader yang boleh mengajukan timesheet.", 403);
      }
      if (timesheet.createdById !== g.user.id) {
        return bad("Anda bukan pembuat timesheet ini.", 403);
      }
      if (timesheet.status !== "DRAFT") {
        return bad("Hanya timesheet draft yang bisa diajukan.");
      }
      const updated = await prisma.timesheet.update({
        where: { id },
        data: { status: "SUBMITTED", submittedAt: new Date() },
        include: detailInclude,
      });
      await audit(g.user.id, "SUBMIT", id);
      await notifyRoles(["ADMIN"], {
        subject: "Timesheet menunggu pemeriksaan",
        message: renderNotification("timesheetSubmitted", sheetVars(updated)),
        entity: "timesheet",
        entityId: id,
      });
      return NextResponse.json(updated);
    }

    if (action === "check") {
      if (g.user.role !== "ADMIN") {
        return bad("Hanya Admin yang boleh memeriksa timesheet.", 403);
      }
      if (timesheet.status !== "SUBMITTED") {
        return bad("Timesheet belum diajukan atau sudah diperiksa.");
      }
      const updated = await prisma.timesheet.update({
        where: { id },
        data: {
          status: "CHECKED",
          checkedById: g.user.id,
          checkedAt: new Date(),
        },
        include: detailInclude,
      });
      await audit(g.user.id, "CHECK", id);
      await notifyRoles(["DIREKTUR"], {
        subject: "Timesheet menunggu persetujuan",
        message: renderNotification("timesheetChecked", sheetVars(updated)),
        entity: "timesheet",
        entityId: id,
      });
      return NextResponse.json(updated);
    }

    if (action === "approve") {
      if (g.user.role !== "DIREKTUR") {
        return bad("Hanya Direktur yang boleh menyetujui timesheet.", 403);
      }
      if (timesheet.status !== "CHECKED") {
        return bad("Timesheet harus diperiksa Admin sebelum disetujui.");
      }
      const updated = await prisma.timesheet.update({
        where: { id },
        data: {
          status: "APPROVED",
          approvedById: g.user.id,
          approvedAt: new Date(),
        },
        include: detailInclude,
      });
      await audit(g.user.id, "APPROVE", id);
      await notifyUser(timesheet.createdById, {
        subject: "Timesheet disetujui",
        message: renderNotification("timesheetApproved", sheetVars(updated)),
        entity: "timesheet",
        entityId: id,
      });
      return NextResponse.json(updated);
    }

    if (action === "reopen") {
      if (g.user.role === "ADMIN") {
        if (timesheet.status !== "CHECKED") {
          return bad(
            "Admin hanya bisa membuka kembali timesheet yang sudah diperiksa.",
          );
        }
      } else if (g.user.role === "DIREKTUR") {
        if (timesheet.status !== "APPROVED") {
          return bad(
            "Direktur hanya bisa membuka kembali timesheet yang disetujui.",
          );
        }
      } else {
        return bad("Anda tidak memiliki akses untuk membuka timesheet.", 403);
      }

      const updated = await prisma.timesheet.update({
        where: { id },
        data: {
          status: "DRAFT",
          submittedAt: null,
          checkedById: null,
          checkedAt: null,
          approvedById: null,
          approvedAt: null,
        },
        include: detailInclude,
      });
      await audit(g.user.id, "REOPEN", id);
      await notifyUser(timesheet.createdById, {
        subject: "Timesheet dikembalikan",
        message: renderNotification("timesheetReturned", {
          ...sheetVars(updated),
          by: g.user.role === "ADMIN" ? "Admin" : "Direktur",
          note: String(body.note ?? "").trim() || "—",
        }),
        entity: "timesheet",
        entityId: id,
      });
      return NextResponse.json(updated);
    }

    return bad("Aksi timesheet tidak valid.");
  } catch (error) {
    return handlePrismaError(error);
  }
}

function sheetVars(sheet: TimesheetDetail) {
  const month = new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
  }).format(new Date(Date.UTC(sheet.year, sheet.month - 1, 1)));
  return {
    personnel: sheet.personnel.name,
    period: month,
    leader: sheet.createdBy.name,
    days: sheet.entries.length,
  };
}

function audit(actorId: string, action: string, entityId: string) {
  return prisma.auditLog.create({
    data: { actorId, action, entity: "timesheet", entityId },
  });
}
