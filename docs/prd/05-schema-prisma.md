# PRD 05 — Delta Schema Prisma, Migrasi, Backfill

Model lengkap sudah ditambahkan ke `prisma/schema.prisma`. Dokumen ini
menjelaskan apa yang dieksekusi dan urutannya.

## 1. Ringkasan delta

| Model | Aksi |
| --- | --- |
| `User` | + relasi `personnel`, `stockLedger` (creator), `holdings` (holder), `createdTimesheets`, `checkedTimesheets`, `approvedTimesheets` |
| `Personnel` | + `userId?`, `level?`; relasi `requestCrew`, `timesheets` |
| `Customer` | + relasi `timesheetEntries`, `stockLedger` |
| `Item` | + `kind` (`CONSUMABLE|EQUIPMENT`), `method?`, `serialNo?` (unik), `expireAt?`; relasi `stockLedger` |
| `Request` | + `method` (default `RT`), `letterNo?` unik, `letterDate?`, `location?`, `project?`; relasi `crew`, `stockLedger` |
| `RequestItem` | + `serialNo?`, `checked` (default false), `note?` |
| `DeliveryNote` | + relasi `stockLedger` |
| `Turnover` | + relasi `stockLedger`, `timesheetEntries` |
| **baru** `RequestPersonnel` | daftar personel per ST, snapshot nama/jabatan |
| **baru** `Timesheet` | header bulanan per personel, status 4 tahap |
| **baru** `TimesheetEntry` | baris tanggal + client + `activities[]` + `turnoverId?` + `leaderId?` (grup report) |
| **baru** `StockLedger` | double-entry stok: qty bertanda per holder |

Tidak ada tabel saldo cache. Saldo dihitung `SUM(qty)` per
`(itemId, holderId)`; counter `Item.stockGudang/stockOperasional` tetap
menjadi ringkasan yang wajib konsisten.

## 2. Perintah eksekusi

```bash
# 1. validasi schema tanpa menyentuh DB
bunx prisma validate

# 2. buat migrasi (dev)
bunx prisma migrate dev --name timesheet_stock_ledger_task_letter

# 3. generate client
bunx prisma generate
```

Untuk server tanpa shadow DB: `bunx prisma migrate deploy` setelah migrasi
dibuat dan di-commit. Schema memakai `provider = "postgresql"` dan generator
existing (`prisma-client`, output `./generated`, runtime `bun`) — jangan
ubah blok generator.

Status enum sengaja tetap `String` mengikuti konvensi repo (tidak ada enum
Prisma di schema saat ini). Nilai sah:

- `Timesheet.status`: `DRAFT | SUBMITTED | CHECKED | APPROVED`
- `StockLedger.type`: `INCOMING | HANDOVER | USAGE | RETURN | DAMAGE | TRANSFER | ADJUSTMENT`
- `TimesheetEntry.activities[]`: `RT | PT | FIN | MPT | UT | OTHER`

## 3. Backfill ledger (wajib, sekali)

Script `prisma/backfill-stock-ledger.ts`, dijalankan setelah migrasi.
Idempoten: lewati item yang sudah punya baris ledger.

Urutan:

1. **Replay serah terima** — untuk setiap `DeliveryNote` berstatus
   `CONFIRMED`/`COMPLETED`, urut `confirmedAt`:
   untuk tiap item: tulis `HANDOVER` −qty gudang dan +qty pada
   `request.leaderId`; `customerId` dari request, `occurredAt = confirmedAt`,
   `idempotencyKey = HANDOVER:{noteId}:{itemId}:out|in`.
2. **Replay turnover** — untuk setiap `Turnover` `VERIFIED`, urut
   `verifiedAt`: `USAGE` −used, `DAMAGE` −damaged, `RETURN` −returned pada
   leader; `RETURN` +returned pada gudang (holderId null).
3. **Opening balance** — setelah replay, hitung saldo gudang ledger per item.
   Selisih `Item.stockGudang − saldoGudang` ditulis sebagai `ADJUSTMENT`
   `+selisih` di gudang, `occurredAt = epoch migrasi`, `note = "Opening
   balance"`. Saldo lapangan dibiarkan mengikuti replay; selisih
   `stockOperasional` dilaporkan (bukan dipaksa) di log.
4. **Item method & equipment** — set `method` dari nama kategori (kategori
   mengandung `UT`, `PT`, `MT`, `RT`) atau `OTHER` bila tidak yakin; `kind`
   diisi
   `CONSUMABLE` untuk kategori bahan (film, chemical, majun, report) dan
   `EQUIPMENT` selebihnya. Review manual admin disediakan di halaman item.

Jalankan di transaksi per batch 100 item. Log ringkas: jumlah baris per tipe,
item dengan selisih negatif, item tanpa kategori.

## 4. Invariant setelah backfill

```sql
SELECT i.id, i."stockGudang", i."stockOperasional",
       COALESCE(SUM(l.qty) FILTER (WHERE l."holderId" IS NULL), 0) AS ledger_gudang,
       COALESCE(SUM(l.qty) FILTER (WHERE l."holderId" IS NOT NULL), 0) AS ledger_lapangan
FROM item i LEFT JOIN stock_ledger l ON l."itemId" = i.id
GROUP BY i.id
HAVING i."stockGudang" <> COALESCE(SUM(l.qty) FILTER (WHERE l."holderId" IS NULL), 0)
    OR i."stockOperasional" <> COALESCE(SUM(l.qty) FILTER (WHERE l."holderId" IS NOT NULL), 0);
```

Harus 0 baris. Jalankan juga di job harian; selisih = bug penulisan ledger.

## 5. Titik tulis yang wajib diubah bersamaan dengan migrasi

| File | Perubahan |
| --- | --- |
| `app/api/incoming/route.ts` | tulis `INCOMING` setelah increment `stockGudang` |
| `app/api/delivery-notes/route.ts` (confirm) | tulis 2 baris `HANDOVER` + `idempotencyKey` |
| `app/api/turnovers/route.ts` (submit) | terima `activities[]`, upsert `Timesheet`/`TimesheetEntry` dalam transaksi yang sama |
| `app/api/turnovers/route.ts` (verify) | ganti update counter dengan `stockLedger.post` (USAGE/DAMAGE/RETURN) |
| `app/api/transfers/route.ts` (baru) | `TRANSFER` antar leader |
| `app/api/trace/route.ts` (baru) | baca ledger |
| `app/api/timesheets/**` (baru) | CRUD + PDF |
| `app/api/requests/route.ts` | simpan `crew[]` ke `RequestPersonnel`, `method`, `letterNo` saat approve |

Rule: tidak ada satu pun endpoint yang boleh menulis
`Item.stockGudang/stockOperasional` tanpa menulis ledger di transaksi yang
sama. `stockReservation` tidak berubah (reservasi bukan mutasi stok).

## 6. Kompatibilitas

- `Request.personnel` (JSON) dipertahankan sampai PDF & UI personel pindah
  penuh ke `RequestPersonnel`; setelah itu kolom di-drop di migrasi terpisah.
- `Request.status` existing tidak berubah.
- `Turnover` tetap satu per `DeliveryNote` (unique existing). Bila nanti
  butuh turnover parsial per lokasi, unique dilepas di migrasi lanjutan —
  bukan bagian PRD ini.
- Data lama tanpa `letterNo`: PDF tetap memakai turunan nomor request
  (`taskLetterNumber` existing). Kolom diisi saat request disetujui berikutnya.
