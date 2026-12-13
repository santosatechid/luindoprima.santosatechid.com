# PRD 03 — Surat Tugas NDT (UT / PT / MT)

Menggantikan sheet 3 `OPT. LUNDO PREMAS.pdf`.

## 1. Tujuan

Satu surat tugas untuk pekerjaan NDT yang memuat beberapa metode sekaligus.
Alat dikelompokkan per metode, tiap baris punya qty, model/serial, dan
checklist. Personel lebih sedikit daripada RT (umumnya 2 orang).

## 2. Aktor

Sama dengan PRD 02; bedanya hanya `Request.method = "NDT"` dan pengelompokan
alat.

## 3. Bentuk dokumen (acuan kertas)

Header: `Nomor` (`NNN/ST-LP/NDT/YYYY`), `Tanggal`, `Lokasi Tujuan`,
`Project`, `Jumlah Personnel`. Tabel personel (`No`, `Nama`, `Jabatan`).
Peralatan dibagi 4 blok, tiap blok tabel `No`, `Nama Alat`, `Qty`,
`Model/Merk/No Serial`, `Checklist`:

| Blok | Item baku di kertas |
| --- | --- |
| ULTRASONIC TEST | Ultrasonic Test Flaw Detector, Thickness Gauge, High Temperature, Cable + Probe Set, Blok Kalibrasi, Report Rangkap |
| DYE PENETRANT TEST | Chemical Developer, Cleaner, Res Penetrant, Majun/lap, Report Rangkap |
| MAGNETIC PARTICLE TEST | MPT Equipments, Chemical 7HF, Chemical WCP, Majun/lap, Report Rangkap |
| METODE UJI LAIN | bebas |

Tanda tangan: Penerima Tugas (Leader), Pemberi Tugas (Admin).

## 4. Alur

Identik PRD 02. Perbedaan perilaku:

- `Request.method = "NDT"`.
- Pemilihan alat di UI berupa 4 grup (UT/PT/MT/OTHER) sesuai `Item.method`.
- PDF merender grup hanya jika ada item; grup OTHER selalu terakhir.
- Satu item hanya boleh muncul di satu grup (method item menentukan).

## 5. Data & validasi

Memakai model yang sama dengan PRD 02. Khusus:

- `Item.method ∈ {RT, UT, PT, MT, OTHER}`; item dengan method RT tidak muncul
  di form NDT dan sebaliknya.
- Checklist per baris (`RequestItem.checked`); serial per baris
  (`RequestItem.serialNo`).
- Isi "Report Rangkap" adalah item consumable biasa (qty = jumlah rangkap
  laporan), tidak special-case.
- Master equipment wajib `serialNo` + `expireAt` (sama seperti PRD 02);
  keduanya tampil di kolom `Model/Merk/No Serial` dan ditambah kolom
  `Expire Date` pada PDF NDT.
- Alat dengan `expireAt` lewat tanggal kerja tidak bisa dicentang/dipilih;
  badge `Expired` muncul di accordion metode terkait.
- Kolom `Model/Merk/No Serial` di PDF = `RequestItem.serialNo` (snapshot),
  fallback ke `Item.serialNo`. Satu jenis alat dengan beberapa unit → dua
  baris qty 1 dengan serial berbeda, bukan qty 2 satu serial.
- `letterNo` NDT: `{seq3}/ST-LP/NDT/{year}`.
- Minimal 1 blok terisi; blok kosong tidak dirender (kecuali header metode
  uji lain bila user menambah baris).

## 6. UI

- Form request NDT: accordion 4 metode; tiap accordion berisi pencarian item
  (filter method) + qty + serial. Serial boleh kosong saat request, wajib
  saat serah terima.
- Tampilan detail = matriks grup → item, dengan indikator checklist.
- PDF: `lib/pdf/task-letter.ts` menerima `method`, mengelompokkan
  `items` berdasarkan `item.method`, judul blok dari map:
  `UT → "ULTRASONIC TEST"`, `PT → "DYE PENETRANT TEST"`,
  `MT → "MAGNETIC PARTICLE TEST"`, `OTHER → "METODE UJI LAIN"`.
- Lebar kolom PDF mengikuti kertas: No 22, Nama Alat 180, Qty 40,
  Model/Serial 150, Checklist 45.

## 7. API

Sama dengan PRD 02 (`?method=NDT`). Response PDF memakai route yang sama,
memilih format dari `Request.method`; query `?format=rt|ndt` hanya untuk
memaksa saat migrasi data lama (default dari method).

Payload item menyertakan `serialNo` opsional; PATCH Admin boleh mengisi
serial & checklist per item.

## 8. Acceptance criteria

1. Leader membuat request NDT berisi item UT, PT, MT, OTHER sekaligus;
   tersimpan dengan method masing-masing.
2. PDF menampilkan 3 blok terisi berurutan UT → PT → MT → OTHER dan blok
   kosong tidak muncul.
3. Serial yang diisi Admin muncul di kolom Model/Merk/No Serial, expire date
   muncul di kolom Expire Date; checklist tercetak tercentang bila `checked`.
4. Item RT tidak bisa dipilih di request NDT (API menolak dengan 400).
5. Nomor surat `NNN/ST-LP/NDT/YYYY` unik dan tidak bentrok dengan RT karena
   prefix berbeda.

## 9. Edge case

- Item tanpa `method` (data lama) → diperlakukan `OTHER` dan muncul di blok
  terakhir; script backfill menandai item dari kategori terkait.
- Item yang sama dipakai UT dan PT (mis. majun) → duplikasi item dengan
  `method` berbeda, bukan satu baris dua grup.
- Qty 0 ditolak; baris kosong dibuang.

## 10. Model Prisma

`Request.method`, `Item.method`, `RequestItem.serialNo/checked`,
`RequestPersonnel`, `StockLedger`.

## 11. Di luar lingkup

Sertifikat hasil uji, upload laporan NDT, approval klien.
