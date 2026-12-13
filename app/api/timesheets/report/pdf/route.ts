import { type NextRequest } from "next/server";

import { bad, guard } from "@/lib/authGuard";
import {
  buildTimesheetReportPdf,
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

  const groups = groupTimesheetEntries(rows);
  const formatter = new Intl.DateTimeFormat("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const period = `${formatter.format(from)} – ${formatter.format(to)}`;
  const bytes = await buildTimesheetReportPdf(groups, period);

  return new Response(bytes.buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Laporan-Timesheet-${params.get("from")}-${params.get("to")}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
