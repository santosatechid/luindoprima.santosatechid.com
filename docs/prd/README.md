# PRD ERP PT. Luindo Prima — Modul Operasional Lapangan

Sumber kebenaran: tiga formulir kertas di `~/Downloads/OPT. LUNDO PREMAS.pdf`
(sheet 1 Timesheet Bulanan Personil, sheet 2 Surat Tugas RT, sheet 3 Surat
Tugas NDT) + satu kebutuhan baru: halaman trace/compare consumable.

## Daftar PRD

| File | Isi | Model Prisma utama |
| --- | --- | --- |
| [01-timesheet-personel.md](01-timesheet-personel.md) | Input timesheet bulanan per personel, alur verifikasi 4 tanda tangan | `Timesheet`, `TimesheetEntry` |
| [02-surat-tugas-radiography.md](02-surat-tugas-radiography.md) | Surat tugas RT: personel + daftar alat RT, checklist serah terima | `Request`, `RequestPersonnel`, `RequestItem` |
| [03-surat-tugas-ndt.md](03-surat-tugas-ndt.md) | Surat tugas NDT: alat dikelompokkan per metode (UT/PT/MT/Lain) | `Request`, `RequestItem`, `Item.method` |
| [04-trace-compare-consumable.md](04-trace-compare-consumable.md) | Ledger stok: + masuk, − pakai, + turnover; compare per PT & Leader | `StockLedger` |
| [05-schema-prisma.md](05-schema-prisma.md) | Delta schema, urutan migrasi, backfill, query invariant | semua di atas |
| [06-leader-dashboard-tasks.md](06-leader-dashboard-tasks.md) | Turnover, timesheet, pengembalian alat tampil sebagai task di beranda Leader | turunan `DeliveryNote`, `Timesheet`, `StockLedger` |

## Terminologi (dipakai konsisten di semua PRD)

- **PT / Client** — `Customer`. Tujuan pemakaian barang/alat.
- **Leader** — `User.role = LEADER`. Pemegang alat di lapangan, penanggung
  jawab surat tugas.
- **Personel** — `Personnel` (roster). Mungkin punya akun (`Personnel.userId`)
  atau tidak (pekerja harian).
- **Gudang** — pemegang stok default, direpresentasikan `StockLedger.holderId = null`.
- **Turnover** — serah terima balik dari Leader ke Admin setelah inspeksi
  (`Turnover` yang sudah ada). Di ledger menjadi baris `RETURN` gudang (+) dan
  `RETURN` leader (−).
- **ST** — Surat Tugas. Satu `Request` = satu ST.
- **Metode** — RT, UT, PT, MT, OTHER. Menentukan sheet PDF dan pengelompokan
  alat.

## Aturan lintas modul

1. Semua uang/angka qty integer, satuan ikut `Item.unit`. Tidak ada konversi
   otomatis (film "sheet" vs "box" adalah item berbeda).
2. Nomor dokumen tidak pernah diinput manual: diturunkan dari nomor `Request`
   atau counter per tabel (pola yang sudah dipakai `REQ-`, `SJ-`, `BM-`).
3. Penulisan stok selalu lewat satu helper transaksi (`stockLedger.post`) +
   update counter `Item.stockGudang`/`stockOperasional` dalam transaksi yang
   sama. Tidak ada endpoint yang menyentuh counter langsung.
4. Role: `ADMIN`, `DIREKTUR`, `LEADER`. Leader hanya melihat data miliknya.
5. Semua aksi tulis mencatat `AuditLog` (pola existing).
