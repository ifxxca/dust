> Pembaruan regression closure: seluruh 11 kegagalan backend dan formatting gate di bawah telah ditutup; hasil final serta review 35 skip tersedia pada [laporan closure](regression-quality-closure.md). Batas QA perangkat dan advisory development tetap tercatat.

# Standardisasi frontend shadcn/ui

Tanggal: 26 November 2026. Repository: `S:/2026/dust`. Implementasi dikelompokkan menurut M1–M8; tidak ada deployment atau perubahan database operasional. Pengujian browser memakai salinan fixture SQLite pada server lokal port 8137. Monitoring Resi dari pekerjaan sebelumnya dipertahankan, tidak dikerjakan ulang.

## Hasil dan batas penyelesaian

Inventaris final berisi 225 TSX: **190 COMPLIANT, 35 JUSTIFIED_CUSTOM, 0 PARTIAL, 0 NON_COMPLIANT**. Ini merupakan klasifikasi review sumber beserta alasan custom, bukan klaim seluruh kombinasi role/data/perangkat sudah diuji visual. [Inventaris per file](shadcn-frontend-inventory.csv) memperbarui backlog historis [audit Monitoring Resi](shadcn-compliance.md).

Pada checkpoint M1–M8, backend masih memiliki 11 kegagalan baseline dan formatting global belum bersih. Temuan tersebut kini telah ditutup dalam laporan regression closure; QA fisik mobile tetap terbuka. Tidak ada assertion bisnis yang dilonggarkan untuk menutupi kegagalan.

## M1 — Stabilitas dan security

- Ekspektasi label periode diperbarui ke teks produk aktual tanpa mengurangi pemeriksaan array. Disclosure dokumen memakai adapter existing. Mock storage scanner memakai referensi spy terikat; unused import, redundant await dan import type mobile dibenahi.
- Web baseline 450 test dan mobile 326 test lulus; setelah gate ditambahkan web menjadi 459 test.
- Full backend final: **2.029 test, 1.982 lulus, 11 gagal, 36 skipped, 17.490 assertion**. Baseline awal memiliki 12 gagal dan 14 error. Error OpenSSL diatasi dengan konfigurasi khusus proses test; tiga file terkait push/cashless lulus 66 test dan 277 assertion. Tidak ada perubahan PHP aplikasi.
- Kegagalan tersisa: CashlessEntryBatch (dry run CLI); PickupAutomationMonitoring (3: konteks total, seed simulasi, query count); PickupCodeDateMatching (lock); PickupCustomerEmailFlow (2 dataset lifecycle); PickupResult (query count); PickupTodayAttributionSimulation (source proof/lock); PostRemediationOperationalFlow (format resi); UiUxRemediation (contact validation). Detail tepat ada dalam `output/frontend-standardization/backend-final-summary.json` dan log penuh.
- [Audit advisory](frontend-security-advisories.md): 13 affected-package records, bukan 13 CVE unik; production-only audit nol. Tidak ada audit fix force, upgrade dependency atau override pada tahap lanjutan ini. Remediasi toolchain mayor membutuhkan perubahan terpisah.

## M2 — Fondasi bersama

Appearance memakai ToggleGroup single; visibilitas sandi memakai Button ghost berlabel dan aria-pressed. InputError memakai token destructive; delete-user submit tidak lagi menumpuk tombol. Token destructive-contrast terpisah menjaga label aksi tanpa mengubah destructive-foreground yang dipakai error. Overlay memakai token tersendiri.

34 primitive existing/registry direview dan tidak ditimpa massal. NativeSelect, NativeCheckbox dan Disclosure mempertahankan kontrak browser/form/ref. Table mengikuti TanStack v9 yang terpasang. Tidak ditambahkan UI library baru.

## M3 — Dashboard dan chart

Operational activity, komposisi kategori, performance harian, dashboard customer, sparkline role dan CPU heartbeat memakai ChartContainer/Recharts. Nama ekspor OperationalDonut dipertahankan agar kompatibel, tetapi geometri kini bar horizontal agar label mudah dibandingkan. Data sumber, jumlah/rasio, periode, SLA dan link Wayfinder tetap; tidak dibuat data historis pengganti. Nilai null CPU tetap gap (connectNulls false) dan skala 0–100.

Ringkasan aria-label memuat data aktual; dialog/tabel data tetap tersedia. Performance harian tetap menyediakan drilldown tanggal melalui tabel disclosure dan klik chart. Productivity tetap memakai Table/meter semantik karena sesuai tugas, tanpa memaksakan chart baru.

## M4 — Portal customer

Card/Table/Badge/Sheet existing dipakai kembali. Calendar + Popover menambahkan pemilih rentang pickup dengan nilai date-only; input tanggal existing tetap tersedia. customer_id, pembatalan request, request version dan isolasi customer tidak diubah. Regression portal: 7 test web, 28 test backend dan 298 assertion lulus. Progress HTML dipertahankan karena semantik aksesibel, bukan duplicate chart.

## M5 — Retail operations

Filter task mine/available memakai ToggleGroup; detail hasil pickup memakai Tabs. Rekonsiliasi memakai Radix Tabs untuk keyboard trigger dengan ID/aria-controls eksplisit ke panel domain existing di luar root sempit, agar state workflow tetap bertahan. Aksi scanner, wizard, handover, monitoring dan notifikasi memakai Button bersama dengan handler/disabled/label existing.

Panel bertajuk generik memakai Card/Header/Title/Content. Container tabel, form, sticky toolbar, grid dan layout HTML semantik tetap diperbolehkan. Ref handover kini HTMLDivElement sesuai DOM Card aktual; focus dan scroll tetap tersedia. Status memakai token semantik. Preview cetak pickup sengaja mempertahankan geometri dan palet bukti tetap.

## M6 — Auth, settings dan pendukung

Auth/settings memakai token tema; fallback avatar/header/footer memakai foreground/muted/accent. Refresh policy memakai Table bersama; receipt recipient status memakai Badge dengan kode status tetap. Dokumen, pengaturan account dan push-test memakai komposisi Card bersama. Tidak ada perubahan autentikasi, hak akses, endpoint atau pengiriman dokumen.

## M7 — Mobile terpisah

Lihat [assessment mobile dan matriks QA fisik](frontend-mobile-assessment.md). Seluruh 20 TSX mobile menjadi JUSTIFIED_CUSTOM dengan alasan native tercatat; 326 test otomatis lulus. QA kamera, scanner, permission, offline restart dan OS back masih memerlukan perangkat fisik.

## M8 — Gate otomatis

`npm run ui:check` menjalankan AST TypeScript existing tanpa dependency baru. Gate memeriksa 289 sumber TS/TSX web/mobile, termasuk 34 primitive, kecuali generated actions/routes/wayfinder, declaration dan test. Deteksi mencakup raw interactive controls, deklarasi duplicate primitive, status pill generik, primitive UI baru yang belum direview, warna status literal, SVG chart dan import package yang belum disetujui.

Exception dibatasi: primitive terdaftar; Button asChild; input hidden; role option pada dua async picker; radio target push; logo identitas; preview cetak; daftar file native mobile yang direview. Sembilan test baru membuktikan penolakan regresi dan batas exception; assertion test konvensi lama dipertahankan. Normal div/section/nav tidak dilarang.

Gate terintegrasi sebelum `vp check` dan ke CI. CI menjalankan test:web dan test:mobile dengan konfigurasi masing-masing. AST bukan bukti seluruh perilaku runtime: dynamic class expressions, nama wrapper domain baru atau chart library baru tetap membutuhkan review manusia.

## Bukti dan verifikasi

Bukti tersimpan di `output/frontend-standardization/` (artefak lokal, bukan file produksi):

| Pemeriksaan           | Hasil / log                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| Web                   | 459 lulus, `final-web-tests.log`                                                                 |
| Mobile                | 326 lulus, `final-mobile-tests.log`                                                              |
| TypeScript web/mobile | `final-types.log`                                                                                |
| Oxlint web/mobile     | `final-lint.log`                                                                                 |
| AST gate              | 289 sumber, nol pelanggaran, `final-ui-gate.log`                                                 |
| Build web + PWA       | `final-build.log`                                                                                |
| Full backend          | 11 kegagalan tersisa, `backend-final-summary.json`                                               |
| Quality gate global   | `final-quality-gate.log`; 172 berkas di luar perubahan tahap ini masih perlu formatting terpisah |

Screenshot M2/M3 memakai desktop 1440 dan mobile 390, light/dark. Capture portal yang sah memakai prefix `m4-verified`; operasi memakai `m5-final` dengan route `/operations`, `/handover`, `/discrepancies`, `/pickup-schedules`. Screenshot auth memakai `m6-login`. Metrik mencatat pathname, lebar viewport/document dan kelas dark. Capture awal m4 dan m5 yang salah tema/route, serta capture sebelum heading selesai dimuat, tidak dipakai sebagai bukti. Capture final M5 berisi 16 kombinasi, seluruhnya memiliki heading dan scrollWidth sama dengan viewport. Pengaturan tema portal dilakukan lewat UI appearance karena header portal tidak menyediakan toggle.

Checkpoint inventaris final merekonsiliasi semua milestone ke kondisi sumber terakhir; tidak dibuat snapshot historis seolah-olah tersedia untuk setiap tahap. Log pengujian per milestone tetap tersedia. Review visual ini bersifat sampel; empty fixture dan role admin tidak membuktikan seluruh role/data state.

Perubahan existing pada `tests/Feature/JneAccountCustomerMatchingTest.php` milik pekerjaan lain dipertahankan. Tidak ada penghapusan test, perubahan engine pencocokan, finalized quantity atau source evidence.

Lint langsung 34 primitive juga dijalankan di luar ignore default Vite+; dua unused binding pada Sidebar dihapus, hasil akhir tanpa diagnostic. Build mobile berhasil (`final-mobile-build.log`), dengan QA perangkat tetap terbuka. Peringatan build chunk >500 kB masih ada; tidak menghalangi build.

Bukti visual yang ditinjau mencakup [portal mobile terang](../../output/frontend-standardization/m4-verified-portal-390-light.png), [handover mobile terang](../../output/frontend-standardization/m5-final-handover-390-light.png), [jadwal desktop gelap](../../output/frontend-standardization/m5-final-pickup-schedules-1440-dark.png), dan [login mobile gelap](../../output/frontend-standardization/m6-login-390-dark.png). Tombol visibilitas sandi diverifikasi mengubah input ke type=text; metrik viewport login tidak menunjukkan overflow.
