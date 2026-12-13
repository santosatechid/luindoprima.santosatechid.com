import { NextResponse } from "next/server";

import type {
  DashboardTask,
  DashboardTaskGroup,
  DashboardTaskType,
} from "@/hooks/inventory/useDashboardTasks";
import { guard } from "@/lib/authGuard";
import { prisma } from "@/services/prisma";

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

const MAX_ITEMS = 5;

const daysSince = (date: Date | null | undefined, now: Date) =>
  date
    ? Math.max(
        0,
        Math.floor((now.getTime() - new Date(date).getTime()) / 86_400_000),
      )
    : 0;

function group(
  type: DashboardTaskType,
  label: string,
  items: DashboardTask[],
): DashboardTaskGroup {
  return {
    type,
    label,
    count: items.length,
    totalCount: items.length,
    items: items.slice(0, MAX_ITEMS),
  };
}

export async function GET() {
  const g = await guard();
  if (g.error) return g.error;

  // ADMIN/DIREKTUR tidak punya tugas personal; kembalikan daftar kosong.
  if (g.user.role !== "LEADER") {
    return NextResponse.json({ groups: [] });
  }

  const now = new Date();
  const currentYear = now.getFullYear();
  // 1-based, sama dengan kolom Timesheet.month.
  const currentMonth = now.getMonth() + 1;

  const [notes, timesheets] = await Promise.all([
    prisma.deliveryNote.findMany({
      where: {
        status: "CONFIRMED",
        turnover: null,
        request: { leaderId: g.user.id },
      },
      select: {
        id: true,
        number: true,
        issuedAt: true,
        confirmedAt: true,
        request: {
          select: {
            site: true,
            poNo: true,
            customer: { select: { name: true } },
          },
        },
      },
      orderBy: { confirmedAt: "asc" },
    }),
    prisma.timesheet.findMany({
      where: {
        createdById: g.user.id,
        status: "DRAFT",
        entries: { some: {} },
      },
      select: {
        id: true,
        year: true,
        month: true,
        createdAt: true,
        personnel: { select: { name: true } },
      },
      orderBy: [{ year: "asc" }, { month: "asc" }],
    }),
  ]);

  const turnoverItems: DashboardTask[] = notes.map((note) => {
    const since = note.confirmedAt ?? note.issuedAt;
    const ageDays = daysSince(since, now);
    return {
      id: note.id,
      title: note.number,
      subtitle: [
        note.request.site,
        note.request.customer?.name ?? note.request.poNo,
      ]
        .filter(Boolean)
        .join(" · "),
      href: "/turnover",
      ageDays,
      overdue: ageDays > 3,
    };
  });

  const isPast = (row: { year: number; month: number }) =>
    row.year < currentYear ||
    (row.year === currentYear && row.month < currentMonth);

  const draftTimesheets: DashboardTask[] = [];
  const submitTimesheets: DashboardTask[] = [];

  for (const row of timesheets) {
    const task: DashboardTask = {
      id: row.id,
      title: row.personnel.name,
      subtitle: `${MONTHS[row.month - 1]} ${row.year}`,
      href: "/timesheets",
      ageDays: daysSince(row.createdAt, now),
      overdue: isPast(row),
    };
    if (isPast(row)) submitTimesheets.push(task);
    else draftTimesheets.push(task);
  }

  // Alat yang masih dipegang leader. Bila ada surat jalan terkonfirmasi
  // yang belum di-turnover, tugasnya sudah terwakili TURNOVER_PENDING.
  const heldEquipment: DashboardTask[] = [];
  if (notes.length === 0) {
    const ledger = await prisma.stockLedger.groupBy({
      by: ["itemId"],
      where: { holderId: g.user.id, item: { kind: "EQUIPMENT" } },
      _sum: { qty: true },
      _max: { occurredAt: true },
    });
    const held = ledger
      .map((row) => ({
        itemId: row.itemId,
        qty: row._sum.qty ?? 0,
        lastAt: row._max.occurredAt,
      }))
      .filter((row) => row.qty > 0);

    if (held.length > 0) {
      const items = await prisma.item.findMany({
        where: { id: { in: held.map((row) => row.itemId) } },
        select: {
          id: true,
          code: true,
          name: true,
          unit: true,
          serialNo: true,
        },
      });
      const byId = new Map(items.map((item) => [item.id, item]));

      for (const row of held) {
        const item = byId.get(row.itemId);
        if (!item) continue;
        heldEquipment.push({
          id: item.id,
          title: item.name,
          subtitle: [item.code, `${row.qty} ${item.unit}`, item.serialNo]
            .filter(Boolean)
            .join(" · "),
          href: "/returns",
          ageDays: daysSince(row.lastAt, now),
          overdue: false,
        });
      }
      heldEquipment.sort((a, b) => b.ageDays - a.ageDays);
    }
  }

  const overdueEquipment = heldEquipment
    .filter((task) => task.ageDays > 3)
    .map((task) => ({ ...task, overdue: true }));
  const returnEquipment = heldEquipment.filter((task) => task.ageDays <= 3);

  const groups: DashboardTaskGroup[] = [
    group("TURNOVER_PENDING", "Turnover Menunggu", turnoverItems),
    group("TIMESHEET_DRAFT", "Timesheet Draft", draftTimesheets),
    group("TIMESHEET_SUBMIT", "Timesheet Belum Dikirim", submitTimesheets),
    group("EQUIPMENT_RETURN", "Alat Masih Dipegang", returnEquipment),
    group("EQUIPMENT_OVERDUE", "Alat Terlambat Kembali", overdueEquipment),
  ];

  return NextResponse.json({ groups });
}
