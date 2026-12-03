import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
const require = createRequire(path.resolve('workers/jne-report/package.json'));
const { chromium } = require('playwright');
const base = 'http://127.0.0.1:8046';
const output = path.resolve(
    process.env.RECONCILIATION_QA_OUTPUT ||
        'output/reconciliation-workspace-20261113',
);
const ids = JSON.parse(
    await fs.readFile(process.env.RECONCILIATION_QA_IDS, 'utf8'),
);
const task = ids.workspace_task;
assert(Number.isInteger(task) && task > 0);
const database = process.env.RECONCILIATION_QA_IDS.replace(/\.ids\.json$/, '');
assert(
    database.endsWith('.sqlite') &&
        path.resolve(database).startsWith(output + path.sep),
);
const server = spawn(
    'php',
    [
        '-d',
        'extension=pdo_sqlite',
        '-d',
        'extension=sqlite3',
        '-S',
        '127.0.0.1:8046',
        path.resolve(
            'vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php',
        ),
    ],
    {
        cwd: path.resolve('public'),
        windowsHide: true,
        stdio: 'ignore',
        env: {
            ...process.env,
            APP_ENV: 'testing',
            APP_URL: base,
            DB_CONNECTION: 'sqlite',
            DB_DATABASE: database,
            DB_URL: '',
            SESSION_DRIVER: 'file',
            SESSION_COOKIE: 'reconciliation_workspace_qa',
            SESSION_DOMAIN: '127.0.0.1',
            SESSION_SECURE_COOKIE: 'false',
            CACHE_STORE: 'array',
            MAIL_MAILER: 'array',
            PICKUP_AUTOMATION_ENABLED: 'false',
            PICKUP_AWB_SEND_ENABLED: 'false',
            JNE_EVIDENCE_POLICIES_ENABLED: 'true',
            JNE_CATEGORY_RECONCILIATION_ENABLED: 'true',
            JNE_CATEGORY_MARKERS_ENABLED: 'false',
            CONTROL_CENTER_ENABLED: 'false',
            CASHLESS_HANDOVER_LOCK_ENABLED: 'false',
        },
    },
);
let listening = false;
for (let attempt = 0; attempt < 50; attempt++) {
    try {
        const response = await fetch(base + '/login');
        if (response.ok) {
            listening = true;
            break;
        }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
}
if (!listening) {
    server.kill();
    throw new Error('Server SQLite terisolasi tidak dapat dijalankan');
}
const browser = await chromium.launch({ headless: true });
const checks = [];
const errors = [];
const readOnly = process.env.RECONCILIATION_QA_READ_ONLY === '1';
try {
    const page = await browser.newPage({
        viewport: { width: 1440, height: 960 },
        reducedMotion: 'reduce',
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) =>
        new URL(route.request().url()).origin === base
            ? route.continue()
            : route.abort(),
    );
    await page.goto(base + '/login');
    await page.locator('#email').fill('audit-admin_supervisor@example.test');
    await page.locator('#password').fill('password');
    await page.locator('button[type=submit]').click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'));
    const mainUrl =
        base +
        `/rekonsiliasi-resi?date_from=${ids.workspace_date}&date_to=${ids.workspace_date}&per_page=10`;
    await page.goto(mainUrl);
    await page
        .getByRole('heading', { name: 'Rekonsiliasi Paket', exact: true })
        .waitFor();
    assert(
        (await page.locator('table').boundingBox()).y < 560,
        'summary and filters should keep the working table visible',
    );
    assert.equal(
        await page
            .getByRole('region', {
                name: 'Ringkasan rekonsiliasi',
                exact: true,
            })
            .locator('[data-slot=card]')
            .count(),
        5,
    );
    assert(
        await page
            .getByRole('columnheader', { name: 'Status kategori', exact: true })
            .isVisible(),
    );
    assert(
        await page
            .getByRole('columnheader', { name: 'Progress', exact: true })
            .isVisible(),
    );
    assert.equal(
        await page
            .getByRole('region', { name: 'Alokasi AWB global', exact: true })
            .count(),
        0,
    );
    assert.equal(
        await page
            .getByRole('button', { name: 'Validasi pilihan', exact: true })
            .count(),
        0,
    );
    await page.screenshot({
        path: path.join(output, 'desktop-allocation-pool.png'),
        fullPage: false,
    });
    await page.getByRole('button', { name: 'Pool AWB', exact: true }).click();
    await page
        .getByRole('heading', { name: 'Pool AWB', exact: true })
        .waitFor();
    assert(
        await page
            .getByRole('region', { name: 'Alokasi AWB global', exact: true })
            .isVisible(),
    );
    assert(
        await page
            .getByRole('region', {
                name: 'Jumlah sesuai filter tabel',
                exact: true,
            })
            .isVisible(),
    );
    await page.screenshot({
        path: path.join(output, 'desktop-pool-drawer.png'),
        fullPage: false,
    });
    await page
        .locator('summary')
        .filter({ hasText: 'Aturan & status otomatisasi' })
        .click();
    assert(await page.getByText(/Hari operasional 05.00/).isVisible());
    await page.keyboard.press('Escape');
    await page
        .getByRole('heading', { name: 'Pool AWB', exact: true })
        .waitFor({ state: 'detached' });
    assert(
        await page
            .getByRole('button', { name: 'Pool AWB', exact: true })
            .evaluate((button) => button === document.activeElement),
    );
    checks.push(
        'five scoped summary cards, category status and progress are visible; operational rules remain disclosed on demand',
    );
    await page
        .getByRole('button', { name: 'Tindakan lainnya', exact: true })
        .click();
    assert(
        await page
            .getByRole('menuitem', { name: 'Ekspor CSV', exact: true })
            .isVisible(),
    );
    assert(
        await page
            .getByRole('menuitem', { name: /Validasi semua hasil filter/ })
            .isDisabled(),
    );
    await page.keyboard.press('Escape');
    await page
        .getByRole('checkbox', {
            name: 'Pilih semua pickup pada halaman ini',
            exact: true,
        })
        .check();
    assert(
        await page
            .getByRole('button', { name: 'Validasi pilihan', exact: true })
            .isDisabled(),
    );
    assert(
        (
            await page
                .getByRole('link', { name: 'Ekspor pilihan', exact: true })
                .getAttribute('href')
        ).includes('selected_ids'),
    );
    await page
        .getByRole('button', { name: 'Batalkan pilihan', exact: true })
        .click();
    assert.equal(
        await page
            .getByRole('button', { name: 'Validasi pilihan', exact: true })
            .count(),
        0,
    );
    checks.push(
        'export remains accessible and bulk actions follow selection while preserving automation guards',
    );
    await page
        .getByRole('button', { name: 'Filter lainnya', exact: true })
        .click();
    await page
        .getByRole('heading', { name: 'Filter rekonsiliasi', exact: true })
        .waitFor();
    assert(
        await page.getByLabel('Petugas pickup', { exact: true }).isVisible(),
    );
    assert.equal(
        await page
            .getByLabel('Status rekonsiliasi atau pengiriman', { exact: true })
            .count(),
        1,
    );
    await page.keyboard.press('Escape');
    let mainQueries = 0;
    page.on('request', (request) => {
        if (
            new URL(request.url()).pathname === '/rekonsiliasi-resi' &&
            request.method() === 'GET'
        )
            mainQueries++;
    });
    const mainBefore = mainQueries;
    await page
        .getByLabel('Cari customer, kode pickup, atau keterangan', {
            exact: true,
        })
        .pressSequentially('Vanny', { delay: 20 });
    assert.equal(mainQueries, mainBefore);
    await page.getByRole('button', { name: 'Cari', exact: true }).click();
    await page.waitForURL((url) => url.searchParams.get('q') === 'Vanny');
    assert.equal(await page.locator('table tbody tr').count(), 1);
    await page.getByRole('radio', { name: /^Menunggu data/ }).click();
    await page.waitForURL(
        (url) => url.searchParams.get('reconciliation_group') === 'waiting',
    );
    await page
        .getByRole('heading', {
            name: 'Tidak ada rekonsiliasi sesuai filter',
            exact: true,
        })
        .waitFor();
    await page.getByRole('radio', { name: /^Semua/ }).click();
    await page.waitForURL(
        (url) => !url.searchParams.get('reconciliation_group'),
    );
    assert.equal(await page.locator('table tbody tr').count(), 1);
    checks.push(
        'explicit search, status filters and advanced filters remain usable without per-letter queries',
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(mainUrl);
    await page
        .getByRole('heading', { name: 'Rekonsiliasi Paket', exact: true })
        .waitFor();
    assert(
        await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
        ),
    );
    assert(
        (
            await page
                .locator('.reconciliation-workspace article')
                .first()
                .boundingBox()
        ).y < 900,
        'compact mobile summary and filters should keep records accessible',
    );
    await page.screenshot({
        path: path.join(output, 'mobile-working-list.png'),
        fullPage: false,
    });
    await page.getByRole('button', { name: 'Pool AWB', exact: true }).click();
    await page
        .getByRole('heading', { name: 'Pool AWB', exact: true })
        .waitFor();
    assert(
        await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
        ),
    );
    await page.screenshot({
        path: path.join(output, 'mobile-pool-drawer.png'),
        fullPage: false,
    });
    await page.keyboard.press('Escape');
    checks.push(
        '390px list, compact summary cards and pool drawer have no horizontal overflow',
    );
    await page.setViewportSize({ width: 1440, height: 960 });
    const url =
        base +
        `/rekonsiliasi-resi?date_from=${ids.workspace_date}&date_to=${ids.workspace_date}&quick_pickup=${task}&per_page=10`;
    await page.goto(url);
    await page.getByRole('heading', { name: 'Vanny', exact: true }).waitFor();
    await page.getByText('Terkunci otomatis', { exact: true }).waitFor();
    assert.equal(
        await page
            .getByText('Menunggu kelengkapan sumber', { exact: true })
            .count(),
        0,
    );
    assert.equal(
        await page
            .getByRole('button', {
                name: 'Kunci hasil terverifikasi',
                exact: true,
            })
            .count(),
        0,
    );
    checks.push(
        'fully verified records automatically lock without a manual approval action',
    );
    await page.screenshot({
        path: path.join(output, 'desktop-overview.png'),
        fullPage: false,
    });
    await page
        .getByRole('radio', { name: 'AWB perlu tindakan', exact: true })
        .click();
    await page.getByText('0 AWB \u00b7 0 dipilih', { exact: true }).waitFor();
    checks.push('default investigation excludes already verified AWBs');
    await page.getByLabel('Daftar', { exact: true }).selectOption('included');
    await page
        .getByRole('button', { name: 'Terapkan filter', exact: true })
        .click();
    await page.getByText('35 AWB \u00b7 0 dipilih', { exact: true }).waitFor();
    assert(
        await page
            .getByRole('checkbox', { name: 'Pilih halaman ini', exact: true })
            .isDisabled(),
    );
    assert(
        await page
            .getByRole('columnheader', {
                name: 'Pengirim (report)',
                exact: true,
            })
            .isVisible(),
    );
    assert(
        await page
            .getByRole('columnheader', {
                name: 'Penerima (A\u2013Z)',
                exact: true,
            })
            .isVisible(),
    );
    let awbRequests = 0;
    page.on('request', (request) => {
        if (new URL(request.url()).pathname.endsWith('/reconciliation/awbs'))
            awbRequests++;
    });
    const before = awbRequests;
    await page
        .getByLabel('Cari AWB', { exact: true })
        .pressSequentially('NO_SUCH_AWB_FIXTURE', { delay: 15 });
    assert.equal(awbRequests, before, 'typing must not query the server');
    await page.getByRole('button', { name: 'Cari', exact: true }).click();
    await page
        .getByText('Tidak ada AWB sesuai filter.', { exact: true })
        .waitFor();
    await page.getByLabel('Cari AWB', { exact: true }).fill('');
    let releaseLoading;
    const loadingGate = new Promise((resolve) => {
        releaseLoading = resolve;
    });
    await page.route(
        '**/reconciliation/awbs?**',
        async (route) => {
            await loadingGate;
            await route.continue();
        },
        { times: 1 },
    );
    await page
        .getByRole('button', { name: 'Terapkan filter', exact: true })
        .click();
    await page.getByText(/Memuat AWB/).waitFor({ state: 'attached' });
    releaseLoading();
    await page.getByText('35 AWB \u00b7 0 dipilih', { exact: true }).waitFor();
    await page.route(
        '**/reconciliation/awbs?**',
        (route) =>
            route.fulfill({
                status: 503,
                contentType: 'application/json',
                body: JSON.stringify({
                    message: 'Gangguan sumber uji; terapkan ulang filter.',
                }),
            }),
        { times: 1 },
    );
    await page
        .getByRole('button', { name: 'Terapkan filter', exact: true })
        .click();
    await page
        .getByRole('alert')
        .filter({ hasText: 'Gangguan sumber uji' })
        .waitFor();
    assert.equal(await page.getByText(/Memuat AWB/).count(), 0);
    await page
        .getByRole('button', { name: 'Coba muat AWB lagi', exact: true })
        .click();
    await page.getByText('35 AWB \u00b7 0 dipilih', { exact: true }).waitFor();
    checks.push(
        'explicit search, empty, loading, and recoverable error states',
    );
    const awbButton = page.getByRole('button', { name: /^000MANUAL/ }).first();
    const awb = await awbButton.innerText();
    await awbButton.click();
    await page
        .getByRole('heading', { name: 'AWB ' + awb, exact: true })
        .waitFor();
    await page
        .getByRole('heading', { name: 'Ringkasan pengiriman', exact: true })
        .waitFor();
    assert(
        await page.getByText('Penerima', { exact: true }).first().isVisible(),
    );
    assert.equal(
        await page
            .getByRole('heading', { name: 'Riwayat atribusi', exact: true })
            .count(),
        0,
    );
    await page.screenshot({
        path: path.join(output, 'desktop-awb-detail.png'),
        fullPage: false,
    });
    await page.keyboard.press('Escape');
    await awbButton.focus();
    await awbButton.press('Enter');
    await page
        .getByRole('heading', { name: 'Ringkasan pengiriman', exact: true })
        .waitFor();
    await page.keyboard.press('Escape');
    assert(
        await awbButton.evaluate((button) => button === document.activeElement),
    );
    checks.push(
        'AWB opens real shipment details with receiver and status, including keyboard focus recovery',
    );
    await page
        .getByRole('button', { name: 'Bukti pencocokan', exact: true })
        .first()
        .click();
    await page
        .getByRole('heading', { name: 'Bukti sumber', exact: true })
        .waitFor();
    assert(
        await page
            .getByText(/Record #/)
            .first()
            .isVisible(),
    );
    await page.keyboard.press('Escape');
    checks.push(
        'matching evidence and attribution history remain available as a secondary action',
    );
    await page
        .getByRole('radio', { name: 'Riwayat & lock', exact: true })
        .click();
    await page
        .getByRole('button', { name: 'Lihat AWB snapshot', exact: true })
        .click();
    await page.getByText('35 AWB \u00b7 0 dipilih', { exact: true }).waitFor();
    assert(
        await page
            .getByRole('checkbox', { name: /Pilih AWB / })
            .first()
            .isDisabled(),
    );
    checks.push('automatic snapshot is immutable and paginated');
    if (!readOnly) {
        await page
            .getByRole('radio', { name: 'Riwayat & lock', exact: true })
            .click();
        await page
            .getByLabel('Alasan membuka koreksi', { exact: true })
            .fill(
                'Koreksi atribusi berdasarkan bukti report yang sudah ditinjau.',
            );
        await page
            .getByRole('button', { name: 'Buka review resmi', exact: true })
            .click();
        await page
            .getByRole('button', { name: 'Konfirmasi keputusan', exact: true })
            .click();
        await page
            .getByRole('button', { name: 'Buka review resmi', exact: true })
            .waitFor({ state: 'detached' });
        await page
            .getByRole('radio', { name: 'AWB perlu tindakan', exact: true })
            .click();
        await page
            .getByLabel('Daftar', { exact: true })
            .selectOption('included');
        await page
            .getByRole('button', { name: 'Terapkan filter', exact: true })
            .click();
        await page
            .getByText('35 AWB \u00b7 0 dipilih', { exact: true })
            .waitFor();
        await page
            .getByRole('checkbox', { name: /Pilih AWB / })
            .first()
            .check();
        await page
            .getByRole('button', { name: 'Berikutnya', exact: true })
            .click();
        await page
            .getByText('35 AWB \u00b7 1 dipilih', { exact: true })
            .waitFor();
        await page
            .getByRole('checkbox', { name: /Pilih AWB / })
            .first()
            .check();
        await page.getByText('2 AWB dipilih', { exact: true }).waitFor();
        await page
            .getByLabel('Tindakan', { exact: true })
            .selectOption('CONFIRM');
        await page
            .getByLabel('Alasan & referensi bukti', { exact: true })
            .fill('Bukti pada report dan baris sumber telah ditinjau.');
        await page
            .getByRole('button', { name: 'Tinjau pilihan', exact: true })
            .click();
        await page
            .getByRole('heading', { name: 'Tinjau koreksi 2 AWB', exact: true })
            .waitFor();
        await page.screenshot({
            path: path.join(output, 'desktop-preview-correction.png'),
            fullPage: false,
        });
        await page
            .getByRole('button', { name: 'Konfirmasi koreksi', exact: true })
            .click();
        await page.getByText('Terkunci otomatis', { exact: true }).waitFor();
        checks.push(
            'authorized correction across pages resumes reconciliation and automatically relocks',
        );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url);
    await page.getByRole('heading', { name: 'Vanny', exact: true }).waitFor();
    await page.getByText('Terkunci otomatis', { exact: true }).waitFor();
    assert(
        await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
        ),
    );
    await page.screenshot({
        path: path.join(output, 'mobile-overview.png'),
        fullPage: false,
    });
    await page
        .getByRole('combobox', { name: 'Bagian workspace', exact: true })
        .selectOption('awbs');
    await page.getByText('0 AWB \u00b7 0 dipilih', { exact: true }).waitFor();
    await page.getByLabel('Daftar', { exact: true }).selectOption('included');
    await page
        .getByRole('button', { name: 'Terapkan filter', exact: true })
        .click();
    await page.getByText('35 AWB \u00b7 0 dipilih', { exact: true }).waitFor();
    assert(
        await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
        ),
    );
    await page.screenshot({
        path: path.join(output, 'mobile-investigation.png'),
        fullPage: false,
    });
    await page
        .getByRole('button', { name: /^000MANUAL/ })
        .first()
        .click();
    await page
        .getByRole('heading', { name: 'Ringkasan pengiriman', exact: true })
        .waitFor();
    assert(
        await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
        ),
    );
    await page.screenshot({
        path: path.join(output, 'mobile-awb-detail.png'),
        fullPage: false,
    });
    checks.push(
        '390px mobile preserves operational controls and evidence without horizontal overflow',
    );
    // The following response fixtures verify presentation only; database and reconciliation evidence remain unchanged.
    await page.setViewportSize({ width: 1440, height: 960 });
    await page.goto(mainUrl);
    await page
        .getByRole('heading', { name: 'Rekonsiliasi Paket', exact: true })
        .waitFor();
    const count = (expected, confirmed) => ({
        pop: expected,
        received: expected,
        expected,
        confirmed,
        shortfall: expected === null ? null : Math.max(0, expected - confirmed),
        excess: expected === null ? null : Math.max(0, confirmed - expected),
    });
    const scenarios = [
        [
            'Manual kurang',
            count(5, 3),
            count(2, 2),
            count(1, 1),
            'SHORTAGE',
            'PENDING',
        ],
        [
            'Cashless kurang',
            count(3, 3),
            count(4, 2),
            count(1, 1),
            'SHORTAGE',
            'PENDING',
        ],
        [
            'Orion kurang',
            count(3, 3),
            count(2, 2),
            count(4, 1),
            'SHORTAGE',
            'PENDING',
        ],
        [
            'Kategori lebih',
            count(3, 5),
            count(2, 2),
            count(1, 1),
            'EXCESS',
            'PENDING',
        ],
        [
            'Total sama beda kategori',
            count(4, 2),
            count(2, 4),
            count(1, 1),
            'CONFLICT',
            'PENDING',
        ],
        [
            'Target belum sah',
            count(null, 3),
            count(2, 2),
            count(1, 1),
            'UNKNOWN',
            'PENDING',
        ],
        [
            'Cocok menunggu sumber',
            count(3, 3),
            count(2, 2),
            count(1, 1),
            'MATCHED',
            'PENDING',
        ],
        [
            'Cocok terkunci',
            count(3, 3),
            count(2, 2),
            count(1, 1),
            'MATCHED',
            'LOCKED',
        ],
    ];
    await page.route('**/rekonsiliasi-resi?**', async (route) => {
        if (!route.request().headers()['x-inertia']) return route.continue();
        const response = await route.fetch();
        const payload = await response.json();
        const monitor = payload.props.automation;
        assert(
            monitor?.rows?.data?.length,
            'response fixture requires existing isolated rows',
        );
        const source = monitor.rows.data[0];
        monitor.rows.data = scenarios.map(
            ([name, manual, cashless, orion, quantity, final], index) => {
                const expected =
                    manual.expected === null
                        ? null
                        : manual.expected + cashless.expected + orion.expected;
                const allocated =
                    manual.confirmed + cashless.confirmed + orion.confirmed;
                return {
                    ...source,
                    id: source.id + 1000 + index,
                    customer_name: name,
                    reference: `SIM-UI-${index + 1}`,
                    pickup_count: 1,
                    dirty: false,
                    last_error: null,
                    reasons: [],
                    delivery_status: 'NOT_READY',
                    automation_status:
                        final === 'LOCKED'
                            ? 'DONE'
                            : quantity === 'MATCHED'
                              ? 'WAITING_DATA'
                              : 'REVIEW',
                    quantity_status: quantity,
                    finalization_status: final,
                    categories: {
                        manual_hybrid: manual,
                        cashless_hybrid: cashless,
                        css_orion: orion,
                    },
                    expected_quantity: expected,
                    allocated_quantity: allocated,
                    difference: expected === null ? null : allocated - expected,
                };
            },
        );
        monitor.rows.total = 8;
        monitor.rows.from = 1;
        monitor.rows.to = 8;
        monitor.rows.last_page = 1;
        await route.fulfill({ response, json: payload });
    });
    await page.getByRole('button', { name: 'Cari', exact: true }).click();
    const matrix = page.locator('table tbody');
    await matrix
        .getByText('Manual kurang 2', { exact: true })
        .first()
        .waitFor();
    assert(
        await matrix
            .getByText('Cashless kurang 2', { exact: true })
            .isVisible(),
    );
    assert(
        await matrix
            .getByText('CSS/Orion kurang 3', { exact: true })
            .isVisible(),
    );
    assert(
        await matrix.getByText('Manual lebih 2', { exact: true }).isVisible(),
    );
    assert(
        await matrix
            .getByText('Manual menunggu target', { exact: true })
            .isVisible(),
    );
    const mixed = matrix
        .getByRole('row')
        .filter({ hasText: 'Total sama beda kategori' });
    assert(await mixed.getByText('Beda kategori', { exact: true }).isVisible());
    assert.equal(
        await mixed.getByRole('progressbar').getAttribute('aria-valuenow'),
        '71',
    );
    assert(
        await matrix
            .getByText('Finalisasi: menunggu sumber', { exact: true })
            .isVisible(),
    );
    assert(
        await matrix.getByText('Final: terkunci', { exact: true }).isVisible(),
    );
    await page.screenshot({
        path: path.join(output, 'desktop-category-scenarios.png'),
        fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    assert(
        await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
        ),
    );
    const mobileCase = page
        .locator('.reconciliation-workspace article')
        .filter({ hasText: 'Total sama beda kategori' });
    await mobileCase.scrollIntoViewIfNeeded();
    assert(
        await mobileCase
            .getByText('Manual kurang 2', { exact: true })
            .isVisible(),
    );
    assert(
        await mobileCase
            .getByText('Cashless lebih 2', { exact: true })
            .isVisible(),
    );
    await page.screenshot({
        path: path.join(output, 'mobile-category-scenarios.png'),
        fullPage: false,
    });
    checks.push(
        'synthetic UI response matrix: category shortages, excess, balanced total with category differences, unknown target, source waiting and locked finalization on desktop/mobile',
    );
    assert.deepEqual(errors, []);
    await fs.writeFile(
        path.join(output, 'browser-results.json'),
        JSON.stringify({ checks, errors }, null, 2),
    );
    console.log(JSON.stringify({ passed: checks.length, checks }));
} catch (error) {
    await fs.writeFile(
        path.join(output, 'browser-failure.json'),
        JSON.stringify({ message: error.message, checks, errors }, null, 2),
    );
    const pages = browser.contexts().flatMap((context) => context.pages());
    if (pages[0])
        await pages[0].screenshot({
            path: path.join(output, 'failure.png'),
            fullPage: false,
        });
    throw error;
} finally {
    await browser.close();
    server.kill();
}
