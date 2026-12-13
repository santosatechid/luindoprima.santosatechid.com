import { bad, guard } from "@/lib/authGuard";
import { buildTimesheetPdf, periodLabel } from "@/lib/pdf/timesheet";
import { prisma } from "@/services/prisma";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const g = await guard();
  if (g.error) return g.error;

  const { id } = await params;
  const timesheet = await prisma.timesheet.findUnique({
    where: { id },
    include: {
      personnel: {
        select: { name: true, position: true, level: true, userId: true },
      },
      createdBy: { select: { name: true } },
      checkedBy: { select: { name: true } },
      approvedBy: { select: { name: true } },
      entries: {
        include: {
          customer: { select: { name: true, company: true } },
        },
        orderBy: { date: "asc" },
      },
    },
  });

  if (!timesheet) return bad("Timesheet tidak ditemukan.", 404);
  if (
    g.user.role === "LEADER" &&
    timesheet.createdById !== g.user.id &&
    timesheet.personnel.userId !== g.user.id &&
    !timesheet.entries.some((entry) => entry.leaderId === g.user.id)
  ) {
    return bad("Anda tidak memiliki akses ke timesheet ini.", 403);
  }

  const bytes = await buildTimesheetPdf(timesheet);
  const safeName = timesheet.personnel.name.replace(/[^a-zA-Z0-9-_]+/g, "-");
  const period = periodLabel(timesheet.month, timesheet.year).replace(
    /\s+/g,
    "-",
  );
  return new Response(bytes.buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="Timesheet-${safeName}-${period}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
