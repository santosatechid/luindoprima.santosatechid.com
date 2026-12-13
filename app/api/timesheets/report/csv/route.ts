import { type NextRequest } from "next/server";

import { bad, guard } from "@/lib/authGuard";
import {
  TIMESHEET_ACTIVITIES,
  TIMESHEET_REPORT_INCLUDE,
  timesheetReportWhere,
} from "@/lib/pdf/timesheet";
import { prisma } from "@/services/prisma";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 24 * 60 * 60 * 1000;

function parseDateParam(value: string | null) {
  if (!value || !DATE_RE.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function csvCell(value: string | number | null) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

export async function GET(request: NextRequest) {
  const g = await guard();
  if (g.error) return g.error;

  const params = request.nextUrl.searchParams;
  const from = parseDateParam(params.get("from"));
  const to = parseDateParam(params.get("to"));
  if (!from || !to) {
    return bad("Parameter from dan to wajib berformat YYYY-MM-DD.");
  }
  if (from.getTime() > to.getTime()) {
    return bad("Tanggal awal tidak boleh melebihi tanggal akhir.");
  }
  if (to.getTime() - from.getTime() > 366 * DAY) {
    return bad("Rentang laporan maksimal satu tahun.");
  }

  const rows = await prisma.timesheetEntry.findMany({
    where: timesheetReportWhere(
      from,
      to,
      g.user,
      params.get("leaderId") || null,
      params.get("personnelId") || null,
    ),
    include: TIMESHEET_REPORT_INCLUDE,
    orderBy: [{ leaderId: "asc" }, { date: "asc" }],
  });

  const header = [
    "Leader",
    "Personel",
    "Jabatan",
    ...["Tanggal", "Pelanggan"],
    ...TIMESHEET_ACTIVITIES,
    "Catatan",
  ];
  const lines = rows.map((row) => {
    const leader = row.leader?.name ?? row.timesheet.createdBy.name;
    const personnel = row.timesheet.personnel;
    return [
      leader,
      personnel.name,
      personnel.position,
      row.date.toISOString().slice(0, 10),
      row.customer ? row.customer.company || row.customer.name : "",
      ...TIMESHEET_ACTIVITIES.map((activity) =>
        row.activities.includes(activity) ? "1" : "",
      ),
      row.note ?? "",
    ]
      .map(csvCell)
      .join(",");
  });

  const body = `\uFEFF${[header.map(csvCell).join(","), ...lines].join("\n")}`;
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="Laporan-Timesheet-${params.get("from")}-${params.get("to")}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
