# M1: audit advisory dependency frontend

26 November 2026. `npm audit` menghasilkan **13 record paket terdampak**, bukan 13 celah independen: 10 moderate dan 3 critical. Bukti JSON serta dependency tree disimpan pada `output/frontend-standardization`. Penilaian exploitability berikut adalah inferensi dari dependency chain dan prasyarat advisory, bukan hasil exploit terhadap sistem operasional.

`npm audit --omit=dev` menghasilkan **0 advisory**. Ini membantu memisahkan dependency install produksi dan dev, tetapi tidak membuktikan server deployment aktual tidak memasang devDependencies atau tidak mengekspos Vite. Bundle produksi dibuat statis; SSR/deployment environment tidak diubah atau diuji dalam pekerjaan ini.

| Paket / severity                     | Chain                                                 | Prasyarat dan dampak                                                                                                                                                                                 |
| ------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@capacitor/cli` / moderate          | `devDependencies > @capacitor/cli`                    | Mewarisi xcode/uuid dan filesystem tooling; dev dependency, bukan @capacitor/core runtime perangkat.                                                                                                 |
| `@vitest/browser` / moderate         | `vite-plus > @vitest/browser`                         | Mewarisi mocker/Vitest pada browser test server; bukan library runtime aplikasi.                                                                                                                     |
| `@vitest/browser-preview` / moderate | `vite-plus > @vitest/browser-preview`                 | Mewarisi browser/Vitest pada preview test; jangan mengekspos preview/browser test ke jaringan tidak tepercaya.                                                                                       |
| `@vitest/mocker` / moderate          | `vite-plus > vitest/@vitest/browser > @vitest/mocker` | Eksploit membutuhkan mock interceptor/browser/dev server yang aktif dan dapat diakses; Windows redirect path juga relevan pada host ini.                                                             |
| `glob` / moderate                    | `@capacitor/cli > rimraf > glob`                      | Pola/directory tree dipengaruhi penyerang dengan AbortSignal budget; traversal dapat berlanjut sesudah timeout. Relevan filesystem/tooling CI.                                                       |
| `minimatch` / moderate               | `@capacitor/cli > rimraf > glob > minimatch`          | Pola glob tidak tepercaya yang sangat kompleks dapat memperbesar konsumsi CPU/memori; pada repo dipakai tooling, bukan input HTTP bisnis.                                                            |
| `oxfmt` / critical                   | `vite-plus > oxfmt`                                   | Mewarisi tinypool melalui formatter; source/prototype tooling tidak boleh dipengaruhi input tidak tepercaya.                                                                                         |
| `rimraf` / moderate                  | `@capacitor/cli > rimraf`                             | Mewarisi glob/minimatch melalui CLI Capacitor. Bukan operasi file backend Laravel.                                                                                                                   |
| `tinypool` / critical                | `vite-plus > oxfmt > tinypool`                        | Memerlukan prototype pollution lain atau kontrol terhadap opsi worker/run. Dampak RCE pada proses tooling/CI; bukan endpoint Laravel langsung.                                                       |
| `uuid` / moderate                    | `@capacitor/cli > xcode > uuid`                       | v3/v5/v6 dengan buffer/offset invalid diperlukan. Temuan bukan bukti kebocoran data; chain melalui parser project Xcode build tool.                                                                  |
| `vite-plus` / critical               | `devDependencies > vite-plus`                         | Agregasi advisory formatter, mocker dan dev middleware: server development yang dapat dijangkau, fitur open-editor dan path request menjadi prasyarat penting. Bukan bukti RCE pada bundle produksi. |
| `vitest` / moderate                  | `vite-plus > vitest`                                  | Mewarisi mocker/browser-preview. Node test run biasa tidak membuktikan browser interceptor terekspos.                                                                                                |
| `xcode` / moderate                   | `@capacitor/cli > xcode`                              | Mewarisi uuid melalui pemrosesan project iOS; relevan build input tidak tepercaya, bukan scanner Android atau request web.                                                                           |

## Rekomendasi yang tidak mengubah dependency dalam pekerjaan UI

1. Prioritaskan upgrade tooling terencana: npm menyarankan Vite+ 1.8.0 (major dari 0.3.0). Migrasi membutuhkan uji Vite+, formatter, type-aware lint, compiler React, build web/PWA/mobile dan CI; tidak aman mengganti major secara otomatis.
2. Untuk Capacitor CLI, npm menyarankan 8.6.3. Selaraskan matriks Capacitor dan lakukan QA Android/iOS sebelum perubahan versi; runtime plugin yang ada dipertahankan.
3. Jangan gunakan `npm audit fix --force`. Tidak dibuat override transitive spekulatif karena versi tinypool/mocker/formatter dibundel/diikat oleh tooling.
4. Prasyarat keamanan proses: jangan mengekspos dev server, browser mock interceptor atau open-editor middleware ke jaringan tidak tepercaya; jangan menjalankan tooling dengan input konfigurasi/prototype yang dipengaruhi pengguna bisnis. Tidak ada perubahan firewall atau layanan operasional yang dilakukan.
5. Severity transitive tetap dilaporkan. Omit-dev nol tidak berarti semua advisory tidak dapat dieksploitasi pada workstation/CI.

## Advisory yang ditinjau

- [Vitest: Code injection via unauthenticated manual mock registration](https://github.com/advisories/GHSA-qxg6-89mg-rqv8) — range paket terdampak `>=2.1.0-beta.7 <4.1.12`.
- [Vitest: Windows backslash traversal bypasses the @vitest/mocker redirect allowlist fix](https://github.com/advisories/GHSA-xp26-3454-mjgp) — range paket terdampak `>=4.1.11 <4.1.12`.
- [Glob: AbortSignal cancellation bypass allows post-timeout filesystem traversal](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) — range paket terdampak `>=9.0.0 <=14.0.1`.
- [minimatch has potential denial of service via globparts amplification](https://github.com/advisories/GHSA-g3hv-75wg-m249) — range paket terdampak `>=7.0.0 <11.0.1`.
- [Tinypool: Prototype Pollution gadget in worker options leads to Remote Code Execution](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3) — range paket terdampak `<=2.1.0`.
- [Tinypool: Prototype Pollution Gadget to RCE in run() options](https://github.com/advisories/GHSA-85c8-ppgw-ccpr) — range paket terdampak `<2.1.2`.
- [uuid: Missing buffer bounds check in v3/v5/v6 when buf is provided](https://github.com/advisories/GHSA-w5hq-g745-h8pq) — range paket terdampak `<11.1.1`.
- [launch-editor: escapeCmdArgs() omits % escaping on Windows](https://github.com/advisories/GHSA-698v-4r3x-3vcv) — range paket terdampak `<=1.0.0`.
- [launch-editor: Editor CLI flag misinterpretation causing arbitrary command execution for some editors](https://github.com/advisories/GHSA-r825-w8mm-5pxw) — range paket terdampak `<=1.0.0`.
- [launch-editor: `fs.existsSync()` existence check can be bypassed on Windows](https://github.com/advisories/GHSA-587h-7wmj-h5pm) — range paket terdampak `<=1.0.0`.
- [Vite: Cross origin script execution through Vite custom middleware](https://github.com/advisories/GHSA-9jrq-w75r-8gcw) — range paket terdampak `<=1.0.0`.
- [Vite: Files outside `server.fs.allow` could be served when project paths match system paths on non-Windows machine](https://github.com/advisories/GHSA-rq7h-c2jc-7f22) — range paket terdampak `<=1.0.0`.
- [Vite: First 4 bytes of files outside of `server.fs` setting is exposed by `?vite-wasm-instance`](https://github.com/advisories/GHSA-vfpm-58rq-9qcg) — range paket terdampak `>=0.2.8 <=1.0.0`.

## Verifikasi regression closure — 26 November 2026

Audit ulang tersimpan di `output/regression-closure/audit-production.json` dan `audit-full.json`. Production-only tetap **0 vulnerability**; keseluruhan tetap **13 affected-package records (10 moderate, 3 critical)**. `package.json` dan lockfile tidak diubah pada tahap closure. Tidak ada major upgrade, override atau audit fix force.

Tiga critical record adalah `tinypool`, `oxfmt` dan `vite-plus`; ketiganya berada pada rantai development tooling yang sama, bukan tiga RCE independen. `npm explain tinypool` merekam jalur aktual Vite+ → oxfmt → tinypool. Aplikasi PHP, bundle frontend dan source worker aplikasi tidak mengimpor tinypool sebagai runtime bisnis.

Dua advisory root ditinjau ulang dari [worker-options gadget](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3) dan [run-options gadget](https://github.com/advisories/GHSA-85c8-ppgw-ccpr). Keduanya memerlukan prototype pollution atau kontrol options dalam proses tooling; yang pertama dapat menginjeksi konfigurasi worker, sedangkan yang kedua memerlukan options object yang lookup filename-nya terpengaruh prototype. Kondisi itu dapat menyebabkan eksekusi kode dengan hak workstation/CI. Tidak dilakukan exploit terhadap lingkungan operasional.

Penilaian exposure: **development/CI exposed to vulnerable code; eksploitabilitas melalui input HTTP bisnis tidak terbukti pada source yang ditinjau**. Konfigurasi mobile browser test mengikat loopback; CI memakai checkout PR dan build/test lokal sehingga kode PR tetap merupakan trust boundary. Hasil ini bukan sertifikasi firewall/deployment dan tidak membuktikan tidak ada prototype-pollution primitive dalam semua dependency.

Risiko tetap dicatat, bukan dianggap diperbaiki oleh production-only audit. Migrasi Vite+ terencana dan validasi ulang toolchain tetap tindak lanjut terpisah sesuai batas tugas. Jangan menjalankan job PR tidak tepercaya dengan credential deployment/signing, dan jangan mengekspos development/test server ke jaringan tidak tepercaya. Tidak ada konfigurasi layanan atau deployment yang diubah.
