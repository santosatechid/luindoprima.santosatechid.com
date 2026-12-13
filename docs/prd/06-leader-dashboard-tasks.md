# PRD 06 — Tugas di Beranda Leader

Turnover, timesheet, dan pengembalian equipment tampil sebagai **task** di
beranda Leader, bukan menu yang harus dicari sendiri.

## 1. Tujuan

Leader login → langsung lihat apa yang harus dikerjakan, dengan tombol menuju
form yang tepat. Task hilang otomatis saat pekerjaan selesai; tidak ada
tombol "done" manual dan tidak ada tabel task baru.

## 2. Jenis task

| Kode | Muncul saat | CTA |
| --- | --- | --- |
| `TURNOVER_PENDING` | `DeliveryNote.status = CONFIRMED` dan `turnover` belum ada, untuk `Request.leaderId = saya` | `Isi Turnover` → `/turnover?note={id}` |
| `TIMESHEET_DRAFT` | `Timesheet.status = DRAFT` milik saya (via `createdById` / `leaderId` pada entry), ada minimal 1 entri | `Lanjutkan Timesheet` → `/timesheets/{id}` |
| `TIMESHEET_SUBMIT` | Timesheet `DRAFT` sudah lengkap bulan lalu (bulan < bulan berjalan) dan belum submit | `Submit` → `/timesheets/{id}` |
| `EQUIPMENT_RETURN` | Saldo `StockLedger` untuk `Item.kind = EQUIPMENT`, `holderId = saya`, `SUM(qty) > 0`, **dan** tidak ada `DeliveryNote CONFIRMED` tanpa turnover (pekerjaan sudah selesai) | `Kembalikan Alat` → `/returns` |
| `EQUIPMENT_OVERDUE` | Sama seperti di atas, tetapi saldo > 0 lebih dari 3 hari sejak baris ledger terakhir | Badge merah, CTA sama |

`TURNOVER_PENDING` dan `EQUIPMENT_RETURN` bisa muncul bersamaan: turnover
menutup pemakaian bahan, pengembalian menutup alat yang masih dipegang.

Task `TIMESHEET_SUBMIT` hanya untuk bulan lampau; bulan berjalan tetap
`TIMESHEET_DRAFT` tanpa warna peringatan.

## 3. Aturan tampilan

- Section `TUGAS SAYA` paling atas dashboard, di atas statistik.
- Urut: overdue dulu, lalu `needsAt`/tanggal jatuh tempo, lalu terbaru.
- Tiap kartu: judul, nomor dokumen (SJ/ST/TS), PT + project, tanggal, badge
  umur (`2 hari`, `terlambat 1 hari`), CTA.
- Maksimal 5 kartu per jenis; `Lihat semua` membuka list terfilter.
- Badge angka total di sidebar menu `Dashboard`/`Tugas`.
- Empty state: "Tidak ada tugas. Semua beres." + ilustrasi ringan.
- Task dihitung on-request (server) setiap dashboard dibuka; tidak ada
  polling berat. React Query `staleTime` 60 detik.

## 4. Sumber data (tanpa tabel baru)

Semua diturunkan dari model existing + ledger:

```mermaid
flowchart LR
  DN[DeliveryNote CONFIRMED] --> TP[Turnover Pending]
  TS[Timesheet DRAFT] --> TD[Timesheet Draft/Submit]
  SL[StockLedger holder=leader] --> ER[Equipment Return]
  RQ[Request / project] --> TP
```

Query per jenis memakai index yang sudah ada (`delivery_note.status`,
`turnover.status`, `timesheet.status`, `stock_ledger.holderId`). Bila jumlah
leader besar (>50) dan dashboard melambat, baru tambahkan materialized view —
bukan sekarang.

## 5. Pengembalian equipment

- Halaman `/returns` menampilkan alat yang masih dipegang leader (dari
  ledger, `kind = EQUIPMENT`, saldo > 0) beserta qty dan PT terakhir.
- Leader isi qty kembali + kondisi (`baik`/`rusak`) + catatan, lalu submit.
- Satu submit menulis kedua kaki: `RETURN` −qty leader dan `RETURN` +qty
  gudang (atau `DAMAGE` −qty bila rusak). Admin menerima notifikasi;
  verifikasi fisik terjadi saat serah terima di gudang, bukan tombol UI.
- Task `EQUIPMENT_RETURN` hilang saat saldo equipment leader = 0.
- Tidak boleh mengembalikan melebihi saldo holder (409).

## 6. API

| Method | Path | Role | Isi |
| --- | --- | --- | --- |
| GET | `/api/dashboard/tasks` | LEADER | `[{ type, count, items[] }]` |
| POST | `/api/returns` | LEADER | `{ items: [{ itemId, qty, damaged, note? }], note }` → kedua kaki ledger |

`GET /api/dashboard/tasks` tidak mengembalikan task leader lain; Admin/
Direktur memakai halaman existing (tidak butuh section ini).

## 7. Acceptance criteria

1. Admin konfirmasi surat jalan → Leader login, `TURNOVER_PENDING` muncul
   dengan nomor SJ dan tombol membuka turnover yang tepat.
2. Turnover disubmit → task turnover hilang pada refresh berikutnya.
3. Setelah turnover, bahan habis tetapi Camera Ir-192 masih dipegang →
   `EQUIPMENT_RETURN` muncul; setelah leader submit pengembalian, task
   hilang.
4. Timesheet November `DRAFT` → task `TIMESHEET_SUBMIT` muncul Desember;
   setelah submit, hilang.
5. Urutan task: overdue di atas, lalu tanggal; maksimal 5 per jenis.
6. Leader B tidak melihat task Leader A.
7. Tidak ada tombol dismiss manual; task hanya hilang karena data berubah.

## 8. Edge case

- Turnover diverifikasi Admin tetapi ada alat belum kembali → task
  equipment tetap; tidak terpengaruh status turnover.
- Timesheet `DRAFT` tanpa entri (dibuat manual lalu kosong) tidak muncul.
- Item equipment dengan saldo 0 di semua holder → tidak ada task.
- Lebih dari 3 hari dihitung dari `occurredAt` baris ledger terakhir untuk
  item tersebut, bukan dari tanggal ST.
- Dashboard diakses Leader tanpa crew/ST → empty state, bukan error.

## 9. Di luar lingkup

Notifikasi push/WA untuk task (tetap memakai `notifications` existing),
assignment task ke orang lain, deadline manual, tabel todo pribadi.
