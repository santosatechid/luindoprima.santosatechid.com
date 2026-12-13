import { type NextRequest, NextResponse } from "next/server";

import { bad, guard } from "@/lib/authGuard";
import type { Prisma } from "@/prisma/generated/client";
import { handlePrismaError } from "@/services/errorHandler";
import { prisma } from "@/services/prisma";

const ACTIVITIES = ["RT", "PT", "FIN", "MPT", "UT", "OTHER"] as const;
const STATUSES = ["DRAFT", "SUBMITTED", "CHECKED", "APPROVED"] as const;

const listInclude = {
  personnel: {
    select: { id: true, name: true, position: true, userId: true },
  },
  createdBy: { select: { id: true, name: true } },
  checkedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  entries: { select: { activities: true } },
} as const;

function totalsFor(entries: { activities: string[] }[]) {
  const totals = Object.fromEntries(
    ACTIVITIES.map((activity) => [activity, 0]),
  ) as Record<string, number>;
  for (const entry of entries) {
    for (const activity of entry.activities) {
      if (activity in totals) totals[activity] += 1;
    }
  }
  return totals;
}

/**
 * Personel yang boleh diisi leader: personel dengan akun leader tersebut
 * ditambah personel yang pernah masuk surat tugas leader.
 */
async function allowedPersonnel(leaderId: string) {
  const [own, crew] = await Promise.all([
    prisma.personnel.findMany({
      where: { userId: leaderId, isActive: true },
      select: { id: true, name: true, position: true },
    }),
    prisma.requestPersonnel.findMany({
      where: {
        personnelId: { not: null },
        request: { leaderId },
        personnel: { isActive: true },
      },
      select: {
        personnel: { select: { id: true, name: true, position: true } },
      },
    }),
  ]);

  const map = new Map<string, { id: string; name: string; position: string }>();
  for (const row of own) map.set(row.id, row);
  for (const row of crew) {
    if (row.personnel) map.set(row.personnel.id, row.personnel);
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function optionalInt(value: string | null, min: number, max: number) {
  if (!value) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

export async function GET(request: NextRequest) {
  const g = await guard();
  if (g.error) return g.error;

  const params = request.nextUrl.searchParams;

  if (params.get("options") === "1") {
    const personnel =
      g.user.role === "LEADER"
        ? await allowedPersonnel(g.user.id)
        : await prisma.personnel.findMany({
            where: { isActive: true },
            select: { id: true, name: true, position: true },
            orderBy: { name: "asc" },
          });
    return NextResponse.json({ personnel });
  }

  const year = optionalInt(params.get("year"), 2000, 2100);
  const month = optionalInt(params.get("month"), 1, 12);
  if (year === null) return bad("Tahun tidak valid.");
  if (month === null) return bad("Bulan tidak valid.");

  const personnelId = params.get("personnelId") || undefined;
  const status = params.get("status") || undefined;
  if (status && !(STATUSES as readonly string[]).includes(status)) {
    return bad("Status timesheet tidak valid.");
  }

  const filters: Prisma.TimesheetWhereInput[] = [];
  if (g.user.role === "LEADER") {
    filters.push({
      OR: [
        { createdById: g.user.id },
        { entries: { some: { leaderId: g.user.id } } },
      ],
    });
  }
  if (year !== undefined) filters.push({ year });
  if (month !== undefined) filters.push({ month });
  if (personnelId) filters.push({ personnelId });
  if (status) filters.push({ status });

  const rows = await prisma.timesheet.findMany({
    where: filters.length > 0 ? { AND: filters } : undefined,
    include: listInclude,
    orderBy: [{ year: "desc" }, { month: "desc" }, { createdAt: "desc" }],
  });

  return NextResponse.json(
    rows.map(({ entries, ...row }) => ({
      ...row,
      days: entries.length,
      totals: totalsFor(entries),
    })),
  );
}

export async function POST(request: NextRequest) {
  const g = await guard(["LEADER"]);
  if (g.error) return g.error;

  try {
    const body = await request.json();
    const year = Number(body.year);
    const month = Number(body.month);
    const personnelId = String(body.personnelId ?? "");

    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return bad("Tahun timesheet tidak valid.");
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      return bad("Bulan timesheet tidak valid.");
    }
    if (!personnelId) return bad("Personel wajib dipilih.");

    const allowed = await allowedPersonnel(g.user.id);
    if (!allowed.some((row) => row.id === personnelId)) {
      return bad("Personel berada di luar tim Anda.", 403);
    }

    const existing = await prisma.timesheet.findUnique({
      where: { personnelId_year_month: { personnelId, year, month } },
      select: { id: true },
    });
    if (existing) {
      return bad("Timesheet personel untuk bulan ini sudah ada.", 409);
    }

    const created = await prisma.timesheet.create({
      data: {
        personnelId,
        year,
        month,
        status: "DRAFT",
        note: body.note ? String(body.note).trim() || null : null,
        createdById: g.user.id,
      },
      include: listInclude,
    });

    await prisma.auditLog.create({
      data: {
        actorId: g.user.id,
        action: "CREATE",
        entity: "timesheet",
        entityId: created.id,
        meta: JSON.stringify({ personnelId, year, month }),
      },
    });

    const { entries, ...row } = created;
    return NextResponse.json(
      { ...row, days: entries.length, totals: totalsFor(entries) },
      { status: 201 },
    );
  } catch (error) {
    return handlePrismaError(error);
  }
}
