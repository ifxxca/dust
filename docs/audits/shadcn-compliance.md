> Catatan lanjutan 26 November 2026: hasil di bawah adalah baseline historis Monitoring Resi. Backlog standardisasi telah ditinjau dalam [laporan frontend lengkap](frontend-standardization.md); klasifikasi final tersimpan dalam CSV inventaris (190 COMPLIANT, 35 JUSTIFIED_CUSTOM).

# Audit kepatuhan shadcn/ui dan standardisasi Monitoring Resi

Tanggal: 26 November 2026. Lingkup implementasi: Ringkasan, Semua Resi, Perlu Perhatian, detail resi, serta komponen bersama yang dipakai langsung. Tidak ada deployment atau perubahan backend/bisnis.

## Environment dan tooling

- `components.json`: `new-york`, Radix, TSX, `rsc: false`, Lucide, warna dasar neutral, `cssVariables: true`. Registry resmi `@shadcn` diverifikasi melalui MCP dan `npx shadcn@latest info --json`; tidak diperlukan konfigurasi registry tambahan.

- Alias `@/*` menuju `resources/js/*` pada TypeScript dan resolver Laravel/Vite; alias UI, lib, utils, hooks konsisten.

- Tailwind v4 memakai konfigurasi CSS-first di `resources/css/app.css`; `tailwind.config.js` terpisah tidak dibutuhkan. Tema light/dark, token primary, success, warning, destructive dan chart sudah tersedia dan dipertahankan.

- Versi runtime terpasang: React/React DOM 19.3.0, Inertia React 3.9.1, Tailwind 4.3.3, TypeScript 5.9.3, TanStack Table 9.3.1, Vite+ 0.3.0. Bukti: `output/shadcn-compliance/versions.log`.

- Skill tersedia dan digunakan: shadcn, UI/UX Pro Max, web-design-guidelines, inertia-react-development, tailwindcss-development, wayfinder-development, testing-best-practices, agent-browser. Tidak perlu memasang skill/MCP baru.

- MCP relevan tersedia: shadcn dan Laravel Boost. Server lain tersedia: Codex App, Space, Document Control, Sites, plugin management, search, Node REPL, REA, code review, serta konektor utilitas. Tidak diperlukan akses layanan tambahan.

- Dokumentasi resmi shadcn Chart, Calendar, Popover, Card, Tabs dan panduan Web Interface Guidelines ditinjau. `npx shadcn@latest docs ...`, MCP registry dan checklist audit digunakan. UI/UX Pro Max mengembalikan panduan stack shadcn untuk dashboard dan tabel.

- ESLint tidak terpasang dan tidak memiliki script/config proyek. Pemeriksaan lint memakai alat existing `vp lint` (Oxlint dengan aturan kompatibel ESLint dan type-aware); tidak menambahkan linter lain.

- `.ai/rules` tidak ada. `AGENTS.md` existing dipertahankan dan ditambah aturan permanen. Entri `/AGENTS.md` di `.gitignore` dihapus agar aturan dapat dicatat ke Git; file kini muncul sebagai file baru yang dapat direview.

## Inventaris dan metode audit

Semua 225 file TSX non-test di `resources/js/pages`, `resources/js/components`, `resources/js/layouts`, dan `resources/mobile/src` masuk inventaris sumber. CSV mencatat klasifikasi, import primitive, import komponen bersama, nomor baris kandidat masalah, dan alasan custom. File route/actions generated serta dependency vendor tidak dihitung sebagai UI aplikasi.

[Inventaris per file](shadcn-frontend-inventory.csv).

Klasifikasi adalah hasil audit sumber, bukan sertifikasi visual seluruh aplikasi. Pemindaian mencakup primitive HTML, chart SVG, warna literal, tab manual, disclosure native, spasi dan kandidat panel Card; kandidat panel perlu pembacaan konteks sebelum refactor. Wrapper domain dan layout semantik diperbolehkan. `div`, `section`, `nav`, `dl`, `fieldset`, SVG logo dan container Table tidak otomatis menjadi pelanggaran. `space-y` existing dicatat sebagai advisory, bukan otomatis duplikasi primitive. Inspeksi visual/interaksi difokuskan pada empat tampilan Monitoring Resi.

| Klasifikasi | File |

| --- | ---: |

| COMPLIANT | 130 |

| PARTIAL | 81 |

| JUSTIFIED_CUSTOM | 13 |

| NON_COMPLIANT | 1 |

Primitive UI setelah perubahan (34 file, termasuk adapter/custom existing):

`alert`, `avatar`, `badge`, `breadcrumb`, `button`, `calendar`, `card`, `chart`, `checkbox`, `collapsible`, `dialog`, `disclosure`, `dropdown-menu`, `icon`, `input`, `label`, `native-checkbox`, `native-select`, `navigation-menu`, `placeholder-pattern`, `popover`, `select`, `separator`, `sheet`, `sidebar`, `skeleton`, `sonner`, `spinner`, `table`, `tabs`, `textarea`, `toggle-group`, `toggle`, `tooltip`.

Komponen aplikasi yang digunakan kembali: `PageContainer`, `PageHeader`, `DateRangeFields`, `FilterSelect`, `CustomerPicker`, `SecondaryDisclosure`, `OperationalPanel`, `MonitoringTable`, `DataTablePagination`, `JneShipmentStatus`, serta komposisi `MonitoringHeader`, `MonitoringNavigation`, `MonitoringPeriod`, `ShipmentSla`, `CustomerLinkage`. Semua komponen bersama lain dan penggunaannya tercantum pada kolom import CSV.

## Temuan dan backlog standardisasi

| Temuan sumber | Kategori / dampak | Tindak lanjut |

| --- | --- | --- |

| `appearance-tabs.tsx` | NON_COMPLIANT: grup tombol pilihan tema buatan sendiri dan warna neutral literal | Migrasi ke ToggleGroup dalam pekerjaan terpisah |

| `jne-refresh-policy-fields.tsx` | PARTIAL: tabel HTML mentah | Pakai Table existing |

| `jne-customer-charts.tsx`, `operational-dashboard-charts.tsx`, `operational-performance-content.tsx`, `operational-role-dashboard.tsx`, `server-heartbeat-panel.tsx` | PARTIAL: chart SVG khusus; standard Chart kini tersedia | Tinjau satu domain sekaligus; pertahankan definisi data |

| `pickup-result-detail.tsx`, `operations.tsx` | PARTIAL: navigasi tab/role tab manual | Tinjau keyboard, hubungan panel dan migrasi Tabs |

| `delete-user.tsx`, halaman handover/pickup dan komponen monitoring lain | PARTIAL: tombol native atau tampilan aksi khusus | Ganti dengan Button jika tidak memiliki kontrak domain khusus |

| `welcome.tsx`, `auth/login.tsx`, `handover-session-*`, `operational-ui.tsx`, `package-processing-ui.tsx`, `input-error.tsx` | PARTIAL: warna literal dan variasi tipografi/spasi | Migrasi token semantik; verifikasi kontras light/dark, jangan menganggap adanya dark class sebagai bukti kontras |

| `document-delivery.tsx`, `pages/settings/document-delivery.tsx` | PARTIAL: details/summary langsung | Penyebab kegagalan test konvensi existing; gunakan disclosure bersama pada pekerjaan domain tersebut |

| Frontend mobile | Campuran komposisi existing dan kontrol/tombol native | Standardisasi terpisah dengan QA perangkat dan kontrak kamera/scanner |

Duplikasi yang teridentifikasi adalah pola tampilan (kartu KPI, tab tombol, chart SVG, tombol pilihan tema), bukan bukti semua file memiliki implementasi identik. Tidak ditemukan dialog mentah baru pada scope Monitoring Resi; Dialog dan Sheet existing sudah digunakan. Status domain tetap memakai Badge; warna literal pada `JneShipmentStatus` diganti ke variant semantik. Temuan lain tetap di CSV/backlog. Tidak ada refactor halaman di luar Monitoring Resi.

## Implementasi Monitoring Resi

Pengguna utama adalah staf CS/operasional berpengalaman. Tugas utama: menemukan resi, memeriksa SLA/status serta bukti sumber, dan mengakses prioritas perhatian. Judul/aksi periode/refresh, navigasi, filter dan tabel tetap menjadi area kerja. Bantuan, dasar SLA dan bukti teknis tetap melalui disclosure atau tab kontekstual.

- Enam KPI memakai `Card`, `CardHeader`, `CardTitle`, `CardContent`; tautan filter Wayfinder tetap sama.

- Tren memakai `ChartContainer`, `AreaChart`, tooltip dan legend. Data harian tetap dapat dibaca lewat Table dalam disclosure; jumlah berasal dari `trend` backend, tidak ada angka historis sintetis.

- Performa delivery memakai metrik `on_time_rate`, denominator `delivered_evaluated`, tepat waktu/terlambat dan bar horizontal. Nilai tidak dapat dinilai tetap ditampilkan sebagai tanda pisah. Donut dihapus.

- Distribusi status memakai stacked bar horizontal dan hitungan/persentase tekstual. Grafik kendala memakai horizontal BarChart; tautan perhatian per kategori tetap tersedia dan kategori dapat saling tumpang tindih.

- Semua Resi dan Perlu Perhatian berbagi explorer, Table, pagination, sheet filter, customer picker dan status Badge existing. Filter status/kategori memakai ToggleGroup, termasuk keyboard dan nama grup aksesibel.

- Detail menggunakan Card untuk SLA/informasi/sumber/teknis dan Tabs untuk panel riwayat, bukti sumber dan informasi teknis. Arrow keys, Home dan End disediakan Radix.

- Pemilih tanggal menggunakan Calendar + Popover resmi di dalam Dialog periode existing. Input `datetime-local`, label, error, jam WIB, nilai menit dan validasi backend tetap tersedia. Klik kalender hanya mengganti tanggal sambil mempertahankan jam yang sudah dipilih; fallback 05:00/04:59. Submit, reset periode, filter, izin, API dan pagination tidak diubah.

- Tidak ada controller, service, query, route atau perhitungan SLA yang diedit. `ShipmentMonitoringController::overview` tetap mengambil `summary`, deferred `trend` dari `$monitoring->trend($filters)`, dan deferred `preview` dari query listing existing.

- Tidak ada referensi gambar Monitoring Resi terpisah dalam lampiran tugas; pola visual existing dan permintaan komposisi dipakai sebagai acuan.

## Komponen dipasang dan kompatibilitas

Sumber resmi diperoleh menggunakan CLI `view` dari registry shadcn. Pratinjau `add --dry-run` ingin menimpa Card/Button dan menarik adapter `cn`/agregator Radix berbeda dari proyek. Karena itu hanya file baru dari respons registry CLI yang disalin, alias diselaraskan, dan dependency yang diperlukan dipasang. Card dan Button customized tidak ditimpa.

| Komponen baru | Sumber dan dependency |

| --- | --- |

| Chart | Registry `@shadcn/chart` terbaru, Recharts 3.8.0; import `cn` diselaraskan ke `@/lib/utils`, koersi key tooltip/legend memakai `String()` untuk lint type-aware |

| Calendar | Registry resmi new-york, react-day-picker 9.14.0 dan date-fns 4.4.0; alias Button dan shorthand variabel Tailwind diselaraskan ke proyek v4 |

| Popover | Registry resmi new-york; `@radix-ui/react-popover` dipin 1.3.0 agar focus-scope/dismissable-layer sama dengan Dialog existing |

| Tabs | Registry resmi new-york; `@radix-ui/react-tabs` dipin 1.2.0 sesuai keluarga Radix existing |

Popover 1.3.1 awalnya membawa modul focus/dismiss versi berbeda dan menyebabkan popover kalender tertutup ketika fokus berpindah. Versi kompatibel dipilih berdasarkan metadata dependency resmi, bukan dengan mengubah Dialog atau menghilangkan focus trap. Ukuran sel kalender 44 px; label navigasi Indonesia; Popover mendapat data-slot dan dukungan reduced motion.

## Custom yang dipertahankan

- `MonitoringTable`: komposisi domain responsif, tabel desktop dan daftar mobile dengan bukti, reason perhatian dan kontrak server pagination. Bukan primitive tabel baru.

- `DateRangeFields`: input tanggal/jam dengan batas operasional dan error terkait kontrol; Calendar melengkapi input, bukan mengganti definisi periode.

- `CustomerPicker` dan account picker existing: pencarian async, pembatalan request, identitas domain dan keyboard. Migrasi Combobox memerlukan pekerjaan terpisah agar kontrak itu tetap terjaga.

- `NativeSelect`, `Disclosure`, `NativeCheckbox`: adapter existing untuk kontrak native/form/DOM refs; bukan primitive baru dalam pekerjaan ini. Disclosure data harian mempertahankan alternatif tabel aksesibel.

- Komposisi chart shipment: menyusun ChartContainer/Recharts dan data backend; bukan membangun chart engine atau primitive baru.

- Logo/preview cetak dan komponen scanner domain: bukan Card, tombol aksi generik atau chart dashboard.

## Bukti import dan penggunaan

- `components/shipment-monitoring-ui.tsx`: import Card/Calendar/Popover, JSX enam Card dan Calendar rentang; Button asChild untuk link antar-route, Badge variant semantik untuk SLA.

- `components/shipment-monitoring-charts.tsx`: import `ChartContainer`, `ChartTooltip`, `ChartTooltipContent`, `ChartLegend`, `ChartLegendContent` dari `@/components/ui/chart`; `AreaChart`, `BarChart`, `Area`, `Bar` dari `recharts`; Table dari UI existing.

- `components/shipment-monitoring-explorer.tsx`: import dan penggunaan `ToggleGroup`/`ToggleGroupItem`, Sheet, Input, Button, Badge; shared `MonitoringTable`/`DataTablePagination` dipertahankan.

- `pages/shipment-monitoring-detail.tsx`: import dan penggunaan `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent`, Card dan Table.

- `pages/shipment-monitoring-overview.tsx`: komposisi `ShipmentTrend`, `DeliveryPerformance`, `ShipmentDistribution`, `ShipmentExceptions`, `MonitoringKpis`, `MonitoringTable`.

Bukti runtime mobile: overview menghasilkan 10 elemen `data-slot=card` (6 KPI + 4 panel) dan 3 chart pada fixture yang tidak memiliki delivered terukur; chart delivery sengaja tidak ditampilkan ketika denominator nol. Detail memiliki 3 tab dan 3 Card pada panel awal. Fixture tidak digunakan sebagai sumber nilai di kode aplikasi.

## Validasi

| Pemeriksaan | Hasil |

| --- | --- |

| TypeScript web + mobile: `npm run types:check` | Lulus |

| Lint file implementasi: `vp lint`, primitive baru: Oxlint langsung dengan type-aware | Lulus tanpa peringatan; perintah langsung diperlukan karena konfigurasi Vite+ mengecualikan folder UI |

| Lint seluruh `resources/js` | Belum bersih: unused useEffect di pickup-automation-monitoring dan dua unbound-method di scan-feedback.test; file di luar perubahan |

| Frontend terkait: shipment-monitoring-operations, jne-shipment-ui, jne-monitoring | 64 test lulus, 3 file; run akhir memakai `--pool=threads --no-file-parallelism` |

| Backend Monitoring, SLA, periode, operasi, performa, native monitoring | 101 test lulus, 1.771 assertion |

| Build produksi web + PWA: `npm run build` | Lulus; peringatan chunk >500 kB dan optional fontaine existing |

| Suite frontend web terbatasi `resources/js/lib`, exclude vendor | 448 lulus, 2 gagal (label filter periode yang expected-nya berbeda dan konvensi disclosure document-delivery) |

| Suite mobile: `npm run test:mobile` | 325 lulus, 1 gagal pada test konvensi document-delivery yang juga dijalankan konfigurasi ini |

| Percobaan test tanpa pembatasan | Mengambil test vendor/worker dan mobile tanpa define; bukan runner yang tepat untuk seluruh repository. Dicatat, tidak dianggap lulus |

| Browser empat tampilan, 1440×1000 dan 390×844, light/dark | Screenshot dan inspeksi; pada 390 px scrollWidth=390 untuk seluruh delapan kombinasi |

| Keyboard | Tab detail ArrowRight mengganti panel ke Bukti Sumber; Home/End dan Escape diperiksa. Kalender: klik tanggal 2 lalu ArrowRight + Enter memilih tanggal 3, mempertahankan 05:00/04:59; popover x=41–375 di viewport 390 px (log calendar-click dan calendar-keyboard) |

| Error JavaScript browser | Tidak ada error pada pemeriksaan sesi akhir |

Log: `output/shadcn-compliance/` memuat build, types, scoped-lint, frontend/backend tests, browser metrics dan screenshot. Suite luas belum seluruhnya hijau; kegagalan di atas tidak disembunyikan atau dihapus dengan mengurangi assertion. File pengujian pengguna `JneAccountCustomerMatchingTest.php` yang sudah berubah sebelum pekerjaan tidak disentuh. Jalankan suite backend lengkap dengan `php artisan test --compact` sebelum merge.

`npm audit` melaporkan 13 advisory (10 moderate, 3 critical) pada rantai tooling seperti vite-plus/vitest dan Capacitor CLI; dependency paket baru tidak tercantum sebagai akar advisory. Tidak dilakukan `npm audit fix --force` atau pembaruan dependency lain di luar kebutuhan komponen.

## Screenshot sebelum dan sesudah

Semua capture memakai source/bundle aplikasi nyata dan salinan database fixture audit existing yang terpisah dari database bisnis. Baseline dibangun sebelum refactor. Periode visual di-set 1 Oktober–26 November 2026 agar resi fixture terbaca. Nilai fixture hanya untuk validasi UI, bukan klaim metrik produksi.

| Tampilan | Sebelum | Sesudah terang | Sesudah gelap |

| --- | --- | --- | --- |

| Ringkasan | [Desktop](../../output/shadcn-compliance/before-overview.png) | [Desktop](../../output/shadcn-compliance/after-overview-light.png), [Mobile](../../output/shadcn-compliance/after-overview-mobile-light.png) | [Desktop](../../output/shadcn-compliance/after-overview-dark.png), [Mobile](../../output/shadcn-compliance/after-overview-mobile-dark.png) |

| Semua Resi | [Desktop](../../output/shadcn-compliance/before-shipments.png) | [Desktop](../../output/shadcn-compliance/after-shipments-light.png), [Mobile](../../output/shadcn-compliance/after-shipments-mobile-light.png) | [Desktop](../../output/shadcn-compliance/after-shipments-dark.png), [Mobile](../../output/shadcn-compliance/after-shipments-mobile-dark.png) |

| Perlu Perhatian | [Desktop](../../output/shadcn-compliance/before-attention.png) | [Desktop](../../output/shadcn-compliance/after-attention-light.png), [Mobile](../../output/shadcn-compliance/after-attention-mobile-light.png) | [Desktop](../../output/shadcn-compliance/after-attention-dark.png), [Mobile](../../output/shadcn-compliance/after-attention-mobile-dark.png) |

| Detail | [Desktop](../../output/shadcn-compliance/before-detail.png) | [Desktop](../../output/shadcn-compliance/after-detail-light.png), [Mobile](../../output/shadcn-compliance/after-detail-mobile-light.png) | [Desktop](../../output/shadcn-compliance/after-detail-dark.png), [Mobile](../../output/shadcn-compliance/after-detail-mobile-dark.png) |

Kalender mobile/desktop dan snapshot keyboard tersimpan di folder evidence output yang sama. Tampilan desktop dan mobile ditinjau secara terpisah. Screenshot tidak membuktikan seluruh permission matrix atau pembaca layar; regression backend menjaga kontrak izin/SLA dan pemeriksaan keyboard bersifat sampel.

## File yang diubah

- `.gitignore`, `AGENTS.md`: aturan UI permanen dan agar file aturan dapat dilacak.

- `package.json`, `package-lock.json`: dependency minimum Chart/Calendar/Popover/Tabs.

- `resources/css/app.css`: reduced motion untuk Popover.

- `resources/js/components/ui/{chart,calendar,popover,tabs}.tsx`: empat primitive resmi baru, dengan adaptasi kompatibilitas yang dijelaskan di atas.

- `resources/js/components/{shipment-monitoring-charts,shipment-monitoring-ui,shipment-monitoring-explorer,jne-shipment-status}.tsx`.

- `resources/js/pages/{shipment-monitoring-overview,shipment-monitoring-detail}.tsx`.

- `docs/audits/shadcn-compliance.md`, `docs/audits/shadcn-frontend-inventory.csv`: laporan dan audit yang diminta.

Halaman `shipment-monitoring.tsx` dan `shipment-monitoring-attention.tsx` tetap memakai explorer bersama; tidak perlu duplikasi perubahan di wrapper halaman.

## Referensi resmi

[shadcn Chart](https://ui.shadcn.com/docs/components/radix/chart), [Calendar](https://ui.shadcn.com/docs/components/radix/calendar), [Popover](https://ui.shadcn.com/docs/components/radix/popover), [Card](https://ui.shadcn.com/docs/components/radix/card), [Tabs](https://ui.shadcn.com/docs/components/radix/tabs), [Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines/blob/main/command.md). API Laravel/Inertia/Tailwind diverifikasi melalui search-docs Boost sesuai versi proyek.
