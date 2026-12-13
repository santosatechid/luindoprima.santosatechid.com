# PRD 02 — Surat Tugas Radiography Test (sheet RT)

Menggantikan sheet 2 `OPT. LUNDO PREMAS.pdf`.

## 1. Tujuan

Leader mengajukan kebutuhan pekerjaan (request): personel yang dibawa +
alat/bahan RT yang dibutuhkan. Admin memenuhinya, menerbitkan surat tugas,
dan menyerahkan alat. Surat tugas adalah dokumen legal kerja di lokasi PT.

## 2. Aktor

| Role | Hak |
| --- | --- |
| LEADER | Buat request + personel + alat; lihat & cetak ST miliknya |
| ADMIN | Review, setujui/tolak, isi serial & checklist, serah terima alat |
| DIREKTUR | Approval akhir (opsional, mengikuti status existing) |

## 3. Bentuk dokumen (acuan kertas)

Header: `Nomor` (format `NNN/ST-LP/RT/YYYY`), `Tanggal`, `Lokasi Tujuan`,
`Project`, `Jumlah Personnel`.
Tabel 1 — Personel: `No`, `Nama`, `Jabatan`.
Tabel 2 — Equipment RT: `No`, `Nama Alat`, `Qty`, `Serial Number`,
`Expire Date`, `Checklist` (± 25 baris; daftar baku di kertas: Camera
Ir-192, Crank Cable & Guide Tube Set, Survey Meter Ir-192, Personal
Dosimeter, TLD Badge, Lampu Rotari, Film Marker, dll).

Serial number dan expire date berasal dari master equipment yang diinput
Admin (lihat §5), bukan diketik bebas per surat tugas.

Tanda tangan: `Penerima Tugas` (Leader), `Pemberi Tugas` (Admin).

## 4. Alur

```mermaid
flowchart LR
  A[Leader buat Request RT] --> B[Pilih personel + alat qty]
  B --> C[Reservasi stok onRequest]
  C --> D[Admin review]
  D -->|tolak| A
  D -->|setuju| E[DeliveryNote: isi serial + checklist]
  E --> F[Serah terima: ledger HANDOVER gudang→leader]
  F --> G[ST PDF final + kerja di PT]
  G --> H[Turnover: pemakaian alat + aktivitas kerja/timesheet]
```

Memakai alur `Request` existing (`PENDING_ADMIN` → `APPROVED`/`REJECTED` →
`DeliveryNote` → `Turnover`). Yang ditambah: personel relasional, kolom
serial/checklist, dan pencatatan ledger saat serah terima.

## 5. Data & validasi

`Request` (tambahan): `method = "RT"`, `letterNo?`, `letterDate?`,
`location?`, `project?`.

`RequestPersonnel`: `requestId`, `personnelId?`, `name`, `position`, `note?`.
Snapshot `name`/`position` disimpan agar perubahan roster tidak mengubah ST
yang sudah terbit.

`RequestItem` (tambahan): `serialNo?` (Model/Merk/No Serial), `checked`
(checklist serah terima), `note?`.

Validasi:
- Personel minimal 1, maksimal 25; nama & jabatan wajib.
- Item minimal 1; qty > 0; item harus `kind = EQUIPMENT` atau
  `CONSUMABLE` dengan `method = RT`/`OTHER` (daftar filter di UI).
- Reservasi stok mengikuti `adjustReservation` existing (tidak boleh melebihi
  `stockGudang - onRequest`).
- `letterNo` digenerate server saat request disetujui: `{seq3}/ST-LP/RT/{year}`,
  seq dari nomor request (`REQ-2026-0007` → `007`). Unik.
- `serialNo` wajib per baris alat saat Admin mengonfirmasi DeliveryNote
  (checklist `checked` boleh menyusul saat serah terima fisik).
- Serah terima tidak boleh melebihi qty ST.

Master equipment (diisi Admin di `/items`):

- `Item.kind = EQUIPMENT` wajib punya `serialNo` (unik) dan `expireAt`
  (tanggal kalibrasi/kedaluwarsa). Item consumable boleh punya `expireAt`
  (contoh chemical/film) dan `serialNo` kosong.
- `Item.expireAt` < tanggal surat tugas/serah terima → alat **tidak bisa
  dipilih** dan baris existing ditolak 400 saat submit; badge `Expired` di
  master & form.
- `Expire ≤ 30 hari` → badge `Akan expired`, tetap boleh dipakai.
- `RequestItem.serialNo` adalah snapshot unit yang benar-benar diserahkan
  (default dari `Item.serialNo`, boleh diubah Admin bila satu jenis punya
  beberapa unit). Duplikat serial dalam satu ST ditolak.
- `Item.serialNo` unik global; dua unit fisik harus dua baris item (atau
  kode item berbeda).

## 6. UI

- `/requests/new` (existing): stepper 3 langkah. Langkah 1 tambah **Daftar
  Personel** (pilih dari roster atau ketik manual; jabatan prefill, bisa
  diubah). Langkah 2 pilih alat difilter `method RT`. Langkah 3 review.
- Detail request: dua tab — Personel, Alat & Checklist. Admin mengisi serial
  per baris dan mencentang checklist sebelum tombol Serah Terima aktif.
- Form master item `/items`: field `Serial Number` + `Expire Date`, wajib
  untuk `kind = EQUIPMENT`; list menampilkan kolom expire + badge status.
- PDF: `lib/pdf/task-letter.ts` dikembangkan dengan `method` → judul
  `Pekerjaan Radiography Test`, section alat datar (tanpa grup), kolom
  `Serial Number` dan `Expire Date` dari snapshot `RequestItem`, lalu
  Checklist. Nomor diambil dari `letterNo` bila ada.

## 7. API

| Method | Path | Role | Isi |
| --- | --- | --- | --- |
| GET | `/api/requests?method=RT` | semua | list + filter |
| POST | `/api/requests` | LEADER | request + `personnel[]` + `items[]` |
| PATCH | `/api/requests/[id]` | ADMIN, DIREKTUR | approve/reject, `items[].serialNo/checked` |
| PATCH | `/api/requests/[id]/personnel` | LEADER (PENDING), ADMIN | ganti daftar personel |
| GET | `/api/requests/[id]/task-letter` | semua (scope leader) | PDF RT |

POST menerima `personnel: [{ personnelId?, name, position, note? }]`;
disimpan ke `RequestPersonnel` (bukan lagi JSON saja). JSON `personnel`
existing tetap ditulis untuk kompatibilitas PDF lama, lalu dihapus setelah
migrasi.

## 8. Acceptance criteria

1. Leader membuat request RT dengan 5 personel + 20 alat; stok tereservasi
   dan tidak bisa dipesan leader lain melebihi sisa.
2. Admin setuju → `letterNo` terbit format `001/ST-LP/RT/2026`, unik.
3. Admin mengisi serial per alat dan mencentang checklist; serah terima
   membuat `StockLedger` tipe `HANDOVER` (−gudang, +leader) untuk setiap item.
4. ST PDF menampilkan nomor, tanggal, lokasi, project, jumlah personel,
   tabel personel, tabel alat + qty + serial number + expire date +
   checklist.
5. Admin tidak bisa menyimpan equipment tanpa serial/expire; alat expired
   ditolak saat request dan serah terima.
6. Serial number per baris ST bisa berbeda dari master hanya lewat edit
   Admin saat serah terima; nilai tersimpan sebagai snapshot.
7. Leader tidak bisa mencetak ST leader lain; Admin/Direktur bisa semua.

## 9. Edge case

- Leader menambah alat setelah approval → request kembali `PENDING_ADMIN`,
  reservasi dihitung ulang (release + reserve dalam satu transaksi).
- Personel dihapus dari roster → ST tetap menampilkan snapshot.
- Alat rusak saat serah terima → tandai `note`, tidak masuk ledger; ledger
  baru dibuat saat barang benar-benar keluar.
- Request tanpa DeliveryNote tidak boleh menyentuh stok operasional.

## 10. Model Prisma

`Request` (field baru), `RequestPersonnel`, `RequestItem` (field baru),
`StockLedger`. Lihat [05-schema-prisma.md](05-schema-prisma.md).

## 11. Di luar lingkup

TTD digital/sertifikat, foto alat, kalibrasi, sertifikat personel.
