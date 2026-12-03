# Deploy Retail Pickup di Proxmox VE

Panduan ini memakai satu VM Ubuntu Server 26.04 LTS dengan Nginx, PHP-FPM 8.5,
MySQL 8.4, Node.js 24 LTS, dan systemd. Web Inertia dan PWA berbagi satu origin.
Worker Laravel dan worker browser JNE berjalan sebagai layanan terpisah di VM.

**Mulai di staging dengan data uji.** Status V1 di [README](../README.md) masih
menunggu persetujuan rilis dan aktivasi pilot. Untuk cutover operasional, tutup
blocker di [UAT readiness](jne-reconciliation/uat-readiness.md) dan verifikasi
[kesiapan worker Linux](technical-audit/it-control-center.md#10-linux-activation--release-blockers).

## 1. Buat VM di Proxmox

1. Unggah ISO Ubuntu Server 26.04 LTS ke storage ISO, lalu pilih **Create VM**.
   Gunakan 4 vCPU, 8 GiB RAM, dan disk SSD 80 GiB sebagai titik awal untuk web,
   database, dan worker dengan konkurensi rendah. Ukur ulang saat menambah worker.
2. Gunakan NIC VirtIO pada bridge atau VLAN aplikasi, misalnya `vmbr0`. Pilih
   model CPU yang mendukung image Ubuntu yang dipakai. Untuk image `amd64v3`,
   pastikan setiap node tujuan migrasi mendukung model CPU yang sama. CPU `host`
   dapat dipakai pada satu node dengan CPU yang kompatibel.
3. Instal Ubuntu, buat akun deploy dengan akses `sudo` dan SSH key, lalu tetapkan
   IP tetap atau reservasi DHCP. Arahkan DNS aplikasi ke IP VM. Ganti
   `retail.example.com` di semua contoh dengan domain tersebut.
4. Aktifkan **VM → Options → QEMU Guest Agent** dan **Start at boot**. Batasi SSH
   ke jaringan admin dan HTTPS ke jaringan pengguna atau ingress yang disetujui.
   Gunakan port 80 untuk redirect atau ACME sesuai rancangan jaringan. Pertahankan
   MySQL di loopback dan akses manajemen Proxmox di jaringan admin.

Referensi [Proxmox VE Administration Guide](https://pve.proxmox.com/pve-docs/pve-admin-guide.pdf)
dan [catatan rilis Ubuntu 26.04 LTS](https://documentation.ubuntu.com/release-notes/26.04/).

## 2. Siapkan runtime di dalam VM

Jalankan perintah Linux berikut sebagai akun deploy dengan `sudo`.

```bash
sudo apt update
sudo apt install nginx mysql-server git curl ca-certificates unzip xz-utils composer \
  qemu-guest-agent php8.5-cli php8.5-fpm php8.5-mysql php8.5-mbstring \
  php8.5-xml php8.5-curl php8.5-zip php8.5-intl php8.5-gd
sudo systemctl enable --now nginx mysql php8.5-fpm
sudo systemctl start qemu-guest-agent
timedatectl status
/usr/bin/php8.5 -v
/usr/bin/php8.5 -r 'exit(extension_loaded("pcntl") ? 0 : 1);'
composer --version
mysql --version
```

Gunakan Node.js 24 LTS dari rilis resmi karena paket `nodejs` bawaan Ubuntu 26.04
berada pada major 22. Contoh berikut memasang rilis Linux x64 yang checksum-nya
tercantum pada pengumuman rilis. Saat mengganti versi, perbarui versi dan checksum
bersama-sama.

```bash
node_version=v24.23.0
node_archive="node-${node_version}-linux-x64.tar.xz"
(
  set -e
  cd "$(mktemp -d)"
  curl -fSLO "https://nodejs.org/dist/${node_version}/${node_archive}"
  printf '%s  %s\n' '2fc22187ff0f84142061112bb34fa8e1f5161172f0735b8aa98ba45917fa2369' "$node_archive" | sha256sum -c -
  sudo install -d -m 0755 /opt/node24
  sudo tar -xJf "$node_archive" --strip-components=1 --no-same-owner -C /opt/node24
)
export PATH="/opt/node24/bin:$PATH"
node --version
npm --version
```

Referensi [paket Node.js Ubuntu](https://packages.ubuntu.com/resolute/nodejs) dan
[rilis Node.js 24.23.0](https://nodejs.org/en/blog/release/v24.23.0#shasums).

## 3. Ambil commit dan siapkan database

Commit aplikasi yang dirujuk panduan ini adalah
`e072af777d839b50ef8d1de79b5245bf14457a73`. Jika ref yang memuat commit sudah
tersedia di GitHub, gunakan clone HTTPS dengan kredensial baca yang sesuai.

```bash
sudo install -d -m 0755 -o "$USER" /srv/dust
git clone https://github.com/ifxxca/dust.git /srv/dust
cd /srv/dust
git checkout --detach e072af777d839b50ef8d1de79b5245bf14457a73
git rev-parse HEAD
```

Untuk commit yang masih lokal, buat bundle dari branch tersebut di checkout
pengembang, salin bundle ke VM melalui SSH, lalu ganti perintah `git clone`
dengan `git clone /path/ke/dust.bundle /srv/dust`. Lanjutkan checkout SHA yang sama.
Untuk update dari bundle baru, ambil ref dengan
`git fetch /path/ke/dust-baru.bundle refs/heads/codex/jne-reconciliation`.

```bash
git bundle create dust.bundle refs/heads/codex/jne-reconciliation
```

Untuk instalasi baru, buka `sudo mysql` dan buat database serta akun aplikasi.
Isi password dengan nilai unik dari pengelola secret. Hak akses dibatasi ke
skema aplikasi dan mencakup operasi DDL yang diperlukan migration.

```sql
CREATE DATABASE dust CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'dust'@'127.0.0.1' IDENTIFIED BY '<PASSWORD_DATABASE>';
GRANT ALL PRIVILEGES ON dust.* TO 'dust'@'127.0.0.1';
```

Untuk pindah dari server lama, restore dump MySQL dan salin `storage/app` serta
direktori privat lain yang dikonfigurasi. Gunakan `APP_KEY` lama untuk membaca
data terenkripsi. Jika sumber masih SQLite, konversi data dan uji hasilnya di
staging sebelum menjadwalkan cutover ke MySQL.

## 4. Konfigurasi Laravel dan build aset

Untuk VM baru, salin konfigurasi contoh dan batasi aksesnya. Akun deploy memiliki
source. PHP-FPM, queue, scheduler, dan worker JNE memakai `www-data` agar izin
penyimpanan dan telemetri lokal konsisten. Beri akses tulis runtime pada
`storage` dan `bootstrap/cache`.

```bash
cd /srv/dust
install -m 0600 .env.example .env
sudo chgrp www-data .env
chmod 0640 .env
sudo chown -R "$USER":www-data storage bootstrap/cache
sudo chmod -R u+rwX,g+rwX,o-rwx storage bootstrap/cache
sudo find storage bootstrap/cache -type d -exec chmod g+s {} +
```

Edit `.env` dan isi nilai koneksi. Gunakan domain serta sertifikat staging
apabila menyiapkan lingkungan staging.

```dotenv
APP_ENV=production
APP_DEBUG=false
APP_URL=https://retail.example.com
INERTIA_SSR=false
LOG_STACK=daily
LOG_LEVEL=info
DB_CONNECTION=mysql
DB_HOST=127.0.0.1
DB_PORT=3306
DB_DATABASE=dust
DB_USERNAME=dust
DB_PASSWORD="<PASSWORD_DATABASE>"
SESSION_DRIVER=database
SESSION_SECURE_COOKIE=true
CACHE_STORE=database
QUEUE_CONNECTION=database
DB_QUEUE=default
DB_QUEUE_RETRY_AFTER=120
FILESYSTEM_DISK=local
PICKUP_TIMEZONE=Asia/Jakarta
PICKUP_GENERATION_POLICY=
PICKUP_ALLOW_INCOMPLETE_CUSTOMER=false
PICKUP_AUTOMATION_ENABLED=false
PICKUP_AWB_SEND_ENABLED=false
PICKUP_RECEIPT_CHANNEL=
PICKUP_PDF_NODE_BINARY=/opt/node24/bin/node
MAIL_MAILER=log
MOBILE_PUSH_ENABLED=false
CASHLESS_ENTRY_ENABLED=false
CASHLESS_REPORT_CONFIRMATION_ENABLED=false
JNE_APEX_POOL_ENABLED=false
JNE_REPORT_AUTOMATIC_RETRY_ENABLED=false
TELESCOPE_ENABLED=false
```

Jalankan dari `/srv/dust`. Untuk database baru dengan `APP_KEY` kosong, jalankan
`php artisan key:generate --force --no-interaction` sesudah Composer install.
Pada migrasi server, isi key lama sebelum menjalankan perintah produksi.

```bash
composer install --no-dev --prefer-dist --optimize-autoloader --no-interaction
composer check-platform-reqs --no-dev
```

Setelah `APP_KEY` terisi dan database target terverifikasi, jalankan langkah ini.

```bash
sudo -u www-data /usr/bin/php8.5 artisan migrate --force --no-interaction
export PATH="/opt/node24/bin:$PATH"
npm ci
npm run build
test -s public/build/manifest.json && test -s public/retail/sw.js
sudo -u www-data /usr/bin/php8.5 artisan config:cache --no-interaction
sudo -u www-data /usr/bin/php8.5 artisan view:cache --no-interaction
```

Untuk instalasi baru, buat akun Admin melalui prompt password tersembunyi.
Ganti alamat contoh dengan akun tim. Saat restore, gunakan akun yang sudah ada.

```bash
sudo -u www-data /usr/bin/php8.5 artisan app:create-operational-admin admin@example.com --name='Admin Retail'
```

Build di atas menyiapkan web dan PWA di `/m`. Build APK mengikuti petunjuk
[Android](../README.md#aplikasi-android). Arahkan build Android ke origin HTTPS
yang sama. Referensi [Laravel Deployment](https://laravel.com/docs/13.x/deployment)
dan [Inertia SSR](https://inertiajs.com/docs/v3/advanced/server-side-rendering).

### Pickup manual dengan kontak customer kosong

Konfigurasi contoh mewajibkan kolom kontak customer terisi. Jika VM perlu
mengikuti konfigurasi lokal yang mengizinkan pickup manual untuk customer
aktif tanpa kontak, ubah baris ini di `/srv/dust/.env`.

```dotenv
PICKUP_ALLOW_INCOMPLETE_CUSTOMER=true
```

Alamat pickup dan status customer aktif tetap diperiksa. Generator jadwal
regular tetap melewati customer tanpa kontak.

Terapkan dan periksa nilai efektif Laravel di VM.

```bash
cd /srv/dust
sudo -u www-data /usr/bin/php8.5 artisan config:cache --no-interaction
sudo systemctl reload php8.5-fpm
sudo -u www-data /usr/bin/php8.5 artisan config:show pickup.allow_incomplete_customer --no-interaction
```

Pada aplikasi mobile, pesan **Input tetap disimpan** merujuk ke draf pada
perangkat. Periksa hasil dengan draf yang sama, lalu kirim ulang setelah
konfigurasi efektif bernilai `true` jika pickup belum tercatat.

## 5. Konfigurasi HTTPS dan Nginx

Siapkan sertifikat untuk domain aplikasi. Untuk domain publik dengan akses ACME,
instal `certbot` dan `python3-certbot-nginx`, lalu gunakan
`sudo certbot certonly --nginx -d retail.example.com` setelah mengaktifkan vhost
HTTP sementara dengan `server_name` domain tersebut. Untuk jaringan privat,
gunakan sertifikat dari CA organisasi dan distribusikan trust ke klien. Sesuaikan
path sertifikat pada konfigurasi di bawah. Referensi
[panduan Certbot](https://eff-certbot.readthedocs.io/en/stable/using.html#nginx).

Di `/etc/php/8.5/fpm/conf.d/99-dust.ini`, gunakan batas yang menampung CSV 20 MiB
dan overhead multipart.

```ini
upload_max_filesize = 25M
post_max_size = 32M
```

Simpan vhost di `/etc/nginx/sites-available/dust`. Ganti vhost HTTP sementara
setelah sertifikat tersedia. Root web mengarah ke `public/`. Laravel melayani
`/m` dan `/m/sw.js`, sedangkan berkas hasil build tersedia di `/build/` dan
`/retail/`. Blok `/api/internal/` mengizinkan koneksi lokal untuk worker JNE.

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name retail.example.com;
    return 301 https://retail.example.com$request_uri;
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name retail.example.com;
    ssl_certificate /etc/letsencrypt/live/retail.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/retail.example.com/privkey.pem;
    root /srv/dust/public;
    index index.php;
    client_max_body_size 32m;
    add_header X-Content-Type-Options nosniff always;

    location /api/internal/ {
        allow 127.0.0.1;
        allow ::1;
        deny all;
        try_files $uri /index.php?$query_string;
    }

    location / {
        try_files $uri $uri/ /index.php?$query_string;
    }

    location = /index.php {
        internal;
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME $realpath_root/index.php;
        fastcgi_param HTTP_AUTHORIZATION $http_authorization;
        fastcgi_pass unix:/run/php/php8.5-fpm.sock;
        fastcgi_hide_header X-Powered-By;
    }

    location ~ \.php(?:/|$) { return 404; }
    location ~ /\.(?!well-known/) { deny all; }
}
```

Aktifkan site melalui symlink `/etc/nginx/sites-enabled/dust` ke file tersebut.
Gunakan symlink yang sudah ada bila vhost HTTP sementara memakai nama yang sama.
Validasi konfigurasi sebelum reload.

```bash
sudo /usr/sbin/php-fpm8.5 -t
sudo nginx -t
sudo systemctl reload php8.5-fpm nginx
```

Jika memakai Certbot, buat hook executable
`/etc/letsencrypt/renewal-hooks/deploy/dust-nginx` dengan isi berikut. Cek timer
dengan `systemctl list-timers certbot.timer` dan uji pembaruan dengan
`sudo certbot renew --dry-run --run-deploy-hooks`.

```sh
#!/bin/sh
systemctl reload nginx
```

## 6. Jalankan queue dan scheduler

Simpan `/etc/systemd/system/dust-queue@.service`. Template ini menjalankan satu
proses per queue sehingga antrean dokumen dan pengiriman memiliki kapasitas
terpisah. `Restart=always` juga menghidupkan kembali worker setelah recycle.

```ini
[Unit]
Description=Retail Pickup Laravel queue (%i)
After=network-online.target mysql.service

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=/srv/dust
Environment=PLAYWRIGHT_BROWSERS_PATH=/opt/dust-playwright
ExecStart=/usr/bin/php8.5 artisan queue:work database --queue=%i --sleep=3 --tries=1 --timeout=75 --memory=256 --max-jobs=100 --max-time=3600 --no-interaction
Restart=always
RestartSec=5
KillMode=mixed
TimeoutStopSec=90

[Install]
WantedBy=multi-user.target
```

Timeout job terpanjang saat ini 75 detik. Contoh `DB_QUEUE_RETRY_AFTER=120`
memberi jarak terhadap timeout dan waktu penghentian systemd. Uji penghentian
dan pengambilan ulang job dengan fixture Linux sebelum aktivasi. Lease worker
JNE mengikuti konfigurasi terpisah di bagian berikut. Referensi
[Laravel Queues](https://laravel.com/docs/13.x/queues#job-expirations-and-timeouts).

Simpan `/etc/systemd/system/dust-scheduler.service` dan
`/etc/systemd/system/dust-scheduler.timer` sesuai urutan berikut.

```ini
[Unit]
Description=Retail Pickup Laravel scheduler
After=mysql.service

[Service]
Type=oneshot
User=www-data
Group=www-data
WorkingDirectory=/srv/dust
ExecStart=/usr/bin/php8.5 artisan schedule:run --no-interaction
```

```ini
[Unit]
Description=Run Retail Pickup scheduler every minute

[Timer]
OnCalendar=*-*-* *:*:00
AccuracySec=1s
Unit=dust-scheduler.service

[Install]
WantedBy=timers.target
```

Aktifkan satu scheduler saja. Saat menggunakan salinan database operasional,
tinjau backlog dan profil JNE aktif sebelum memulai queue atau timer. Job yang
sudah ada dapat diproses begitu layanan dimulai. Jika antrean dokumen akan
dipakai, selesaikan instalasi Chromium pada bagian 7 sebelum memulai queue.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now dust-queue@{default,reconciliation,documents,deliveries,mobile-push}.service
sudo systemctl enable --now dust-scheduler.timer
```

Referensi [Laravel Task Scheduling](https://laravel.com/docs/13.x/scheduling#running-the-scheduler).

## 7. Siapkan Chromium dan layanan JNE jika diperlukan

Chromium juga dipakai oleh queue `documents` untuk merender PDF manifest.
Lakukan instalasi berikut sebelum menguji pembuatan PDF atau memulai worker JNE.

```bash
cd /srv/dust/workers/jne-report
export PATH="/opt/node24/bin:$PATH"
npm ci --omit=dev
sudo /opt/node24/bin/node node_modules/playwright/cli.js install-deps chromium
sudo install -d -m 0755 -o www-data -g www-data /opt/dust-playwright
sudo -u www-data env PLAYWRIGHT_BROWSERS_PATH=/opt/dust-playwright \
  /opt/node24/bin/node node_modules/playwright/cli.js install chromium
```

Referensi [Playwright Browser Installation](https://playwright.dev/docs/browsers).

Untuk aktivasi JNE yang sudah disetujui, siapkan file sesuai
[contoh worker](../workers/jne-report/.env.example). Salin ke `/etc/dust/jne.env`
untuk APEX dan gunakan `/etc/dust/hybrid.env` untuk kredensial Hybrid. Buat
direktori dan file dengan kepemilikan `root:www-data`, mode `0750` untuk folder
dan `0640` untuk file. Sunting dengan `sudoedit` atau pengelola secret.

- Cocokkan `JNE_REPORT_WORKER_TOKEN` dan `JNE_REPORT_WORKER_ID` pada file worker
  dan `.env` Laravel. Gunakan token acak minimal 32 karakter. Browser login,
  password, dan setting formulir mengikuti kontrak sumber yang sudah diperiksa.
- Set `RETAIL_OPERATIONS_URL=https://retail.example.com` tanpa `/api`. Di VM,
  petakan domain tersebut ke `127.0.0.1` lewat `/etc/hosts` agar request worker
  melewati pembatasan loopback Nginx sambil tetap memverifikasi TLS. Untuk CA
  organisasi, tambahkan `NODE_EXTRA_CA_CERTS` dengan path CA tepercaya di unit.
- Pakai `JNE_WORKER_DATA_DIR=/srv/dust/storage/app/private/jne-worker` dan, bila
  Hybrid aktif, `HYBRID_OUTPUT_DIR=/srv/dust/storage/app/private/jne-worker/hybrid`.
  `storage/app/private` juga berisi CSV laporan dan dokumen yang perlu dicadangkan.
- Untuk APEX, set `JNE_APEX_POOL_ENABLED=true` dan samakan `JNE_APEX_CONCURRENCY`
  di Laravel dan worker. Mulai dengan satu slot di staging dan ukur kapasitas.
  Pertahankan `JNE_REPORT_LEASE_SECONDS=300` sebagai titik awal sesuai template
  proyek. Verifikasi heartbeat, lease, dan recovery pada fixture sebelum live.
- Atur profil Hybrid sesuai akun dan sumber berizin. Saat cashless dipakai,
  sinkronkan `CASHLESS_ENTRY_ENABLED` dan `CASHLESS_PER_USER_ACCOUNTS` pada Laravel
  dan konfigurasi Hybrid. Uji dengan fixture sebelum mengaktifkan akun operasional.

Simpan `/etc/systemd/system/dust-apex.service` memakai konfigurasi ini. Untuk
`dust-hybrid.service`, ganti `Description` dan gunakan baris `ExecStart` Hybrid
di bawah. Jalankan satu pool APEX dan satu layanan Hybrid sesuai sumber yang
dipakai. Hindari menjalankan launcher Windows atau `npm start` bersamaan dengan
pool atas antrean yang sama.

```ini
[Unit]
Description=Retail Pickup APEX pool
After=network-online.target nginx.service php8.5-fpm.service
Wants=network-online.target

[Service]
Type=simple
User=www-data
Group=www-data
WorkingDirectory=/srv/dust/workers/jne-report
Environment=PLAYWRIGHT_BROWSERS_PATH=/opt/dust-playwright
ExecStart=/opt/node24/bin/node --env-file=/etc/dust/jne.env src/apex-pool.mjs
Restart=always
RestartSec=10
KillMode=mixed
TimeoutStopSec=90
UMask=0077

[Install]
WantedBy=multi-user.target
```

```ini
ExecStart=/opt/node24/bin/node --env-file=/etc/dust/jne.env --env-file=/etc/dust/hybrid.env src/hybrid-cli.mjs --serve
```

Setelah menyimpan konfigurasi, rebuild cache Laravel, reload PHP-FPM, dan
restart queue. Jalankan `sudo systemctl daemon-reload` kemudian aktifkan hanya
unit JNE yang diperlukan dengan `sudo systemctl enable --now dust-apex.service`
atau `sudo systemctl enable --now dust-hybrid.service`. Lihat
[Runbook JNE](../workers/jne-report/README.md) untuk kontrak, format tanggal,
dan recovery job.

## 8. Verifikasi dari VM dan perangkat pengguna

```bash
cd /srv/dust
sudo -u www-data /usr/bin/php8.5 artisan migrate:status --no-interaction
sudo -u www-data /usr/bin/php8.5 artisan schedule:list --no-interaction
sudo -u www-data /usr/bin/php8.5 artisan queue:failed --no-interaction
systemctl list-timers dust-scheduler.timer
systemctl is-active dust-queue@{default,reconciliation,documents,deliveries,mobile-push}.service
sudo journalctl -u dust-scheduler.service -u dust-queue@default.service -n 50 --no-pager
curl -fsS --resolve retail.example.com:443:127.0.0.1 https://retail.example.com/up
curl -fsSI --resolve retail.example.com:443:127.0.0.1 https://retail.example.com/m
curl -fsSI --resolve retail.example.com:443:127.0.0.1 https://retail.example.com/m/sw.js
```

- Dari perangkat pengguna, buka login dan `/m` melalui HTTPS. Pastikan aset
  termuat, login berhasil, dan pemindai mendapat akses kamera. Untuk instalasi
  Android, uji login dan submit fixture dari build yang memakai origin ini.
- Pada staging, uji satu job hingga selesai pada setiap queue yang dipakai. Cek
  hasil rekonsiliasi dan unduhan PDF/XLSX serta delivery ke penerima uji bila
  delivery diaktifkan. `/up` memeriksa boot Laravel. Status migration dan alur
  fixture memeriksa koneksi database serta pemrosesan job.
- Dari luar VM, pastikan POST ke `/api/internal/report-jobs/claim` mendapat 403.
  Dari VM, pastikan request tanpa token ditolak aplikasi. Untuk pengujian JNE
  berizin, pantau `journalctl -u dust-apex.service -u dust-hybrid.service` dan IT
  Control Center. Validasi claim, CSV privat, import, dan rekonsiliasi dengan
  fixture. Cocokkan heartbeat dengan proses systemd dan uji pemulihan lease.

## 9. Backup, update, dan rollback

Jadwalkan backup VM di Proxmox dan simpan salinan di storage backup terpisah.
Sebelum migration atau cutover, catat SHA aktif, hentikan scheduler dan worker
setelah job aktif selesai, dan pakai maintenance mode agar backup database dan
berkas privat berasal dari titik yang sama. Sertakan konfigurasi Nginx, unit
systemd, `.env` dengan `APP_KEY`, `/etc/dust`, dan path privat eksternal bila ada.
Perlakukan backup sebagai data rahasia dan uji restore di VM terisolasi.

Contoh backup lokal awal saat penulisan aplikasi telah berhenti.

```bash
backup_dir=$(sudo mktemp -d /var/backups/dust.XXXXXXXX)
sudo mysqldump --single-transaction --no-tablespaces --set-gtid-purged=OFF \
  --result-file="$backup_dir/dust.sql" dust
sudo tar -czf "$backup_dir/app-files.tar.gz" -C /srv/dust .env storage/app
sudo test -s "$backup_dir/dust.sql" && sudo test -s "$backup_dir/app-files.tar.gz"
```

Referensi [Proxmox Backup and Restore](https://pve.proxmox.com/pve-docs/pve-admin-guide.pdf)
dan [MySQL mysqldump](https://dev.mysql.com/doc/refman/8.4/en/mysqldump.html).

**Update dengan maintenance window.** Masuk ke `/srv/dust`, pastikan pohon source
bersih, lalu fetch ref yang memuat SHA baru sebelum memulai downtime. Catat unit
yang aktif. Jeda aplikasi dengan `sudo -u www-data /usr/bin/php8.5 artisan down
--no-interaction`. Hentikan timer, tunggu `dust-scheduler.service` dan job aktif
selesai, lalu hentikan queue dan layanan JNE yang aktif. Ambil backup seperti di
atas. Checkout SHA baru secara detached, jalankan `config:clear`, ulangi Composer
install, migration dan build pada bagian 4, lalu rebuild cache. Jika lockfile
worker berubah, ulangi instalasi Chromium pada bagian 7 sebelum memulai queue
dokumen. Reload PHP-FPM, jalankan `php artisan up --no-interaction` sebagai
`www-data`, lalu cek `/up`, login, dan PWA. Nyalakan kembali unit yang semula
aktif setelah verifikasi web dan lakukan pemeriksaan queue serta scheduler.

**Rollback.** Saat skema dan data masih kompatibel, ulangi prosedur maintenance
dengan SHA sebelumnya, pasang dependency dari lockfile commit itu, build aset,
dan render ulang cache. Jika migration telah mengubah data atau skema secara
inkompatibel, pulihkan database dan berkas privat dari titik backup yang sama
ke VM terisolasi. Rekonsiliasi transaksi setelah titik backup sebelum cutover.
Uji login, PWA, dan job fixture sebelum membuka kembali layanan. Sebagian
migration proyek bersifat forward-only, sehingga pemulihan membutuhkan backup
yang telah diuji atau perbaikan skema ke depan.
