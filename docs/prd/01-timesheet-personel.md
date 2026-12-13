# PRD 01 — Timesheet Bulanan Personil

Menggantikan sheet 1 `OPT. LUNDO PREMAS.pdf`.

## Identitas personel Leader

- Setiap akun Leader wajib punya satu `Personnel` dengan `userId` terisi; dipakai untuk mengisi timesheet dirinya sendiri.
- `ensureLeaderPersonnel` me-link record yang sudah ada (cocok nama), atau membuat `Personnel` baru dengan posisi `Leader` bila belum ada.
- Picker timesheet dan turnover menampilkan Leader itu sendiri + crew pada surat tugas terkait.

## 1. Tujuan

Satu personel = satu timesheet per bulan. Mencatat setiap hari kerja: tanggal,
PT/client, metode kerja yang dikerjakan, dan keterangan. Menjadi dasar
perhitungan hari kerja/kehadiran dan rekap per client.

**Titik input utama: turnover.** Saat Leader menutup pekerjaan (turnover
setelah inspeksi), ia sekaligus mencatat apa saja yang dikerjakan di PT
tersebut beserta personel yang terlibat. Sistem membuat/menambah baris
timesheet bulanan otomatis. Halaman `/timesheets` hanya untuk review,
koreksi, dan submit.

## 2. Aktor

| Role | Hak |
| --- | --- |
| LEADER | **Satu-satunya pengisi.** Mengisi aktivitas kerja di form turnover (tanggal, PT, metode, personel); submit timesheet bulanan |
| ADMIN | Tidak mengisi konten. **Checked By**: periksa, setujui, atau kembalikan |
| DIREKTUR | **Checked & Approved By** |
| Personel non-user | Tidak login; timesheet-nya diisi oleh Leader yang membawanya |

Cakupan personel yang boleh diisi Leader — **hanya dua sumber, tidak ada
daftar global**:

1. **Dirinya sendiri**: `Personnel.userId` = user leader.
2. **Personel yang dia bawa**: tercatat di `RequestPersonnel` pada `Request`
   dengan `leaderId` = leader tersebut.

Di luar dua sumber itu → 403, dan namanya tidak muncul di dropdown/pilihan
personel. Leader tidak bisa membuat timesheet untuk personel leader lain
walaupun satu divisi.

## 3. Bentuk formulir (acuan kertas)

Header: `Nama Personel`, `Uraian` (jabatan), `Tahun/Bulan`, `AS NT / Level`.
Tabel hari: `No`, `Tanggal`, `Client/PT`, lalu 6 kolom aktivitas:
`RT`, `PT (int PT)`, `FIN (DPI)`, `MPT (DPT)`, `UT`, `Lain-lain`, dan
`Keterangan`. Sel aktivitas bernilai 1 bila hari itu mengerjakan metode
tersebut; satu hari boleh punya lebih dari satu tanda (contoh kertas: 25 Nov
punya RT dan PT). Footer: total per kolom, `Prepared By`, `Checked By`,
`Checked & Approved By`.

## 4. Alur

```mermaid
flowchart TD
  A[Inspeksi selesai di PT A] --> B[Leader buka Turnover]
  B --> C[Isi pemakaian alat: used/returned/damaged]
  C --> D[Isi aktivitas kerja: tanggal, PT, metode, personel]
  D --> E[Submit turnover]
  E --> F[Sistem upsert Timesheet bulanan per personel - DRAFT]
  F --> G[Leader review /timesheets]
  G --> H[Submit timesheet]
  H --> I[Admin Check]
  I --> J[Direktur Approve]
```

Status timesheet:

```mermaid
stateDiagram-v2
  [*] --> DRAFT: dibuat otomatis dari turnover / manual
  DRAFT --> SUBMITTED: Leader submit, minimal 1 hari
  SUBMITTED --> CHECKED: Admin setuju
  SUBMITTED --> DRAFT: Admin kembalikan + alasan
  CHECKED --> APPROVED: Direktur setuju
  CHECKED --> SUBMITTED: Direktur kembalikan
  APPROVED --> [*]
```

- Unik `(personnelId, year, month)` — satu orang satu bulan satu dokumen.
- Satu turnover boleh menambah baris ke beberapa timesheet sekaligus (satu
  per personel yang dicentang), karena crew berbeda-beda per ST.
- Submit turnover **tidak** otomatis submit timesheet; timesheet tetap DRAFT
  agar Leader bisa melengkapi hari lain dalam bulan itu.
- Setelah `SUBMITTED`, leader tidak bisa edit. Admin bisa mengembalikan
  (status → `DRAFT`, `note` wajib) tetapi **tidak mengubah isi**.
- Edit setelah `CHECKED` hanya Direktur (kembalikan ke `SUBMITTED`).
- Bila personel dibawa dua leader di bulan yang sama, leader pertama yang
  membuat header menjadi pemilik; leader kedua mendapat 409 + tautan.
- Saat turnover submit, untuk tiap baris aktivitas × tiap `personnelId`:
  cari/buat `Timesheet(personnelId, year, month dari date)`, lalu upsert
  `TimesheetEntry(timesheetId, date)`: union `activities`, `customerId` &
  `turnoverId` diisi, `note` digabung. Semua dalam transaksi turnover yang
  sama.
- Timesheet existing berstatus `DRAFT` → baris ditambahkan, `createdById`
  tetap pemilik pertama. Status `SUBMITTED`/`CHECKED`/`APPROVED` → turnover
  ditolak 409 (`Timesheet bulan ini sudah dikunci; minta Admin membuka
  kembali`), agar tanda tangan tidak berubah diam-diam.
- `personnelIds` wajib subset **{leader itu sendiri} ∪ RequestPersonnel**
  dari request tersebut. Personel yang tidak terlibat tidak dicentang;
  personel di luar daftar ditolak 400.

## 5. Data & validasi

`Timesheet`: `personnelId`, `year`, `month`, `status`, `note`,
`submittedAt`, `checkedById`, `checkedAt`, `approvedById`, `approvedAt`,
`createdById`.

`TimesheetEntry`: `timesheetId`, `date` (unik per timesheet), `customerId?`,
`activities String[]` (subset `RT|PT|FIN|MPT|UT|OTHER`), `note?`,
`turnoverId?` (asal entri).

Payload aktivitas di turnover (bukan model baru, langsung dipetakan):
`activities: [{ date, customerId, activities: string[], personnelIds: string[],
note? }]`.

`createdById` selalu leader pengisi; Admin/Direktur hanya mengisi
`checkedBy*` / `approvedBy*`.

`TimesheetEntry.leaderId` = leader pemilik ST saat entri dibuat (snapshot;
dari `Turnover → Request.leaderId`, atau `createdById` untuk entri manual).
Dipakai untuk grouping dan pembatasan akses report. Bila personel yang sama
dibawa dua leader pada tanggal berbeda, barisnya terpisah per leader.

Validasi:
- Request pembuat harus `LEADER` dan lolos aturan kepemilikan di atas.
- Tanggal aktivitas turnover tidak boleh di luar rentang kerja ST
  (`request.createdAt` s/d tanggal submit) dan tidak boleh masa depan.
- `date` yang sudah punya entri dengan **client berbeda** pada timesheet yang
  sama → 400 (satu baris kertas = satu PT). Leader koreksi lewat timesheet
  bulanan, bukan menimpa dari turnover kedua.
- `month` 1–12, `year` 2000–2100.
- `date` harus di bulan/tahun timesheet; tidak boleh tanggal masa depan.
- `activities` = daftar checkbox tercentang; minimal 1 saat submit; nilai di
  luar enum ditolak. Checkbox terlepas = aktivitas dihapus dari array.
- `customerId` wajib bila `activities` berisi `RT|PT|FIN|MPT|UT` (kolom
  Client/PT di kertas selalu terisi untuk baris aktivitas).
- Baris tanpa aktivitas tidak disimpan.
- Total per kolom dihitung saat render (`count(entries where activity in X)`),
  bukan disimpan.

## 6. UI

Route `/timesheets` (list + filter bulan/tahun/personel/status) dan
`/timesheets/[id]` (form). Leader melihat tombol `Buat Timesheet` berisi
pilihan personel miliknya (diri sendiri + crew ST-nya). Admin/Direktur tidak
punya tombol buat; hanya aksi Check/Approve/Return.

**Entry point: `/turnover`** (form existing). Setelah tabel pemakaian alat,
tambah section `AKTIVITAS KERJA`:

- Baris per tanggal kerja; field: `Tanggal`, `Client/PT`, **6 checkbox**
  (`RT`, `PT`, `FIN`, `MPT`, `UT`, `Lain-lain`), checkbox personel (default
  semua crew ST tercentang), `Keterangan`.
- Tombol `Tambah Hari` untuk hari kerja lain dalam ST yang sama.
- Submit turnover menyimpan pemakaian alat + membuat baris timesheet.

`/timesheets` = halaman review bulanan: pilih bulan, daftar personel + status.
Timesheet `DRAFT` yang belum submit juga muncul sebagai task
`TIMESHEET_DRAFT`/`TIMESHEET_SUBMIT` di beranda Leader — lihat
[06-leader-dashboard-tasks.md](06-leader-dashboard-tasks.md).
Daftar personel di halaman ini = diri leader + crew ST-nya (bukan seluruh
roster perusahaan).
`/timesheets/[id]` menampilkan grid yang sama (checkbox, Client/PT,
Keterangan) untuk koreksi hari yang tidak berasal dari turnover, lalu submit.
Tiap baris menampilkan asal: `Turnover SJ-...` atau `Manual`.

- Checkbox = `<input type="checkbox">` shadcn `Checkbox`, bukan angka bebas.
  Centang = 1, lepas = tidak ada. Satu baris boleh centang lebih dari satu
  metode (contoh kertas 25 Nov: RT + PT).
- Baris tanpa satu pun checkbox tercentang tidak disimpan; Client/PT boleh
  kosong selama belum ada centang.
- State optimistik per baris; simpan otomatis (debounce 800 ms) ke
  `entries[]`, atau tombol `Simpan` eksplisit sebelum submit.
- Total tiap kolom di footer = jumlah checkbox tercentang di kolom itu;
  total kanan = jumlah baris tersimpan.
- Checkbox disabled saat status `SUBMITTED`/`CHECKED`/`APPROVED` atau role
  bukan Leader pemilik.
- Cetak PDF 1 halaman A4 landscape meniru kertas (termasuk 3 kolom tanda
  tangan).

## 6a. Generate dari rentang tanggal

Selain dokumen bulanan, timesheet bisa **di-generate untuk rentang tanggal
bebas** (`from` s/d `to`), termasuk lintas bulan.

- Filter: `Dari Tanggal`, `Sampai Tanggal`, `Leader` (Admin/Direktur;
  Leader terkunci ke dirinya), `Personel` (multi-select; kosong = semua
  personel dalam cakupan).
- Tampilan hierarki: **Leader → daftar Personel → baris harian** (tanggal,
  PT, metode, keterangan). Total per personel dan subtotal per leader.
- Personel hanya muncul bila punya minimal 1 entri di rentang tersebut.
- Generate tidak membuat/mengubah dokumen bulanan; read-only report.
  Submit & approval tetap per bulan.
- Export PDF: multi-halaman, **satu halaman per personel**, header memuat
  nama leader, nama personel, jabatan/level, dan teks periode
  (`20 Nov 2026 – 25 Nov 2026`), bukan "November 2026". Layout kolom tetap
  sama dengan kertas.
- Export CSV mengikuti helper `lib/csv.ts`.

Contoh: Leader A, 3 personel, 20–25 Nov → 3 halaman PDF, subtotal Leader A,
total per kolom tiap personel.

## 7. API

| Method | Path | Role | Isi |
| --- | --- | --- | --- |
| GET | `/api/timesheets?year&month&personnelId&status` | semua (leader: milik sendiri) | list + total kolom |
| POST | `/api/timesheets` | LEADER | buat header manual, wajib lolos ownership |
| PATCH | `/api/timesheets/[id]` | LEADER pemilik (DRAFT): `entries`, `action: submit` | batch upsert baris manual + koreksi |
| PATCH | `/api/timesheets/[id]` | ADMIN: `action: check\|reopen`; DIREKTUR: `action: approve\|reopen` | hanya ubah status + catatan |
| GET | `/api/timesheets/[id]/pdf` | semua (scope leader) | PDF |
| GET | `/api/timesheets/report?from&to&leaderId&personnelId` | semua (scope leader) | hierarki leader → personel → entri + total |
| GET | `/api/timesheets/report/pdf?from&to&leaderId&personnelId` | semua (scope leader) | PDF multi-halaman, 1 halaman/personel |
| GET | `/api/timesheets/report/csv?...` | semua (scope leader) | CSV flat |

Tidak ada jalur API bagi Admin/Direktur untuk menulis `entries`. Body
`entries` dari role selain Leader pemilik ditolak 403.

`POST /api/turnovers` (existing) menerima `activities[]` dan menulis
`TimesheetEntry` dalam transaksi yang sama dengan turnover. `PATCH
/api/turnovers` (verify) tidak mengubah timesheet; koreksi timesheet hanya
lewat leader.

PATCH `entries` menerima array penuh untuk bulan tersebut; baris yang tidak
ada di payload dihapus. Server memvalidasi tanggal & aktivitas, lalu
menulis dalam satu transaksi.

## 8. Acceptance criteria

1. Leader submit turnover ST di PT A tanggal 20–25 Nov, centang `RT` + `PT`
   tanggal 25 dan personel X → `Timesheet` X Nov 2026 (DRAFT) berisi satu
   baris 25 Nov dengan dua aktivitas, client PT A, `turnoverId` terisi.
2. Total kolom RT = jumlah checkbox RT tercentang; total keseluruhan = jumlah
   baris tersimpan.
3. Submit timesheet mengunci form; Admin hanya bisa Check atau kembalikan;
   setelah Check, Direktur Approve; status akhir `APPROVED`.
4. Leader lain tidak bisa membuka/mengubah timesheet personel tersebut, dan
   Admin tidak bisa menambah/menghapus baris hari.
5. PDF identik struktur kertas: header personel, 6 kolom aktivitas, total,
   3 tanda tangan.
6. Turnover dengan 3 personel membuat 3 timesheet DRAFT, bukan satu.
7. Retry submit turnover tidak menggandakan baris (idempotent by
   `turnoverId+date+personnel`).
8. Leader tidak bisa membuat timesheet maupun mencentang personel di luar
   dirinya sendiri dan crew ST-nya; request semacam itu ditolak 403/400 dan
   nama personel tersebut tidak ada di dropdown.
9. Generate 20–25 Nov untuk 3 personel crew Leader A menghasilkan hierarki
   Leader A → 3 personel → entri tanggal, dan PDF 3 halaman; halaman memuat
   teks rentang tanggal, bukan nama bulan.
10. Generate rentang 28 Des–3 Jan mengambil entri dari dua dokumen bulanan
    (Des & Jan) tanpa menduplikasi baris.
11. Leader B tidak bisa melihat/meng-generate report Leader A.

## 9. Edge case

- Personel resign: timesheet lama tetap; `Personnel.isActive=false` hanya
  menyembunyikan dari pilihan baru.
- Dua leader mengisi personel yang sama di bulan sama → unique constraint
  menolak, API mengembalikan 409 dengan tautan ke timesheet existing
  (pemilik = leader pembuat pertama).
- Leader resign/akun nonaktif: timesheet DRAFT tetap bisa di-check Admin;
  pengisian lanjutan oleh Admin tidak diizinkan — harus leader pengganti
  yang ditunjuk lewat perubahan `Request.leaderId`.
- Turnover kedua di bulan sama untuk personel yang sama: baris tanggal
  berbeda ditambahkan; tanggal sama dengan client sama di-union; client beda
  ditolak.
- Turnover di bulan berbeda (mis. inspeksi 31 Des, submit 2 Jan): timesheet
  mengikuti **tanggal aktivitas**, bukan tanggal submit; report rentang
  lintas bulan tetap menampilkan keduanya.
- Personel tanpa entri di rentang tidak dirender (bukan halaman kosong).
- `from > to` → 400. Rentang maksimum 1 tahun per generate.
- Hari libur tidak dibedakan; cukup tidak diberi aktivitas.
- Zona waktu: `date` disimpan `@db.Date`, tidak memakai TZ conversion.

## 10. Model Prisma

`Timesheet`, `TimesheetEntry`; relasi baru di `Personnel`, `User`, `Customer`.
Lihat [05-schema-prisma.md](05-schema-prisma.md).

## 11. Di luar lingkup

Payroll, lembur, absensi fingerprint, kuota cuti.
