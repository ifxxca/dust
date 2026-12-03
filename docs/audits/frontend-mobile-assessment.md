# Assessment frontend mobile

Tanggal: 26 November 2026. Lingkup: 20 komponen TSX non-test pada `resources/mobile/src` (seluruhnya tercatat per file dalam inventaris). Assessment ini bukan sertifikasi perangkat fisik.

Komposisi native dipertahankan: safe-area shell dan bottom navigation, mode task, OS back, Camera/gallery, barcode scanner, sentuhan, draft offline, retry upload dan private proof. CSS mobile memakai fondasi token aplikasi, tetapi permukaan kamera dan kontrol perangkat mempertahankan kebutuhan native. Tidak dilakukan pemaksaan Sheet/Dialog desktop ke alur kamera.

Perubahan mobile pada tahap ini hanya memperbaiki import type dan redundant await dalam pengujian build. Tidak ada perubahan plugin, permission, kontrak payload, scanner, haptics, storage atau lifecycle native. Sebanyak 326 test pada 20 file lulus (`output/frontend-standardization/final-mobile-tests.log`).

Exception AST untuk kontrol native dibatasi ke nama file yang sudah direview: app, cashless-alerts-panel, cashless-handover-panel, execution-panel, photo-gallery, proof-panel dan workspace-ui. Exception warna untuk komposisi native dibatasi ke 20 nama file inventaris existing; file baru tidak otomatis mendapat exception. Rincian alasan executable berada di `resources/js/lib/ui-compliance.ts`.

## QA perangkat fisik yang masih diperlukan

| Area          | Verifikasi perangkat                                                                          |
| ------------- | --------------------------------------------------------------------------------------------- |
| Kamera        | Permission pertama, ditolak dan diberikan ulang; rotasi, autofocus, flash, capture dan cancel |
| Scanner       | Barcode aktual, cahaya rendah, duplicate scan, latensi dan haptic/audio                       |
| Galeri/proof  | Pilih foto, preview, hapus, kembali, upload retry dan pembersihan cache privat                |
| Offline       | Putus jaringan, restart aplikasi, pemulihan draft, reconnect dan pencegahan submission ganda  |
| Navigasi      | Tombol back Android, keyboard virtual, safe area, task/handover re-entry                      |
| Aksesibilitas | TalkBack, label, focus, ukuran sentuhan, font scaling, kontras pada perangkat                 |
| Release       | Build signed pada versi Android yang didukung, plugin permission dan notifikasi/background    |

Tidak ada klaim bahwa responsive browser testing membuktikan perilaku perangkat native. Status mobile: assessment sumber dan regression otomatis selesai; QA fisik masih terbuka.
