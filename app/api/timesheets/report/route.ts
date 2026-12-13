import { type NextRequest, NextResponse } from "next/server";

import { bad, guard } from "@/lib/authGuard";
import {
  groupTimesheetEntries,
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

export async function GET(request: NextRequest) {
  const g = await guard();
  if (g.error) return g.error;

  const params = request.nextUrl.searchParams;
  const fromText = params.get("from");
  const toText = params.get("to");
  const from = parseDateParam(fromText);
  const to = parseDateParam(toText);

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

  return NextResponse.json({
    from: fromText,
    to: toText,
    leaders: groupTimesheetEntries(rows),
  });
}
