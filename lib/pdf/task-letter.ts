import { type Column, createLetter, pdfDate } from "@/lib/pdf/letter";
import type { RequestPersonnel } from "@/types/inventory";

type TaskItem = {
  qty: number;
  serialNo?: string | null;
  item: {
    code: string;
    name: string;
    brand?: string | null;
    size: string | null;
    unit: string;
    kind?: string;
    method?: string | null;
    serialNo?: string | null;
    expireAt?: Date | string | null;
  };
};

type TaskLetterDocument = {
  number: string;
  poNo: string;
  site: string;
  location?: string | null;
  project?: string | null;
  method?: string | null;
  letterNo?: string | null;
  createdAt: Date;
  note: string | null;
  personnel: RequestPersonnel[] | null;
  crew?: RequestPersonnel[] | null;
  customer: { name: string; company: string | null } | null;
  leader: { name: string };
  admin: { name: string } | null;
  items: TaskItem[];
};

const CONTENT_WIDTH = 511.28;

const NDT_GROUPS = [
  { key: "UT", label: "ULTRASONIC TEST" },
  { key: "PT", label: "DYE PENETRANT TEST" },
  { key: "MT", label: "MAGNETIC PARTICLE TEST" },
  { key: "OTHER", label: "METODE UJI LAIN" },
] as const;

/**
 * Nomor surat diturunkan dari nomor request supaya tidak ada urutan terpisah
 * yang bisa bentrok: REQ-2026-0007 → 007/ST-LP/RT/2026.
 */
export function taskLetterNumber(
  number: string,
  createdAt: Date,
  method = "RT",
) {
  const sequence = number.match(/(\d+)$/)?.[1] ?? "001";
  return `${sequence.padStart(3, "0")}/ST-LP/${method}/${new Date(createdAt).getFullYear()}`;
}

function itemMethod(row: TaskItem) {
  const value = row.item.method;
  return value === "UT" || value === "PT" || value === "MT" ? value : "OTHER";
}

function padRows(rows: string[][], minimum: number, columns: number) {
  const padded = [...rows];
  while (padded.length < minimum) {
    padded.push(Array.from({ length: columns }, () => ""));
  }
  return padded;
}

function rtEquipmentTable(items: TaskItem[]) {
  const hasSerial = items.some((row) => row.serialNo || row.item.serialNo);
  const hasExpire = items.some((row) => row.item.expireAt);
  const fixed =
    30 + 52 + 42 + (hasSerial ? 92 : 0) + (hasExpire ? 62 : 0);
  const columns: Column[] = [
    { label: "No", width: 30, align: "center" },
    { label: "Nama Alat", width: CONTENT_WIDTH - fixed },
  ];
  if (hasSerial) columns.push({ label: "Serial", width: 92 });
  if (hasExpire) columns.push({ label: "Expire", width: 62, align: "center" });
  columns.push(
    { label: "Qty", width: 52, align: "right" },
    { label: "Checklist", width: 42, align: "center", check: true },
  );

  const rows = items.map((row, index) => {
    const cells = [String(index + 1), row.item.name];
    if (hasSerial) {
      cells.push(row.serialNo || row.item.serialNo || "");
    }
    if (hasExpire) cells.push(pdfDate(row.item.expireAt as Date | null));
    cells.push(`${row.qty} ${row.item.unit}`, "1");
    return cells;
  });

  return { columns, rows: padRows(rows, 20, columns.length) };
}

const NDT_COLUMNS: Column[] = [
  { label: "No", width: 30, align: "center" },
  { label: "Nama Alat", width: CONTENT_WIDTH - 30 - 45 - 140 - 45 },
  { label: "Qty", width: 45, align: "right" },
  { label: "Model/Merk/No Serial", width: 140 },
  { label: "Checklist", width: 45, align: "center", check: true },
];

function ndtRows(items: TaskItem[]) {
  return padRows(
    items.map((row, index) => [
      String(index + 1),
      row.item.name,
      `${row.qty} ${row.item.unit}`,
      [row.item.brand, row.serialNo || row.item.serialNo]
        .filter(Boolean)
        .join(" / "),
      "1",
    ]),
    5,
    NDT_COLUMNS.length,
  );
}

export async function buildTaskLetterPdf(request: TaskLetterDocument) {
  const doc = await createLetter();
  const crew =
    request.crew && request.crew.length > 0
      ? request.crew
      : (request.personnel ?? []);
  const customer = request.customer;
  const method = request.method === "NDT" ? "NDT" : "RT";
  const letterNumber =
    request.letterNo ??
    taskLetterNumber(request.number, request.createdAt, method);

  doc.title(
    method === "NDT"
      ? "SURAT TUGAS PEKERJAAN NDT"
      : "SURAT TUGAS PEKERJAAN RADIOGRAPHY TEST",
  );

  doc.meta([
    ["Nomor", letterNumber],
    ["Tanggal", pdfDate(request.createdAt)],
    [
      "Lokasi Tujuan",
      request.location || request.site,
    ],
    [
      "Project",
      request.project || (customer ? customer.company || customer.name : "—"),
    ],
    ["Jumlah Personnel", `${crew.length} Orang`],
  ]);

  doc.table(
    [
      { label: "No", width: 34, align: "center" },
      { label: "Nama", width: 287 },
      { label: "Jabatan", width: 190.28 },
    ],
    padRows(
      crew.map((row, index) => [String(index + 1), row.name, row.position]),
      method === "NDT" ? 2 : 5,
      3,
    ),
    { rowHeight: 15, fontSize: 7.8, lineHeight: 9, padding: 2 },
  );

  if (method === "RT") {
    doc.sectionLabel("Equipments");
    const { columns, rows } = rtEquipmentTable(request.items);
    doc.table(columns, rows, {
      rowHeight: 13,
      fontSize: 7.4,
      lineHeight: 8.6,
      padding: 2,
    });
  } else {
    doc.sectionLabel("Peralatan :");
    for (const group of NDT_GROUPS) {
      const items = request.items.filter((row) => itemMethod(row) === group.key);
      if (items.length === 0) continue;
      doc.sectionLabel(group.label);
      doc.table(NDT_COLUMNS, ndtRows(items), {
        rowHeight: 11,
        fontSize: 7.2,
        lineHeight: 8,
        padding: 1.5,
      });
    }
  }

  doc.signatures([
    { role: "Penerima Tugas,", name: request.leader.name },
    { role: "Pemberi Tugas,", name: request.admin?.name ?? "" },
  ]);

  return doc.finish(request.createdAt);
}
