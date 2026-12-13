# PRD 04 — Trace & Compare Consumable (satu halaman, semua role)

Kebutuhan baru; tidak ada di kertas. Menjawab: item ini dibeli untuk PT mana,
dibawa leader siapa, dipakai berapa, dikembalikan berapa, sisa di mana.

## 1. Prinsip: double-entry sederhana

Satu baris ledger = satu kaki perpindahan, dengan `qty` bertanda dan
`holderId` (pemegang setelah transaksi; `null` = gudang).

| Kejadian | Baris ledger |
| --- | --- |
| Barang masuk (pembelian) | `INCOMING` +qty, holder = gudang, `customerId` = PT tujuan (opsional) |
| Serah terima admin → leader | `HANDOVER` −qty gudang, `HANDOVER` +qty leader |
| Pemakaian di lokasi | `USAGE` −qty leader, `customerId` = PT |
| Turnover (sisa kembali) | `RETURN` −qty leader, `RETURN` +qty gudang |
| Rusak/hilang | `DAMAGE` −qty leader |
| Pindah leader | `TRANSFER` −qty leader A, `TRANSFER` +qty leader B |
| Koreksi admin | `ADJUSTMENT` ±qty |

Saldo = `SUM(qty)` per (item, holder). Saldo perusahaan = jumlah semua holder
(termasuk gudang). Tidak ada tabel saldo terpisah — query `groupBy` cukup;
data ledger bulanan kecil. Counter `Item.stockGudang` / `stockOperasional`
tetap di-update dalam transaksi yang sama dan **harus sama** dengan saldo
gudang / saldo seluruh leader.

Contoh yang diminta (item Sheet, PT A, Leader A):

| Tanggal | Tipe | Qty | Holder | PT | Saldo holder setelah |
| --- | --- | --- | --- | --- | --- |
| 01 Nov | INCOMING | +200 | Gudang | PT A | 200 (gudang) |
| 03 Nov | HANDOVER | −200 | Gudang | PT A | 0 (gudang) |
| 03 Nov | HANDOVER | +200 | Leader A | PT A | 200 (Leader A) |
| 10 Nov | USAGE | −150 | Leader A | PT A | 50 (Leader A) |
| 25 Nov | RETURN | −50 | Leader A | PT A | 0 (Leader A) |
| 25 Nov | RETURN | +50 | Gudang | — | 50 (gudang) |

Aturan qty: pemakaian ≤ saldo holder saat itu; turnover ≤ sisa saldo holder.
Bila Leader A memakai 200 lalu turnover 50, berarti ia membawa 250 (mis. 200
dari pembelian + 50 dari `TRANSFER` leader lain) — ledger menolak baris yang
membuat saldo holder negatif. Total perusahaan = 50.

## 2. Aktor

Satu halaman `/trace`, semua role, isi dibatasi:

| Role | Cakupan |
| --- | --- |
| ADMIN | semua baris, semua holder |
| DIREKTUR | semua baris (read-only) |
| LEADER | baris dengan `holderId` = dirinya, atau `request.leaderId` = dirinya (agar riwayat pemakaian di PT tetap terlihat setelah turnover) |

## 3. UI

`/trace` — tanpa modal; satu halaman kerja.

Filter bar: item (search), PT/client, leader/pemegang, tipe, rentang tanggal,
toggle tampilan `Semua | Gudang | Di lapangan`.

Kartu ringkas: total masuk (+), total keluar (−), saldo perusahaan, saldo
gudang, saldo di lapangan, jumlah PT aktif.

Tabel utama: `Tanggal`, `Item`, `Tipe`, `Masuk`, `Keluar`, `Saldo berjalan`,
`PT`, `Pemegang`, `Referensi` (link ke ST/SJ/Turnover), `Catatan`. Saldo
berjalan dihitung per item (atau per item+holder bila difilter holder).

Tab kedua "Compare": matriks item × PT × leader dengan sel saldo + total
masuk/keluar periode. Baris total per PT dan per leader. Format angka
bertanda (`+200`, `−200`) dengan warna: masuk `--success`, keluar `--error`.

Ekspor CSV (helper `lib/csv.ts` existing).

## 4. API

| Method | Path | Role | Query |
| --- | --- | --- | --- |
| GET | `/api/trace` | semua, scope role | `itemId, customerId, holderId, type, from, to, page` |
| GET | `/api/trace/compare` | ADMIN, DIREKTUR | `from, to, groupBy=pt\|leader\|item` |

Response baris: `{ id, occurredAt, type, qty, holder: {id,name}|null, item:
{id,code,name,unit}, customer: {id,name}|null, request?, deliveryNote?,
turnover?, note, balanceAfter }`.

`balanceAfter` dihitung server dengan window function jumlah kumulatif per
item (dan holder bila difilter). Halaman default 100 baris.

## 5. Penulisan ledger (titik integrasi)

| Endpoint | Aksi ledger |
| --- | --- |
| `POST /api/incoming` | `INCOMING` +qty gudang |
| `PATCH /api/delivery-notes` (confirm) | `HANDOVER` −qty gudang, +qty leader |
| `POST /api/turnovers` | tidak menulis stok (masih draft) |
| `PATCH /api/turnovers` (verify) | `USAGE` −used leader, `DAMAGE` −damaged leader, `RETURN` −returned leader + `RETURN` +returned gudang |
| `POST /api/transfers` (baru) | `TRANSFER` −qty leader asal, +qty leader tujuan |
| `POST /api/returns` (baru) | `RETURN` −qty leader + `RETURN` +qty gudang; `DAMAGE` −qty untuk rusak |
| `POST /api/trace/adjust` (admin) | `ADJUSTMENT` ±qty holder tertentu, wajib `note` |

Semua dalam `prisma.$transaction`. Setiap baris menyimpan
`idempotencyKey` unik, mis. `HANDOVER:{deliveryNoteId}:{itemId}:out`, agar
retry tidak menggandakan stok.

## 6. Invariant & verifikasi

- `SUM(qty) WHERE holderId IS NULL` = `Item.stockGudang`.
- `SUM(qty) WHERE holderId IS NOT NULL` = `Item.stockOperasional`.
- Saldo per (item, holder) tidak boleh negatif; transaksi yang membuat
  negatif ditolak (`INSUFFICIENT_STOCK`, 409) sebelum insert.
- Ledger tidak pernah di-update/di-delete; koreksi lewat `ADJUSTMENT`.

Query cek (dijalankan setelah migrasi & tiap akhir hari di job):

```sql
SELECT i.id, i."stockGudang", i."stockOperasional",
       COALESCE(SUM(l.qty) FILTER (WHERE l."holderId" IS NULL), 0) AS gudang,
       COALESCE(SUM(l.qty) FILTER (WHERE l."holderId" IS NOT NULL), 0) AS lapangan
FROM item i LEFT JOIN stock_ledger l ON l."itemId" = i.id
GROUP BY i.id
HAVING i."stockGudang" <> COALESCE(SUM(l.qty) FILTER (WHERE l."holderId" IS NULL), 0)
    OR i."stockOperasional" <> COALESCE(SUM(l.qty) FILTER (WHERE l."holderId" IS NOT NULL), 0);
```

## 7. Acceptance criteria

1. Admin menerima 200 sheet untuk PT A → kartu total masuk +200, saldo
   gudang 200.
2. Serah terima ke Leader A → saldo gudang 0, Leader A 200; baris tampil
   −200 dan +200 dengan link SJ.
3. Leader A memakai 150 di PT A → total keluar −150, saldo Leader A 50.
4. Turnover mengembalikan 50 → gudang +50, saldo Leader A 0; compare PT A
   menunjukkan masuk 200, keluar 150, kembali 50.
5. Leader B tidak melihat baris milik Leader A, tetapi Admin & Direktur
   melihat semua.
6. Filter item+PT+leader menghasilkan saldo berjalan yang konsisten dengan
   sel compare.
7. Retry request serah terima tidak menggandakan baris (idempotency key).

## 8. Edge case

- Item tanpa riwayat sama sekali → muncul di filter dengan saldo 0, tabel
  kosong + empty state.
- `customerId` tidak diketahui saat pemakaian (pekerjaan multi-PT) → boleh
  null; compare menaruh di baris "(Tanpa PT)".
- Transfer leader → leader tanpa customer → `customerId = null`, tetap
  mengubah saldo pemegang.
- Barang rusak tidak kembali ke gudang; tetap mengurangi saldo lapangan dan
  tercatat `DAMAGE`.
- Backfill data lama: replay semua `DeliveryNote CONFIRMED/COMPLETED` dan
  `Turnover VERIFIED`, lalu selisih stok dijadikan `ADJUSTMENT` gudang.
  Tidak ada baris historis per pemakaian sebelum fitur ini, jadi compare
  dimulai dari tanggal backfill (dicatat di `note`).

## 9. Model Prisma

`StockLedger` + relasi ke `Item`, `User` (holder), `Customer`, `Request`,
`DeliveryNote`, `Turnover`.

## 10. Di luar lingkup

Multi-gudang fisik, batch/lot & expired date, valuasi HPP, barcode/QR.
