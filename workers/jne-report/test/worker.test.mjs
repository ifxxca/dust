import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { WorkerApi } from '../src/api.mjs';
import { ApexClient, formatDate } from '../src/apex.mjs';
import { runJob } from '../src/worker.mjs';
import {
    correlateHistory,
    csvReady,
    parseCreated,
    readHistory,
} from '../src/history.mjs';
import { validateCsv } from '../src/csv.mjs';
import { validateReportPeriod } from '../src/limits.mjs';
import { loadConfig } from '../src/config.mjs';
import { poolSize } from '../src/apex-pool.mjs';
import { apexFixture } from './apex-fixture.mjs';

const historyConfig = {
    historyDateFormat: 'ISO8601',
    timezone: 'Asia/Jakarta',
    clockSkew: 1000,
};
const baseTime = Date.parse('2026-10-20T08:00:00Z');

void test('pool configuration isolates each identity session and process directory', () => {
    const env = {
        RETAIL_OPERATIONS_URL: 'http://localhost:8000',
        APEX_LOGIN_URL: 'https://example.test',
        JNE_REPORT_WORKER_TOKEN: 'x'.repeat(32),
        APEX_USERNAME: 'fixture',
        APEX_PASSWORD: 'fixture',
    };
    const instances = [1, 2, 3, 4, 5].map((instance) =>
        loadConfig({ ...env, JNE_APEX_INSTANCE: String(instance) }),
    );
    assert.equal(new Set(instances.map((config) => config.workerId)).size, 5);
    assert.equal(
        new Set(instances.map((config) => config.sessionPath)).size,
        5,
    );
    assert.ok(instances.every((config) => config.strictHistoryIdentity));
    assert.equal(loadConfig(env).workerId, 'jne-report-1');
    assert.equal(poolSize({}), 5);
    for (const value of ['0', '21', '1.5', 'invalid'])
        assert.throws(() => poolSize({ JNE_APEX_CONCURRENCY: value }), {
            code: 'CONFIG_INVALID',
        });
    assert.throws(() => loadConfig({ ...env, JNE_APEX_INSTANCE: '21' }), {
        code: 'CONFIG_INVALID',
    });
});
const job = {
    customer_account: 'TEST001',
    date_from: '2026-10-01',
    date_thru: '2026-10-02',
};
const row = (id, changes = {}) => ({
    id,
    filename: 'same-name.csv',
    status: 'Done',
    created: '2026-10-20T08:00:00Z',
    download: '/csv',
    error: '',
    columns: {},
    ...changes,
});

void test('parallel history correlation excludes foreign accounts periods upload jobs and missing identity even after successful submit', () => {
    const own = row('own', {
        filename: 'SLA0_Y_NA_TEST001_261001_261002_123.csv',
        columns: { CREATEDUSER: 'fixture' },
    });
    const others = [
        row('foreign', {
            filename: 'SLA0_Y_NA_TEST002_261001_261002_124.csv',
            columns: { CREATEDUSER: 'fixture' },
        }),
        row('period', {
            filename: 'SLA0_Y_NA_TEST001_261003_261004_125.csv',
            columns: { CREATEDUSER: 'fixture' },
        }),
        row('creator', {
            filename: own.filename,
            columns: { CREATEDUSER: 'someone-else' },
        }),
        row('anonymous'),
        row('upload', {
            filename: 'active-awbs-50-1-uuid.csv',
            columns: { CREATEDUSER: 'fixture' },
        }),
    ];
    const config = {
        ...historyConfig,
        username: 'fixture',
        strictHistoryIdentity: true,
    };
    assert.equal(
        correlateHistory(
            [],
            [own, ...others],
            job,
            baseTime,
            config,
            null,
            true,
            baseTime,
        ).id,
        'own',
    );
    assert.equal(
        correlateHistory(
            [],
            others,
            job,
            baseTime,
            config,
            null,
            true,
            baseTime,
        ),
        null,
    );
});

void test('correlation ignores old Done rows and matches stable ID rather than filename or order', () => {
    const old = row('1');
    const current = row('2');
    assert.equal(
        correlateHistory(
            [old],
            [old, current],
            job,
            baseTime,
            historyConfig,
            null,
            true,
            baseTime,
        ).id,
        '2',
    );
    assert.equal(
        correlateHistory(
            [old],
            [old],
            job,
            baseTime,
            historyConfig,
            null,
            true,
            baseTime,
        ),
        null,
    );
});

void test('correlation rejects ambiguous rows, malformed dates, and changed pinned IDs', () => {
    assert.throws(
        () =>
            correlateHistory(
                [],
                [row('2'), row('3')],
                job,
                baseTime,
                historyConfig,
                null,
                true,
                baseTime,
            ),
        { code: 'HISTORY_AMBIGUOUS' },
    );
    assert.throws(
        () =>
            correlateHistory(
                [],
                [row('2', { created: 'unknown' })],
                job,
                baseTime,
                historyConfig,
                null,
                true,
                baseTime,
            ),
        { code: 'HISTORY_DATE' },
    );
    assert.throws(
        () =>
            correlateHistory(
                [],
                [row('3')],
                job,
                baseTime,
                historyConfig,
                '2',
                true,
                baseTime,
            ),
        { code: 'HISTORY_CHANGED' },
    );
});

void test('correlation rejects a new row sharing a baseline identity instead of silently treating it as old', () => {
    const old = row('shared');

    assert.throws(
        () =>
            correlateHistory(
                [old],
                [old, row('shared')],
                job,
                baseTime,
                historyConfig,
                null,
                true,
                baseTime,
            ),
        { code: 'HISTORY_AMBIGUOUS' },
    );
});

void test('correlation rejects a conflicting identity even when only one of its rows matches the job', () => {
    const current = [
        row('shared', {
            identityAmbiguous: true,
            columns: { IDACCOUNT: 'OTHER' },
        }),
        row('shared', {
            identityAmbiguous: true,
            columns: { IDACCOUNT: 'TEST001' },
        }),
    ];

    assert.throws(
        () =>
            correlateHistory(
                [],
                current,
                job,
                baseTime,
                historyConfig,
                null,
                true,
                baseTime,
            ),
        { code: 'HISTORY_AMBIGUOUS' },
    );
});

void test('correlation rejects stale timestamps and mismatched accounts or periods', () => {
    for (const changes of [
        { created: '2026-10-01T08:00:00Z' },
        { columns: { IDACCOUNT: 'OTHER' } },
        { columns: { DATEFROM: '2026-01-01' } },
        { columns: { DATETHRU: '2026-01-01' } },
    ]) {
        assert.equal(
            correlateHistory(
                [],
                [row('2', changes)],
                job,
                baseTime,
                historyConfig,
                null,
                true,
                baseTime,
            ),
            null,
        );
    }
});

void test('uncertain submissions require echoed account and period before correlating', () => {
    assert.throws(
        () =>
            correlateHistory(
                [],
                [row('2')],
                job,
                baseTime,
                historyConfig,
                null,
                false,
                baseTime,
            ),
        { code: 'SUBMISSION_UNCERTAIN' },
    );
    assert.equal(
        correlateHistory(
            [],
            [
                row('2', {
                    columns: {
                        IDACCOUNT: 'TEST001',
                        DATEFROM: job.date_from,
                        DATETHRU: job.date_thru,
                    },
                }),
            ],
            job,
            baseTime,
            historyConfig,
            null,
            false,
            baseTime,
        ).id,
        '2',
    );
});

void test('Done with Error On Push is retrievable only when CSV exists', () => {
    assert.equal(csvReady(row('2', { error: 'Error On Push' })), true);
    assert.equal(
        csvReady(row('2', { error: 'Error On Push', download: null })),
        false,
    );
    assert.equal(
        csvReady(row('2', { status: 'Failed', download: null })),
        false,
    );
    assert.equal(csvReady(row('2', { status: 'Error' })), true);
});

void test('uncertain submission correlates an exact filename account and authenticated creator but rejects partial or foreign matches', () => {
    const config = { ...historyConfig, username: 'fixture-user' };
    const created = row('2', {
        filename: 'report-TEST001-20261020.csv',
        columns: { CREATEDUSER: 'FIXTURE-USER' },
    });
    assert.equal(
        correlateHistory(
            [],
            [created],
            job,
            baseTime,
            config,
            null,
            false,
            baseTime,
        ).id,
        '2',
    );
    assert.throws(
        () =>
            correlateHistory(
                [],
                [{ ...created, columns: { CREATEDUSER: 'other-user' } }],
                job,
                baseTime,
                config,
                null,
                false,
                baseTime,
            ),
        { code: 'SUBMISSION_UNCERTAIN' },
    );
    assert.throws(
        () =>
            correlateHistory(
                [],
                [{ ...created, filename: 'report-XTEST001Y.csv' }],
                job,
                baseTime,
                config,
                null,
                false,
                baseTime,
            ),
        { code: 'SUBMISSION_UNCERTAIN' },
    );
    assert.throws(
        () =>
            correlateHistory(
                [],
                [created, { ...created, id: '3' }],
                job,
                baseTime,
                config,
                null,
                false,
                baseTime,
            ),
        { code: 'HISTORY_AMBIGUOUS' },
    );
});

void test('history timestamp parsing uses configured timezone and rejects invalid dates', () => {
    assert.equal(
        parseCreated(
            '2026-10-20 15:00:00',
            'YYYY-MM-DD HH:mm:ss',
            'Asia/Jakarta',
        ),
        baseTime,
    );
    assert.equal(
        parseCreated(
            '20-OCT-2026 15:00:00',
            'DD-MON-YYYY HH:mm:ss',
            'Asia/Jakarta',
        ),
        baseTime,
    );
    assert.equal(
        parseCreated(
            '20/10/2026 15:00:00',
            'DD/MM/YYYY HH:mm:ss',
            'Asia/Jakarta',
        ),
        baseTime,
    );
    assert.equal(
        parseCreated('20-OCT-2026 15:00', 'DD-MON-YYYY HH:mm', 'Asia/Jakarta'),
        baseTime,
    );
    assert.ok(
        Number.isNaN(
            parseCreated(
                '31/02/2026 15:00:00',
                'DD/MM/YYYY HH:mm:ss',
                'Asia/Jakarta',
            ),
        ),
    );
    assert.ok(
        Number.isNaN(
            parseCreated('2026-10-20T15:00:00', 'ISO8601', 'Asia/Jakarta'),
        ),
    );
    assert.equal(formatDate('2026-10-20', 'DD-MON-YYYY'), '20-OCT-2026');
    assert.throws(() => formatDate('2026-10-20', ''), {
        code: 'FORM_DATE_FORMAT',
    });
});

void test('CSV validation accepts quoted multiline CSV and rejects empty binary HTML broken or oversized files', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'jne-csv-'));
    try {
        const file = path.join(dir, 'report.csv');
        await writeFile(
            file,
            '\uFEFFAWB,ID_ACCOUNT,SHIPPER_NAME\r\n123,TEST,"Quoted,\nname"\r\n',
        );
        assert.ok((await validateCsv(file, 1024)).size > 0);
        for (const content of [
            '',
            '<html>Login</html>',
            '{"message":"error"}',
            'AWB,ID_ACCOUNT\n123,TEST,EXTRA\n',
            'AWB,AWB\n123,TEST',
            'AWB,ID_ACCOUNT\n"unclosed,TEST',
            'AWB,ID_ACCOUNT\n123,\0',
        ]) {
            await writeFile(file, content);
            await assert.rejects(validateCsv(file, 1024));
        }
        await writeFile(file, 'AWB,ID_ACCOUNT\n123,TEST');
        await assert.rejects(validateCsv(file, 1), { code: 'CSV_SIZE' });
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

void test('report periods allow five inclusive days and reject longer reversed and invalid calendar dates', () => {
    for (const [from, thru] of [
        ['2026-10-13', '2026-10-13'],
        ['2026-10-13', '2026-10-17'],
        ['2026-10-30', '2026-11-03'],
        ['2024-02-27', '2024-03-02'],
    ])
        assert.doesNotThrow(() =>
            validateReportPeriod({ date_from: from, date_thru: thru }),
        );
    for (const [from, thru] of [
        ['2026-10-13', '2026-10-18'],
        ['2026-10-14', '2026-10-13'],
        ['2026-02-30', '2026-03-01'],
        ['', '2026-10-13'],
        ['2026-10-13', 'invalid'],
    ])
        assert.throws(
            () => validateReportPeriod({ date_from: from, date_thru: thru }),
            {
                code: 'REPORT_PERIOD_LIMIT',
                status: 'FAILED',
            },
        );
});

void test('CSV limit counts records rather than physical lines and rejects record 6001', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'jne-csv-limit-'));
    try {
        const file = path.join(dir, 'report.csv');
        const csv =
            'AWB,SHIPPER_NAME\n\n' + '123,"Name\ncontinued"\n'.repeat(6000);
        await writeFile(file, csv);
        assert.ok((await validateCsv(file, 1048576)).size > 0);
        await writeFile(file, csv + '123,Other\n');
        await assert.rejects(validateCsv(file, 1048576), {
            code: 'CSV_AWB_LIMIT',
            status: 'NEEDS_ATTENTION',
        });
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

void test('configuration rejects missing secrets, remote plaintext URLs and public session directories', () => {
    assert.throws(() => loadConfig({}), { code: 'CONFIG_REQUIRED' });
    assert.throws(
        () =>
            loadConfig({
                RETAIL_OPERATIONS_URL: 'http://remote.example',
                APEX_LOGIN_URL: 'https://example.test',
            }),
        { code: 'CONFIG_INVALID' },
    );
});

async function browserRun(t, options = {}) {
    const fixture = await apexFixture(options);
    const dir = await mkdtemp(path.join(os.tmpdir(), 'jne-browser-'));
    const config = {
        ...historyConfig,
        ...(options.historyMinutes
            ? { historyDateFormat: 'DD-MON-YYYY HH:mm', clockSkew: 120000 }
            : {}),
        apiUrl: fixture.url,
        token: 'x'.repeat(40),
        workerId: 'jne-report-1',
        apiTimeout: 5000,
        loginUrl: fixture.url + '/login',
        username: 'fixture-user',
        password: 'fixture-password',
        dataDir: dir,
        sessionPath: path.join(dir, 'apex-session.json'),
        strictHistoryIdentity: Boolean(options.strictHistoryIdentity),
        upstreamErrorGrace: options.upstreamErrorGrace,
        appId: '',
        baseUrl: '',
        navigationTimeout: 3000,
        downloadTimeout: options.downloadUnavailable
            ? 150
            : options.retryDownload
              ? 1000
              : 3000,
        reportTimeout: options.unlimited ? 0 : options.neverReady ? 250 : 10000,
        jobTimeout: options.unlimited ? 0 : 15000,
        pollInterval: 20,
        maxFileBytes: 1048576,
        extraFields: {
            ...(options.configuredBranch ? { '#branch': 'BR' } : {}),
            ...(options.nativeBranch ? { '#P45_BRANCH': 'CGK000' } : {}),
            ...(options.globalNational
                ? { '#P45_NA': options.globalNational }
                : {}),
        },
        processSelector: '',
        successSelector: '.t-Alert--success',
    };
    const apex = new ApexClient(config);
    t.after(async () => {
        await apex.close();
        await fixture.close();
        await rm(dir, { recursive: true, force: true });
    });
    const api = new WorkerApi(config);
    const claimed = await api.claim('fixture-key');
    const completed = await runJob(
        claimed,
        api,
        apex,
        config,
        new AbortController().signal,
    );
    assert.equal(
        (await readdir(dir)).some((name) => name.startsWith('job-')),
        false,
    );
    return { fixture, completed, apex, config, dir };
}

void test('APEX forwards observed History totals and identity without deriving upstream counts from its download', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        collectionTotal: '123',
    });
    assert.equal(completed, true);
    assert.equal(
        fixture.state.collectionEvidence.protocol,
        'apex_history_total_v1',
    );
    assert.equal(fixture.state.collectionEvidence.before.total_label, '123');
    assert.equal(fixture.state.collectionEvidence.before.scope, 'TEST001');
    assert.equal(
        fixture.state.collectionEvidence.before.date_from,
        '2026-10-01',
    );
    assert.equal(
        fixture.state.collectionEvidence.after.history_id,
        fixture.state.collectionEvidence.before.history_id,
    );
});

void test('APEX leaves upstream totals unknown when History provides no independent count', async (t) => {
    const { fixture, completed } = await browserRun(t);
    assert.equal(completed, true);
    assert.equal(fixture.state.collectionEvidence.before.total_label, null);
});

void test('real APEX History columns without account dates or total never inherit request values as source proof', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        minimalHistory: true,
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.collectionEvidence.before.total_label, null);
    assert.equal(fixture.state.collectionEvidence.before.scope, null);
    assert.equal(fixture.state.collectionEvidence.before.date_from, null);
    assert.equal(fixture.state.collectionEvidence.after.date_thru, null);
    assert.equal(fixture.state.submissions, 1);
});

for (const nationalAccount of ['Y', 'N']) {
    void test(`APEX applies National Acc/Cust ${nationalAccount} before customer and dates after navigation`, async (t) => {
        const { fixture, completed } = await browserRun(t, {
            nationalAccount,
            globalNational: nationalAccount === 'Y' ? 'N' : 'Y',
        });
        assert.equal(completed, true);
        assert.equal(fixture.state.submitted.get('national'), nationalAccount);
        assert.equal(fixture.state.submitted.get('customer'), 'TEST001');
        assert.equal(fixture.state.submitted.get('from'), '2026-10-01');
        assert.equal(fixture.state.submissions, 1);
    });
}

void test('queue-managed APEX persists uncertainty before Process and History before download', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        automaticRetry: true,
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(
        fixture.state.retryCheckpoints[0].submission_state,
        'uncertain',
    );
    assert.equal(fixture.state.retryCheckpoints[1].submission_state, 'history');
    assert.equal(fixture.state.retryCheckpoints[1].history.id, '2');
});

void test('APEX never submits when durable uncertainty checkpoint cannot be acknowledged', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        automaticRetry: true,
        checkpointFailure: true,
    });
    assert.equal(completed, false);
    assert.equal(fixture.state.submissions, 0);
    assert.match(fixture.state.failed.error_message, /^API_UNAVAILABLE:/);
});

void test('queue-managed APEX does not retry upload inside the worker or send Process again', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        automaticRetry: true,
        uploadFailure: true,
    });
    assert.equal(completed, false);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(fixture.state.uploadAttempts, 1);
    assert.equal(fixture.state.failed.http_status, 503);
});

void test('a delayed retry resumes the exact APEX History without another Process', async (t) => {
    const options = { automaticRetry: true, neverReady: true };
    const { fixture, completed, config } = await browserRun(t, options);
    assert.equal(completed, false);
    assert.match(fixture.state.failed.error_message, /^REPORT_TIMEOUT:/);
    const history = fixture.state.retryCheckpoints.find(
        (entry) => entry.submission_state === 'history',
    ).history;
    options.neverReady = false;
    const resumed = new ApexClient({ ...config, reportTimeout: 5000 });
    t.after(() => resumed.close());
    const directory = path.join(config.dataDir, 'resumed');
    await (await import('node:fs/promises')).mkdir(directory);
    await resumed.retrieve(
        {
            ...fixture.job,
            attempt_count: 2,
            parameters: { apex_history: history },
            retryCheckpoint: async () => {},
        },
        directory,
        async () => {},
        new AbortController().signal,
    );
    assert.equal(fixture.state.submissions, 1);
});

void test('changing National Account restores parameter mode when the server navigates back to Upload', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        nationalAccount: 'Y',
        globalNational: 'N',
        navigationParameters: true,
        nativeBranch: true,
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.submitted.get('national'), 'Y');
    assert.equal(fixture.state.submitted.get('customer'), 'TEST001');
    assert.equal(fixture.state.submissions, 1);
});

for (const prefix of ['', 'Cust id ']) {
    void test(
        'verified native No Data Found with prefix ' +
            JSON.stringify(prefix) +
            ' completes an empty report immediately without CSV or a second Process',
        async (t) => {
            const { fixture, completed } = await browserRun(t, {
                strictHistoryIdentity: true,
                historyStates: [
                    {
                        status: 'Error',
                        download: false,
                        error:
                            prefix +
                            'TEST001 01-OCT-2026 02-OCT-2026 No Data Found',
                    },
                ],
            });
            assert.equal(completed, true);
            assert.equal(fixture.state.failed.status, 'NO_DATA');
            assert.match(fixture.state.failed.error_message, /^APEX_NO_DATA:/);
            assert.equal(fixture.state.submissions, 1);
            assert.equal(fixture.state.uploadAttempts, 0);
        },
    );
}

void test('a first-day empty response never marks a multi-day customer report empty or blocks the worker forever', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        strictHistoryIdentity: true,
        unlimited: true,
        historyStates: [
            {
                status: 'Error',
                download: false,
                error: 'Cust id TEST001 01-OCT-2026 01-OCT-2026 No Data Found',
            },
        ],
    });
    assert.equal(completed, false);
    assert.equal(fixture.state.failed.status, 'NEEDS_ATTENTION');
    assert.match(fixture.state.failed.error_message, /^APEX_PARTIAL_NO_DATA:/);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(fixture.state.uploadAttempts, 0);
});

for (const error of [
    'OTHER 01-OCT-2026 02-OCT-2026 No Data Found',
    'TEST001 03-OCT-2026 04-OCT-2026 No Data Found',
]) {
    void test(
        'mismatched empty report evidence is not accepted: ' + error,
        async (t) => {
            const { fixture, completed } = await browserRun(t, {
                strictHistoryIdentity: true,
                neverReady: true,
                historyStates: [{ status: 'Error', download: false, error }],
            });
            assert.equal(completed, false);
            assert.equal(fixture.state.failed.status, 'NEEDS_ATTENTION');
            assert.match(
                fixture.state.failed.error_message,
                /^REPORT_TIMEOUT:/,
            );
            assert.equal(fixture.state.submissions, 1);
        },
    );
}

void test('APEX restores its saved session after restart without opening Login', async (t) => {
    const { fixture, apex, config } = await browserRun(t);
    const visits = fixture.state.loginVisits;
    await apex.close();
    const restored = new ApexClient(config);
    t.after(() => restored.close());

    await restored.open(45);

    assert.equal(fixture.state.loginVisits, visits);
    assert.equal(fixture.state.logins, 1);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(
        await restored.page.locator('#P45_PARAM_TYPE').isVisible(),
        true,
    );
});

void test('APEX reauthenticates an expired saved session without submitting another report', async (t) => {
    const { fixture, apex, config } = await browserRun(t);
    await apex.close();
    fixture.state.authenticated = false;
    const restored = new ApexClient(config);
    t.after(() => restored.close());

    await restored.open(45);

    assert.equal(fixture.state.logins, 2);
    assert.equal(fixture.state.submissions, 1);
});

void test('APEX failure artifacts retain diagnostics with inputs scripts and navigation URLs removed', async (t) => {
    const { completed, dir } = await browserRun(t, { invalidCsv: true });
    assert.equal(completed, false);
    const directory = path.join(dir, 'failures');
    const artifacts = await readdir(directory);
    assert.equal(artifacts.length, 3);
    const metadata = JSON.parse(
        await readFile(
            path.join(
                directory,
                artifacts.find((name) => name.endsWith('.json')),
            ),
            'utf8',
        ),
    );
    assert.equal(metadata.code, 'CSV_INVALID');
    assert.equal(metadata.phase, 'DOWNLOADING');
    const html = await readFile(
        path.join(
            directory,
            artifacts.find((name) => name.endsWith('.html')),
        ),
        'utf8',
    );
    assert.doesNotMatch(
        html,
        /<input|<script|href=|pInstance|fixture-password|fixture-claim/i,
    );
});

void test('Chromium logs in submits once polls correct row downloads and uploads CSV', async (t) => {
    const { fixture, completed } = await browserRun(t, { pushError: true });
    assert.equal(completed, true);
    assert.equal(fixture.state.logins, 1);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(fixture.state.submitted.get('customer'), 'TEST001');
    assert.equal(fixture.state.submitted.get('from'), '2026-10-01');
    assert.equal(fixture.state.submitted.get('thru'), '2026-10-02');
    assert.equal(fixture.state.submitted.get('mode'), 'P');
    assert.deepEqual(fixture.state.downloads, ['2']);
    assert.equal(fixture.state.uploaded, true);
    assert.ok(fixture.state.progress.includes('WAITING_REPORT'));
    assert.ok(fixture.state.progress.includes('DOWNLOADING'));
});

void test('Chromium recovers an expired session during polling without resubmitting', async (t) => {
    const { fixture, completed } = await browserRun(t, { expire: true });
    assert.equal(completed, true);
    assert.equal(fixture.state.logins, 2);
    assert.equal(fixture.state.submissions, 1);
});

void test('Chromium refreshes the same report through Error, Failed and Done until Download appears', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        historyStates: [
            { status: 'Error', error: 'API 500', download: false },
            { status: 'Failed', download: false },
            { status: 'Done', download: false },
            { status: 'Done', download: true },
        ],
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.pollReads, 4);
    assert.equal(fixture.state.submissions, 1);
    assert.deepEqual(fixture.state.downloads, ['2']);
    assert.equal(fixture.state.uploaded, true);
});

void test('Chromium downloads an available CSV even when History still says Error', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        historyStates: [{ status: 'Error', download: true }],
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.submissions, 1);
    assert.deepEqual(fixture.state.downloads, ['2']);
});

void test('Chromium refreshes and retries an unavailable Download without repeating Process', async (t) => {
    const { fixture, completed } = await browserRun(t, { retryDownload: true });
    assert.equal(completed, true);
    assert.equal(fixture.state.submissions, 1);
    assert.deepEqual(fixture.state.downloads, ['2', '2']);
    assert.ok(fixture.state.pollReads >= 3);
    assert.equal(fixture.state.uploaded, true);
});

void test('Chromium keeps polling after a temporary History outage without repeating Process', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        historyNavigationFailures: 3,
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.navigationFailures, 3);
    assert.equal(fixture.state.submissions, 1);
    assert.deepEqual(fixture.state.downloads, ['2']);
    assert.equal(fixture.state.uploaded, true);
});

void test('Chromium verifies login in upload mode and waits for dynamically rendered parameter fields', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        dynamicParameters: true,
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.logins, 1);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(fixture.state.submitted.get('mode'), 'P');
    assert.equal(fixture.state.submitted.get('customer'), 'TEST001');
    assert.deepEqual(fixture.state.downloads, ['2']);
});

void test('Chromium selects dependent branch controls before filling account and dates', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        branch: true,
        configuredBranch: true,
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(fixture.state.submitted.get('customer'), 'TEST001');
    assert.equal(fixture.state.submitted.get('from'), '2026-10-01');
    assert.equal(fixture.state.submitted.get('thru'), '2026-10-02');
});

void test('Chromium does not retrigger change navigation for an already selected option', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        branch: true,
        configuredBranch: true,
        branchDefault: true,
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(fixture.state.submitted.get('mode'), 'P');
    assert.equal(fixture.state.submitted.get('customer'), 'TEST001');
});

void test('Chromium waits for full navigation after changing parameter mode', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        branch: true,
        configuredBranch: true,
        navigationParameters: true,
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(fixture.state.submitted.get('mode'), 'P');
    assert.equal(fixture.state.submitted.get('customer'), 'TEST001');
});

void test('Chromium correlates and downloads history without f01 using minute precision timestamps', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        dynamicParameters: true,
        noSelection: true,
        historyMinutes: true,
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.submissions, 1);
    assert.deepEqual(fixture.state.downloads, ['2']);
    assert.equal(fixture.state.uploaded, true);
});

for (const noSelection of [false, true]) {
    void test(`Chromium ignores duplicate old history while downloading only the new report (metadata identity: ${noSelection})`, async (t) => {
        const { fixture, completed } = await browserRun(t, {
            duplicateOldHistory: true,
            noSelection,
        });

        assert.equal(completed, true);
        assert.equal(fixture.state.submissions, 1);
        assert.deepEqual(fixture.state.downloads, ['2']);
        assert.equal(fixture.state.uploaded, true);
    });
}

void test('Chromium collapses exact display copies with the same source ID across status changes', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        duplicateCurrentDisplay: true,
        historyStates: [
            { status: 'Processing', download: false },
            { status: 'Done', download: true },
        ],
    });

    assert.equal(completed, true);
    assert.equal(fixture.state.submissions, 1);
    assert.deepEqual(fixture.state.downloads, ['2']);
    assert.ok(fixture.state.pollReads >= 2);
});

void test('download refuses an identity collision introduced after report selection', async (t) => {
    const { fixture, apex } = await browserRun(t);
    const selected = (await readHistory(apex.page)).find(
        (entry) => entry.id === '2',
    );
    await apex.page.locator('table.a-IRR-table').evaluate((table) => {
        const original = table.querySelector('input[value="2"]').closest('tr');
        const duplicate = original.cloneNode(true);
        duplicate.querySelector('td[headers="C0"]').textContent =
            'another-report.csv';
        table.append(duplicate);
    });

    await assert.rejects(() => apex.download(selected, '', 1048576), {
        code: 'DOWNLOAD_AMBIGUOUS',
    });
    assert.deepEqual(fixture.state.downloads, ['2']);
    assert.equal(fixture.state.submissions, 1);
});

/** @type {Array<[string, object, string, number]>} */
const failureCases = [
    [
        'duplicate history identity',
        { noSelection: true, ambiguous: true, duplicateMetadata: true },
        'HISTORY_AMBIGUOUS',
        1,
    ],
    [
        'conflicting source history IDs',
        { ambiguous: true, duplicateCurrentId: true },
        'HISTORY_AMBIGUOUS',
        1,
    ],
    [
        'identical metadata without a source ID',
        { noSelection: true, duplicateCurrentDisplay: true },
        'HISTORY_AMBIGUOUS',
        1,
    ],
    ['inaccessible report page', { deniedReport: true }, 'LOGIN_UNVERIFIED', 0],
    ['ambiguous history', { ambiguous: true }, 'HISTORY_AMBIGUOUS', 1],
    ['required branch', { branch: true }, 'FORM_REQUIRED', 0],
    ['invalid mode', { badMode: true }, 'FORM_OPTION', 0],
    [
        'uncertain submission',
        { uncertain: true, noMetadata: true },
        'SUBMISSION_UNCERTAIN',
        1,
    ],
    ['invalid downloaded CSV', { invalidCsv: true }, 'CSV_INVALID', 1],
    ['excessive AWB count', { awbCount: 6001 }, 'CSV_AWB_LIMIT', 1],
    [
        'excessive date range',
        { dateThru: '2026-10-06' },
        'REPORT_PERIOD_LIMIT',
        0,
    ],
    ['generation timeout', { neverReady: true }, 'REPORT_TIMEOUT', 1],
    [
        'persistent Error timeout',
        {
            neverReady: true,
            historyStates: [{ status: 'Error', download: false }],
        },
        'REPORT_TIMEOUT',
        1,
    ],
    [
        'unavailable Download timeout',
        {
            neverReady: true,
            historyStates: [{ status: 'Done', download: true }],
            downloadUnavailable: true,
        },
        'REPORT_TIMEOUT',
        1,
    ],
];
for (const [name, options, code, submissions] of failureCases) {
    void test(
        'Chromium reports ' + name + ' and never repeats Process',
        async (t) => {
            const { fixture, completed } = await browserRun(t, options);
            assert.equal(completed, false);
            assert.equal(fixture.state.submissions, submissions);
            assert.ok(
                fixture.state.failed?.error_message.startsWith(code + ':'),
                fixture.state.failed?.error_message,
            );
            assert.equal(fixture.state.uploaded, false);
        },
    );
}

void test('Chromium handles empty history and correlates an uncertain response with echoed parameters', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        emptyHistory: true,
        uncertain: true,
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.submissions, 1);
});

void test('persistent upstream API 500 remains polled and is explained in the timeout and private diagnostics', async (t) => {
    const { fixture, completed, dir } = await browserRun(t, {
        neverReady: true,
        historyStates: [
            { status: 'Error', download: false, error: 'Error API 500.' },
        ],
    });
    assert.equal(completed, false);
    assert.equal(fixture.state.submissions, 1);
    assert.ok(fixture.state.pollReads > 1);
    assert.match(fixture.state.failed.error_message, /Error API 500/);
    const failures = path.join(dir, 'failures');
    const metadata = (await readdir(failures)).find((name) =>
        name.endsWith('.json'),
    );
    const diagnostic = JSON.parse(
        await readFile(path.join(failures, metadata), 'utf8'),
    );
    assert.deepEqual(diagnostic.page.last_history, {
        status: 'Error',
        download_available: false,
        api_error_code: '500',
    });
});

void test('persistent confirmed upstream errors release the worker after a grace period without repeating Process', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        upstreamErrorGrace: 100,
        historyStates: [
            { status: 'Error', download: false, error: 'Error API 500.' },
        ],
    });
    assert.equal(completed, false);
    assert.equal(fixture.state.submissions, 1);
    assert.ok(fixture.state.pollReads >= 3);
    assert.match(fixture.state.failed.error_message, /^APEX_SOURCE_API:/);
    assert.equal(fixture.state.uploaded, false);
});

void test('temporary upstream errors can recover during the grace period', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        upstreamErrorGrace: 1000,
        historyStates: [
            { status: 'Error', download: false, error: 'Error API 500.' },
            { status: 'Done', download: true, error: '-' },
        ],
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(fixture.state.uploaded, true);
});

void test('unlimited waiting keeps refreshing past repeated API errors until CSV exists with one Process', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        unlimited: true,
        upstreamErrorGrace: 0,
        historyStates: [
            ...Array.from({ length: 8 }, () => ({
                status: 'Error',
                download: false,
                error: 'Error API 500.',
            })),
            { status: 'Done', download: true, error: '-' },
        ],
    });
    assert.equal(completed, true);
    assert.ok(fixture.state.pollReads >= 9);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(fixture.state.uploaded, true);
    assert.equal(fixture.state.failed, null);
});

void test('resuming a pinned parameter report downloads the same History row without another Process', async (t) => {
    const { fixture, apex, config, dir } = await browserRun(t);
    const history = (await apex.history()).find((row) => row.id === '2');
    const directory = path.join(dir, 'resume');
    await import('node:fs/promises').then(({ mkdir }) => mkdir(directory));
    const job = {
        ...fixture.job,
        id: 17,
        customer_account: 'TEST001',
        date_from: '2026-10-01',
        date_thru: '2026-10-02',
        report_mode: 'P',
        max_file_kb: 1024,
        parameters: {
            apex_history: {
                origin: new URL(config.loginUrl).origin,
                id: history.id,
                filename: history.filename,
                created: history.created,
                submitted_at: Date.parse(history.created),
            },
        },
    };
    const file = await apex.retrieve(
        job,
        directory,
        async () => {},
        new AbortController().signal,
    );
    assert.match(await readFile(file, 'utf8'), /AWB,ID_ACCOUNT/);
    assert.equal(fixture.state.submissions, 1);
    assert.deepEqual(fixture.state.downloads, ['2', '2']);
    job.parameters.apex_history.filename = 'other-report.csv';
    await assert.rejects(
        apex.retrieve(
            job,
            directory,
            async () => {},
            new AbortController().signal,
        ),
        { code: 'HISTORY_CHANGED' },
    );
    assert.equal(fixture.state.submissions, 1);
});

void test('lost upload response retries upload without generating a second report', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        lostUploadResponse: true,
    });
    assert.equal(completed, true);
    assert.equal(fixture.state.uploadAttempts, 2);
    assert.equal(fixture.state.submissions, 1);
});

void test('repeated upload failure reports attention and never generates a second report', async (t) => {
    const { fixture, completed } = await browserRun(t, { uploadFailure: true });
    assert.equal(completed, false);
    assert.equal(fixture.state.uploadAttempts, 3);
    assert.equal(fixture.state.submissions, 1);
    assert.equal(fixture.state.failed.status, 'NEEDS_ATTENTION');
});

void test('graceful shutdown reports uncertainty and cleans the job directory and browser', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'jne-stop-'));
    const stop = new AbortController();
    let failure;
    let closed = false;
    const apex = {
        retrieve: async (claimed, tempDir, progress, signal) => {
            stop.abort();
            signal.throwIfAborted();
        },
        close: async () => {
            closed = true;
        },
    };
    const api = {
        fail: async (claimed, error) => {
            failure = error;
        },
    };
    try {
        assert.equal(
            await runJob(
                { id: 1, status: 'RUNNING', lease_seconds: 300 },
                api,
                apex,
                { dataDir: dir, jobTimeout: 1000 },
                stop.signal,
            ),
            false,
        );
        assert.equal(failure.code, 'WORKER_STOPPED');
        assert.equal(failure.status, 'NEEDS_ATTENTION');
        assert.equal(closed, true);
        assert.deepEqual(await readdir(dir), []);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
});

void test('queue-managed APEX returns a known History API failure to the queue without an internal retry loop', async (t) => {
    const { fixture, completed } = await browserRun(t, {
        automaticRetry: true,
        unlimited: true,
        historyStates: [
            { status: 'Error', download: false, error: 'Error API 500.' },
        ],
    });
    assert.equal(completed, false);
    assert.equal(fixture.state.pollReads, 1);
    assert.equal(fixture.state.failed.http_status, 500);
    assert.match(fixture.state.failed.error_message, /^APEX_SOURCE_API:/);
    assert.equal(fixture.state.submissions, 1);
});

void test('queue-managed single workers require strict History matching and accept verified No Data without retry', async (t) => {
    const { fixture, completed, apex } = await browserRun(t, {
        automaticRetry: true,
        historyStates: [
            {
                status: 'Error',
                download: false,
                error: 'TEST001 01-OCT-2026 02-OCT-2026 No Data Found',
            },
        ],
    });
    assert.equal(apex.config.strictHistoryIdentity, true);
    assert.equal(completed, true);
    assert.equal(fixture.state.failed.status, 'NO_DATA');
    assert.equal(fixture.state.submissions, 1);
});

void test('rejected History metadata exposes only the validation field and retains its recovery checkpoint', async (t) => {
    const { fixture, completed, dir } = await browserRun(t, {
        automaticRetry: true,
        historyCheckpointFailure: true,
    });
    assert.equal(completed, false);
    assert.match(
        fixture.state.failed.error_message,
        /API_REJECTED:.*HTTP 422; kolom: history.id/,
    );
    assert.doesNotMatch(
        fixture.state.failed.error_message,
        /private|unsafe|hidden/,
    );
    const recovery = (await readdir(dir)).find((name) =>
        name.startsWith('recovery-job-17-'),
    );
    assert.ok(
        JSON.parse(
            await readFile(path.join(dir, recovery, 'history.json'), 'utf8'),
        ).id,
    );
    assert.equal(fixture.state.submissions, 1);
    assert.equal(fixture.state.uploaded, false);
});
