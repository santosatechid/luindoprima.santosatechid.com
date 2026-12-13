import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  PDFDocument,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";

import { pdfDate } from "@/lib/pdf/letter";
import type { Prisma } from "@/prisma/generated/client";

export const TIMESHEET_ACTIVITIES = [
  "RT",
  "PT",
  "FIN",
  "MPT",
  "UT",
  "OTHER",
] as const;

export type TimesheetActivity = (typeof TIMESHEET_ACTIVITIES)[number];

const MONTHS = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

// Template kertas: A4 landscape, satu halaman per personel.
const PAGE = { width: 841.89, height: 595.28 };
const MARGIN = 30;
const CONTENT_WIDTH = PAGE.width - MARGIN * 2;

const INK = rgb(0.08, 0.12, 0.09);
const MUTED = rgb(0.38, 0.43, 0.4);
const BRAND = rgb(0.113, 0.612, 0.184);
const BRAND_TINT = rgb(0.918, 0.973, 0.925);
const HAIRLINE = rgb(0.8, 0.85, 0.81);
const PAPER = rgb(1, 1, 1);

const COLUMNS: {
  key: string;
  label: string;
  width: number;
  align: "left" | "center";
}[] = [
  { key: "no", label: "No", width: 28, align: "center" },
  { key: "date", label: "Tanggal", width: 74, align: "left" },
  { key: "customer", label: "Client/PT", width: 170, align: "left" },
  { key: "RT", label: "RT", width: 42, align: "center" },
  { key: "FIN", label: "FIN (DPI)", width: 52, align: "center" },
  { key: "MPT", label: "MPT (DPT)", width: 52, align: "center" },
  { key: "UT", label: "UT", width: 38, align: "center" },
  { key: "OTHER", label: "Lain-lain", width: 66, align: "center" },
  { key: "note", label: "Keterangan", width: 259.89, align: "left" },
];

const HEADER_HEIGHT = 16;
const ROW_HEIGHT = 10.6;
const FOOTER_HEIGHT = 15;

const DAY = 24 * 60 * 60 * 1000;

export function timesheetReportWhere(
  from: Date,
  to: Date,
  user: { id: string; role: string },
  leaderId: string | null,
  personnelId: string | null,
) {
  const filters: Prisma.TimesheetEntryWhereInput[] = [
    { date: { gte: from, lte: new Date(to.getTime() + DAY - 1) } },
  ];
  if (personnelId) filters.push({ timesheet: { personnelId } });
  if (leaderId) {
    filters.push({
      OR: [
        { leaderId },
        { leaderId: null, timesheet: { createdById: leaderId } },
      ],
    });
  }
  if (user.role === "LEADER") {
    filters.push({
      OR: [
        { leaderId: user.id },
        { leaderId: null, timesheet: { createdById: user.id } },
      ],
    });
  }
  return { AND: filters } satisfies Prisma.TimesheetEntryWhereInput;
}

export const TIMESHEET_REPORT_INCLUDE = {
  customer: { select: { name: true, company: true } },
  leader: { select: { id: true, name: true } },
  timesheet: {
    select: {
      createdById: true,
      createdBy: { select: { name: true } },
      checkedBy: { select: { name: true } },
      approvedBy: { select: { name: true } },
      personnel: {
        select: { id: true, name: true, position: true, level: true },
      },
    },
  },
} as const;

export type TimesheetEntryInput = {
  date: Date;
  activities: string[];
  note: string | null;
  customer: { name: string; company: string | null } | null;
  leader: { id: string; name: string } | null;
  timesheet: {
    createdById: string;
    createdBy: { name: string };
    checkedBy: { name: string } | null;
    approvedBy: { name: string } | null;
    personnel: {
      id: string;
      name: string;
      position: string;
      level: string | null;
    };
  };
};

export type ReportEntry = {
  date: string;
  customer: string | null;
  activities: string[];
  note: string | null;
};

export type ReportPersonnel = {
  personnelId: string;
  name: string;
  position: string;
  level: string | null;
  checkedByName: string | null;
  approvedByName: string | null;
  entries: ReportEntry[];
  totals: Record<string, number>;
};

export type ReportLeader = {
  leaderId: string;
  name: string;
  personnel: ReportPersonnel[];
  totals: Record<string, number>;
};

export function activityTotals(entries: { activities: string[] }[]) {
  const totals = Object.fromEntries(
    TIMESHEET_ACTIVITIES.map((activity) => [activity, 0]),
  ) as Record<string, number>;
  for (const entry of entries) {
    for (const activity of entry.activities) {
      if (activity in totals) totals[activity] += 1;
    }
  }
  return totals;
}

export function groupTimesheetEntries(
  rows: TimesheetEntryInput[],
): ReportLeader[] {
  const leaders = new Map<
    string,
    { leaderId: string; name: string; personnel: Map<string, ReportPersonnel> }
  >();

  for (const row of rows) {
    const leaderId = row.leader?.id ?? row.timesheet.createdById;
    const leaderName = row.leader?.name ?? row.timesheet.createdBy.name;
    let leader = leaders.get(leaderId);
    if (!leader) {
      leader = { leaderId, name: leaderName, personnel: new Map() };
      leaders.set(leaderId, leader);
    }
    const personnelId = row.timesheet.personnel.id;
    let personnel = leader.personnel.get(personnelId);
    if (!personnel) {
      personnel = {
        personnelId,
        name: row.timesheet.personnel.name,
        position: row.timesheet.personnel.position,
        level: row.timesheet.personnel.level,
        checkedByName: row.timesheet.checkedBy?.name ?? null,
        approvedByName: row.timesheet.approvedBy?.name ?? null,
        entries: [],
        totals: {},
      };
      leader.personnel.set(personnelId, personnel);
    }
    if (!personnel.checkedByName && row.timesheet.checkedBy?.name) {
      personnel.checkedByName = row.timesheet.checkedBy.name;
    }
    if (!personnel.approvedByName && row.timesheet.approvedBy?.name) {
      personnel.approvedByName = row.timesheet.approvedBy.name;
    }
    personnel.entries.push({
      date: row.date.toISOString().slice(0, 10),
      customer: row.customer ? row.customer.company || row.customer.name : null,
      activities: [...row.activities],
      note: row.note,
    });
  }

  return [...leaders.values()]
    .map((leader) => {
      const personnel = [...leader.personnel.values()]
        .map((row) => ({
          ...row,
          entries: row.entries.sort((a, b) => a.date.localeCompare(b.date)),
          totals: activityTotals(row.entries),
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return {
        leaderId: leader.leaderId,
        name: leader.name,
        personnel,
        totals: activityTotals(personnel.flatMap((row) => row.entries)),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type TimesheetDocument = {
  personnel: { name: string; position: string; level?: string | null };
  year: number;
  month: number;
  status: string;
  createdBy: { name: string };
  checkedBy: { name: string } | null;
  approvedBy: { name: string } | null;
  entries: {
    date: Date;
    customer: { name: string; company: string | null } | null;
    activities: string[];
    note: string | null;
  }[];
};

type Fonts = { regular: PDFFont; bold: PDFFont };

type PdfRow = {
  date: Date;
  customer: string | null;
  activities: string[];
  note: string | null;
};

function truncate(text: string, font: PDFFont, size: number, width: number) {
  if (!text) return "";
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let value = text;
  while (
    value.length > 1 &&
    font.widthOfTextAtSize(`${value}…`, size) > width
  ) {
    value = value.slice(0, -1);
  }
  return `${value}…`;
}

export function periodLabel(month: number, year: number) {
  return `${MONTHS[month - 1] ?? month} ${year}`;
}

async function createSheet() {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let logo: PDFImage | null = null;
  try {
    const bytes = await readFile(
      path.join(process.cwd(), "public", "luindo-logo.png"),
    );
    logo = await pdf.embedPng(bytes);
  } catch {
    // Logo opsional: dokumen tetap dicetak tanpa logo bila berkas hilang.
  }

  const page = pdf.addPage([PAGE.width, PAGE.height]);
  return {
    pdf,
    regular,
    bold,
    logo,
    page,
    newPage() {
      const next = pdf.addPage([PAGE.width, PAGE.height]);
      return next;
    },
  };
}

/**
 * Letterhead landscape: logo + nama perusahaan + garis brand. Mengikuti
 * createLetter() tetapi ukuran kertasnya landscape sesuai template kertas.
 */
function drawLetterhead(
  page: PDFPage,
  fonts: Fonts,
  logo: PDFImage | null,
) {
  const top = PAGE.height - MARGIN;
  if (logo) {
    page.drawImage(logo, {
      x: MARGIN,
      y: top - 46,
      width: 76,
      height: 46,
    });
  }
  const textX = MARGIN + (logo ? 88 : 0);
  page.drawText("PT. LUINDO PRIMA", {
    x: textX,
    y: top - 20,
    size: 14,
    font: fonts.bold,
    color: INK,
  });
  page.drawText("NDT & TECHNICAL INSPECTION SERVICES", {
    x: textX,
    y: top - 33,
    size: 8.5,
    font: fonts.regular,
    color: MUTED,
  });
  const ruleY = top - 54;
  page.drawRectangle({
    x: MARGIN,
    y: ruleY,
    width: CONTENT_WIDTH,
    height: 1.4,
    color: BRAND,
  });
  return ruleY;
}

function drawTitle(page: PDFPage, fonts: Fonts, startY: number) {
  const title = "Time Sheet Bulanan Personil";
  page.drawText(title, {
    x: (PAGE.width - fonts.bold.widthOfTextAtSize(title, 14)) / 2,
    y: startY - 20,
    size: 14,
    font: fonts.bold,
    color: INK,
  });
  return startY - 32;
}

function drawHeaderBlock(
  page: PDFPage,
  fonts: Fonts,
  fields: [string, string][],
  startY: number,
) {
  const height = 30;
  const widths = [250, 200, 160, CONTENT_WIDTH - 610];
  let x = MARGIN;
  fields.forEach(([label, value], index) => {
    const width = widths[index] ?? 0;
    page.drawRectangle({
      x,
      y: startY - height,
      width,
      height,
      borderColor: HAIRLINE,
      borderWidth: 0.6,
      color: PAPER,
    });
    page.drawText(label.toUpperCase(), {
      x: x + 5,
      y: startY - 10,
      size: 6.2,
      font: fonts.bold,
      color: MUTED,
    });
    page.drawText(
      truncate(value || "—", fonts.bold, 8.4, width - 10),
      {
        x: x + 5,
        y: startY - 22,
        size: 8.4,
        font: fonts.bold,
        color: INK,
      },
    );
    x += width;
  });
  return startY - height - 8;
}

function markValue(row: PdfRow, activities: string[]) {
  return activities.some((activity) => row.activities.includes(activity))
    ? "1"
    : "";
}

function columnCounts(rows: PdfRow[]) {
  const counts: Record<string, number> = {
    RT: 0,
    FIN: 0,
    MPT: 0,
    UT: 0,
    OTHER: 0,
  };
  for (const row of rows) {
    // Kolom RT mewakili grup RT + PT (PT int PT tidak dibuat kolom baru).
    if (row.activities.includes("RT") || row.activities.includes("PT")) {
      counts.RT += 1;
    }
    if (row.activities.includes("FIN")) counts.FIN += 1;
    if (row.activities.includes("MPT")) counts.MPT += 1;
    if (row.activities.includes("UT")) counts.UT += 1;
    if (row.activities.includes("OTHER")) counts.OTHER += 1;
  }
  return counts;
}

function drawTable(
  page: PDFPage,
  fonts: Fonts,
  rows: PdfRow[],
  entryCount: number,
  startY: number,
) {
  const tableTop = startY;
  const headerY = tableTop;
  page.drawRectangle({
    x: MARGIN,
    y: headerY - HEADER_HEIGHT,
    width: CONTENT_WIDTH,
    height: HEADER_HEIGHT,
    color: BRAND_TINT,
  });

  let x = MARGIN;
  for (const column of COLUMNS) {
    const label = column.label.toUpperCase();
    const width = fonts.bold.widthOfTextAtSize(label, 6.4);
    page.drawText(label, {
      x:
        column.align === "center"
          ? x + (column.width - width) / 2
          : x + 4,
      y: headerY - 10.5,
      size: 6.4,
      font: fonts.bold,
      color: MUTED,
    });
    x += column.width;
  }

  let y = headerY - HEADER_HEIGHT;

  rows.forEach((row, index) => {
    const values: Record<string, string> = {
      no: String(index + 1),
      date: pdfDate(row.date),
      customer: row.customer ?? "",
      RT: markValue(row, ["RT", "PT"]),
      FIN: markValue(row, ["FIN"]),
      MPT: markValue(row, ["MPT"]),
      UT: markValue(row, ["UT"]),
      OTHER: markValue(row, ["OTHER"]),
      note: row.note ?? "",
    };
    let cellX = MARGIN;
    for (const column of COLUMNS) {
      const value = values[column.key] ?? "";
      const text =
        column.key === "customer" || column.key === "note"
          ? truncate(value, fonts.regular, 7.2, column.width - 8)
          : value;
      const width = fonts.regular.widthOfTextAtSize(text, 7.2);
      page.drawText(text, {
        x:
          column.align === "center"
            ? cellX + (column.width - width) / 2
            : cellX + 4,
        y: y - 7.4,
        size: 7.2,
        font: fonts.regular,
        color: INK,
      });
      cellX += column.width;
    }
    y -= ROW_HEIGHT;
    page.drawRectangle({
      x: MARGIN,
      y,
      width: CONTENT_WIDTH,
      height: 0.4,
      color: HAIRLINE,
    });
  });

  const counts = columnCounts(rows);
  const footerTop = y;
  page.drawRectangle({
    x: MARGIN,
    y: footerTop - FOOTER_HEIGHT,
    width: CONTENT_WIDTH,
    height: FOOTER_HEIGHT,
    color: BRAND_TINT,
  });

  const totalLabelX =
    MARGIN + COLUMNS[0].width + COLUMNS[1].width + COLUMNS[2].width - 58;
  page.drawText("TOTAL =", {
    x: totalLabelX,
    y: footerTop - 10,
    size: 7.4,
    font: fonts.bold,
    color: INK,
  });
  let countX =
    MARGIN + COLUMNS[0].width + COLUMNS[1].width + COLUMNS[2].width;
  for (const column of COLUMNS.slice(3, 8)) {
    const value = String(counts[column.key] ?? 0);
    const width = fonts.bold.widthOfTextAtSize(value, 7.6);
    page.drawText(value, {
      x: countX + (column.width - width) / 2,
      y: footerTop - 10,
      size: 7.6,
      font: fonts.bold,
      color: INK,
    });
    countX += column.width;
  }
  y = footerTop - FOOTER_HEIGHT;

  const jumlah = `Jumlah Timesheet: ${entryCount}`;
  page.drawText(jumlah, {
    x: PAGE.width - MARGIN - fonts.bold.widthOfTextAtSize(jumlah, 8),
    y: y - 10,
    size: 8,
    font: fonts.bold,
    color: INK,
  });
  y -= 18;

  page.drawRectangle({
    x: MARGIN,
    y,
    width: CONTENT_WIDTH,
    height: headerY - y,
    borderColor: MUTED,
    borderWidth: 0.7,
  });
  let lineX = MARGIN;
  for (const column of COLUMNS.slice(0, -1)) {
    lineX += column.width;
    page.drawLine({
      start: { x: lineX, y },
      end: { x: lineX, y: headerY },
      thickness: 0.5,
      color: HAIRLINE,
    });
  }
  page.drawLine({
    start: { x: MARGIN, y: headerY - HEADER_HEIGHT },
    end: { x: PAGE.width - MARGIN, y: headerY - HEADER_HEIGHT },
    thickness: 0.5,
    color: HAIRLINE,
  });
  page.drawLine({
    start: { x: MARGIN, y: footerTop },
    end: { x: PAGE.width - MARGIN, y: footerTop },
    thickness: 0.5,
    color: HAIRLINE,
  });

  return y;
}

function drawSignatures(
  page: PDFPage,
  fonts: Fonts,
  blocks: { name: string; role: string }[],
) {
  const columnWidth = CONTENT_WIDTH / blocks.length;
  const lineY = MARGIN + 24;
  blocks.forEach((block, index) => {
    const center = MARGIN + index * columnWidth + columnWidth / 2;
    page.drawLine({
      start: { x: center - 75, y: lineY },
      end: { x: center + 75, y: lineY },
      thickness: 0.7,
      color: HAIRLINE,
    });
    const name = block.name || "—";
    page.drawText(name, {
      x: center - fonts.bold.widthOfTextAtSize(name, 8.5) / 2,
      y: MARGIN + 14,
      size: 8.5,
      font: fonts.bold,
      color: INK,
    });
    page.drawText(block.role, {
      x: center - fonts.regular.widthOfTextAtSize(block.role, 6.8) / 2,
      y: MARGIN + 3,
      size: 6.8,
      font: fonts.regular,
      color: MUTED,
    });
  });
}

function toPdfRow(entry: TimesheetDocument["entries"][number]): PdfRow {
  return {
    date: entry.date,
    customer: entry.customer
      ? entry.customer.company || entry.customer.name
      : null,
    activities: entry.activities,
    note: entry.note,
  };
}

function monthlyRows(
  year: number,
  month: number,
  entries: TimesheetDocument["entries"],
): PdfRow[] {
  const byDate = new Map(
    entries.map((entry) => [entry.date.toISOString().slice(0, 10), entry]),
  );
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Array.from({ length: days }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1, index + 1));
    const entry = byDate.get(date.toISOString().slice(0, 10));
    return entry
      ? toPdfRow(entry)
      : { date, customer: null, activities: [], note: null };
  });
}

export async function buildTimesheetPdf(data: TimesheetDocument) {
  const sheet = await createSheet();
  const fonts: Fonts = { regular: sheet.regular, bold: sheet.bold };
  const page = sheet.page;
  let y = drawLetterhead(page, fonts, sheet.logo);
  y = drawTitle(page, fonts, y);
  y = drawHeaderBlock(
    page,
    fonts,
    [
      ["Nama Personel", data.personnel.name],
      ["Uraian", data.personnel.position],
      ["Tahun / Bulan", periodLabel(data.month, data.year)],
      ["AS NT / Level", data.personnel.level ?? "—"],
    ],
    y,
  );
  drawTable(
    page,
    fonts,
    monthlyRows(data.year, data.month, data.entries),
    data.entries.filter((entry) => entry.activities.length > 0).length,
    y,
  );
  drawSignatures(page, fonts, [
    { name: data.personnel.name, role: "Prepared By" },
    { name: data.checkedBy?.name ?? "—", role: "Checked By (ADMIN)" },
    {
      name: data.approvedBy?.name ?? "—",
      role: "Checked & Approved By (DIREKTUR)",
    },
  ]);
  return sheet.pdf.save();
}

export async function buildTimesheetReportPdf(
  leaders: ReportLeader[],
  period: string,
) {
  const sheet = await createSheet();
  const fonts: Fonts = { regular: sheet.regular, bold: sheet.bold };
  const people = leaders.flatMap((leader) =>
    leader.personnel.map((personnel) => ({ leader, personnel })),
  );

  if (people.length === 0) {
    let y = drawLetterhead(sheet.page, fonts, sheet.logo);
    y = drawTitle(sheet.page, fonts, y);
    sheet.page.drawText("Tidak ada data timesheet pada periode ini.", {
      x: MARGIN,
      y: y - 8,
      size: 9,
      font: fonts.regular,
      color: MUTED,
    });
    return sheet.pdf.save();
  }

  people.forEach(({ personnel }, index) => {
    const page = index === 0 ? sheet.page : sheet.newPage();
    let y = drawLetterhead(page, fonts, sheet.logo);
    y = drawTitle(page, fonts, y);
    y = drawHeaderBlock(
      page,
      fonts,
      [
        ["Nama Personel", personnel.name],
        ["Uraian", personnel.position],
        ["Tahun / Bulan", period],
        ["AS NT / Level", personnel.level ?? "—"],
      ],
      y,
    );
    drawTable(
      page,
      fonts,
      personnel.entries
        .slice()
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((entry) => ({
          date: new Date(`${entry.date}T00:00:00.000Z`),
          customer: entry.customer,
          activities: entry.activities,
          note: entry.note,
        })),
      personnel.entries.filter((entry) => entry.activities.length > 0).length,
      y,
    );
    drawSignatures(page, fonts, [
      { name: personnel.name, role: "Prepared By" },
      {
        name: personnel.checkedByName ?? "—",
        role: "Checked By (ADMIN)",
      },
      {
        name: personnel.approvedByName ?? "—",
        role: "Checked & Approved By (DIREKTUR)",
      },
    ]);
  });

  return sheet.pdf.save();
}
