import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { HybridClient } from '../src/hybrid.mjs';
import {
    HybridCashlessPage,
    cashlessOutcome,
    processCashlessBatch,
} from '../src/cashless-entry.mjs';
const require = createRequire(import.meta.url);
const { cashlessFixture } = require('./cashless-fixture.cjs');

async function fixture(t, settings = {}) {
    const mock = cashlessFixture();
    mock.state.settings = settings;
    const server = http.createServer(mock.handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const directory = await mkdtemp(path.join(os.tmpdir(), 'cashless-entry-'));
    const profile = {
        name: 'roberto',
        loginUrl: `http://127.0.0.1:${server.address().port}/apex/f?p=113:LOGIN_DESKTOP::::::`,
        username: 'fixture',
        password: 'fixture',
    };
    const client = new HybridClient(profile, {
        outputDir: directory,
        navigationTimeout: settings.timeout || 1000,
        downloadTimeout: 2000,
        clock: () => new Date('2026-10-28T08:00:00Z'),
    });
    await client.start();
    t.after(async () => {
        await client.close();
        await new Promise((resolve) => server.close(resolve));
        await rm(directory, { recursive: true, force: true });
    });
    return { client, state: mock.state };
}
function batch(awbs, id = 1) {
    return {
        id,
        status: 'CLAIMED',
        ho_number: null,
        claim_token: 'test',
        lease_seconds: 300,
        items: awbs.map((awb, i) => ({ id: i + 1, awb, status: 'PENDING' })),
    };
}
function api(options = {}) {
    const events = [];
    return {
        events,
        async checkpoint(batch, type, evidence) {
            events.push({ batch: batch.id, type, ...evidence });
            if (type === options.failAt)
                throw new Error('Lost Laravel acknowledgment');
            return {
                status:
                    type === 'approved'
                        ? 'DONE'
                        : type === 'empty'
                          ? 'FAILED'
                          : type === 'hold'
                            ? 'UNKNOWN'
                            : 'ENTERING',
            };
        },
    };
}

void test('concurrent accounts create distinct second-based HOs through the same source', async (t) => {
    const { client, state } = await fixture(t, {
        secondHo: true,
        timeout: 3000,
    });
    const directory = await mkdtemp(path.join(os.tmpdir(), 'cashless-other-'));
    const other = new HybridClient(client.profile, {
        ...client.config,
        outputDir: directory,
    });
    await other.start();
    const firstAdapter = new HybridCashlessPage(client),
        secondAdapter = new HybridCashlessPage(other);
    try {
        const hos = await Promise.all([
            firstAdapter.newHo(),
            secondAdapter.newHo(),
        ]);
        assert.notEqual(hos[0], hos[1]);
        assert.equal(state.news, 2);
        assert(state.newTimes[1] - state.newTimes[0] >= 1100);
        assert.equal(state.scans.length, 0);
        assert.equal(state.approvals.length, 0);
    } finally {
        await firstAdapter.close();
        await secondAdapter.close();
        await other.close();
        await rm(directory, { recursive: true, force: true });
    }
});

for (const awb of ['LOST1', 'UNKNOWN1'])
    void test(`inspection resolves ${awb} from the original HO without scan New or Approve`, async (t) => {
        const { client, state } = await fixture(t);
        const original = batch([awb, 'UNTRIED']);
        const firstLog = api();
        const first = await processCashlessBatch(
            original,
            firstLog,
            new HybridCashlessPage(client),
        );
        assert.equal(first.status, 'UNKNOWN');
        const before = {
            news: state.news,
            scans: state.scans.length,
            approvals: state.approvals.length,
            logins: state.logins,
        };
        const log = api();
        await processCashlessBatch(
            {
                ...original,
                status: 'INSPECTING',
                ho_number: firstLog.events.find((e) => e.type === 'created')
                    .ho_number,
                items: original.items.map((item, index) => ({
                    ...item,
                    status: index === 0 ? 'UNKNOWN' : 'PENDING',
                })),
            },
            log,
            new HybridCashlessPage(client),
        );
        const proof = log.events.find((e) => e.type === 'inspection-result');
        assert(proof, JSON.stringify(log.events));
        assert.deepEqual(proof.verified_awbs, awb === 'LOST1' ? [awb] : []);
        assert.equal(proof.ui_total, awb === 'LOST1' ? 1 : 0);
        assert.equal(proof.filters_clear, true);
        assert.equal(proof.print_available, false);
        assert.equal(proof.approve_available, true);
        assert.deepEqual(
            {
                news: state.news,
                scans: state.scans.length,
                approvals: state.approvals.length,
                logins: state.logins,
            },
            before,
        );
    });

void test('inspection proves a lost approval acknowledgment without approving again', async (t) => {
    const { client, state } = await fixture(t);
    const original = batch(['TGGOOD']);
    const firstLog = api({ failAt: 'approved' });
    await processCashlessBatch(
        original,
        firstLog,
        new HybridCashlessPage(client),
    );
    const log = api();
    await processCashlessBatch(
        {
            ...original,
            status: 'INSPECTING',
            ho_number: firstLog.events.find((e) => e.type === 'created')
                .ho_number,
            items: original.items.map((item) => ({
                ...item,
                status: 'ACCEPTED',
            })),
        },
        log,
        new HybridCashlessPage(client),
    );
    const proof = log.events.find((e) => e.type === 'inspection-result');
    assert(proof, JSON.stringify(log.events));
    assert.equal(proof.print_available, true);
    assert.equal(proof.approve_available, false);
    assert.deepEqual(proof.verified_awbs, ['TGGOOD']);
    assert.equal(state.approvals.length, 1);
    assert.equal(state.scans.length, 1);
    assert.equal(state.news, 1);
});

for (const condition of ['wrong-ho', 'csv-mismatch', 'expired-session'])
    void test(`inspection holds ${condition} without mutating Hybrid`, async (t) => {
        const { client, state } = await fixture(t);
        const firstLog = api();
        await processCashlessBatch(
            batch(['UNKNOWN1']),
            firstLog,
            new HybridCashlessPage(client),
        );
        const before = {
            news: state.news,
            scans: state.scans.length,
            approvals: state.approvals.length,
            logins: state.logins,
        };
        if (condition === 'csv-mismatch') state.settings.extraCsv = true;
        if (condition === 'expired-session') client.session = null;
        const log = api();
        const result = await processCashlessBatch(
            {
                ...batch(['UNKNOWN1']),
                status: 'INSPECTING',
                ho_number:
                    condition === 'wrong-ho'
                        ? 'HO-015-OTHER'
                        : firstLog.events.find((e) => e.type === 'created')
                              .ho_number,
            },
            log,
            new HybridCashlessPage(client),
        );
        assert.equal(result.status, 'UNKNOWN');
        assert(!log.events.some((e) => e.type === 'inspection-result'));
        assert.deepEqual(
            {
                news: state.news,
                scans: state.scans.length,
                approvals: state.approvals.length,
                logins: state.logins,
            },
            before,
        );
    });

for (const count of [31, 60])
    void test(`inspection handles a native range-only label with ${count} resi without trusting a partial page`, async (t) => {
        const { client, state } = await fixture(t, {
            rangeOnly: true,
            omitHoColumn: true,
            stickyHeader: true,
        });
        await client.authenticate();
        const awbs = Array.from(
            { length: count },
            (_, index) => `CMNATIVE${index}`,
        );
        state.hos['HO-015-ORIGINAL'] = awbs;
        const log = api();
        const result = await processCashlessBatch(
            {
                ...batch(awbs),
                status: 'INSPECTING',
                ho_number: 'HO-015-ORIGINAL',
            },
            log,
            new HybridCashlessPage(client),
        );
        if (count === 31) {
            const proof = log.events.find(
                (event) => event.type === 'inspection-result',
            );
            assert.deepEqual(proof.verified_awbs, awbs);
            assert.equal(proof.ui_total, 31);
        } else {
            assert.equal(result.status, 'UNKNOWN');
            assert(
                !log.events.some((event) => event.type === 'inspection-result'),
            );
        }
        assert.equal(state.news, 0);
        assert.equal(state.scans.length, 0);
        assert.equal(state.approvals.length, 0);
    });

void test('two batches always create and approve distinct HOs with sequential fresh results', async (t) => {
    const { client, state } = await fixture(t);
    const log = api();
    for (const [index, awbs] of [['SLOW1', 'SLOW2'], ['TG3']].entries()) {
        const result = await client.exclusive(() =>
            processCashlessBatch(
                batch(awbs, index + 1),
                log,
                new HybridCashlessPage(client),
            ),
        );
        assert.equal(result.status, 'DONE');
    }
    assert.equal(state.news, 2);
    assert.deepEqual(state.approvals, ['HO-015-TEST-1', 'HO-015-TEST-2']);
    assert.deepEqual(state.scans, [
        { awb: 'SLOW1', ho: 'HO-015-TEST-1' },
        { awb: 'SLOW2', ho: 'HO-015-TEST-1' },
        { awb: 'TG3', ho: 'HO-015-TEST-2' },
    ]);
    assert(
        log.events
            .filter((e) => e.type === 'scan-result')
            .every((e) => e.outcome === 'ACCEPTED'),
    );
});

void test('literal dollar AWBs survive scan export verification and approval unchanged', async (t) => {
    const { client, state } = await fixture(t);
    const result = await client.exclusive(() =>
        processCashlessBatch(
            batch(['$333260100123456']),
            api(),
            new HybridCashlessPage(client),
        ),
    );
    assert.equal(result.status, 'DONE');
    assert.deepEqual(state.scans, [
        { awb: '$333260100123456', ho: 'HO-015-TEST-1' },
    ]);
    assert.deepEqual(state.approvals, ['HO-015-TEST-1']);
});

void test('an uncertain batch does not stop the next batch which logs in afresh and never resubmits its predecessor', async (t) => {
    const { client, state } = await fixture(t);
    const first = await client.exclusive(() =>
        processCashlessBatch(
            batch(['UNKNOWN1', 'UNTRIED']),
            api(),
            new HybridCashlessPage(client),
        ),
    );
    assert.equal(first.status, 'UNKNOWN');
    const next = { ...batch(['TGNEW'], 2), fresh_session_required: true };
    const log = api();

    const result = await client.exclusive(() =>
        processCashlessBatch(next, log, new HybridCashlessPage(client)),
    );

    assert.equal(result.status, 'DONE');
    assert.equal(state.logins, 2);
    assert.equal(state.news, 2);
    assert.deepEqual(state.scans, [
        { awb: 'UNKNOWN1', ho: 'HO-015-TEST-1' },
        { awb: 'TGNEW', ho: 'HO-015-TEST-2' },
    ]);
    assert.deepEqual(state.approvals, ['HO-015-TEST-2']);
});

void test('the live APEX Actions icon CSV request and text-prefixed AWB export can be verified before approval', async (t) => {
    const { client, state } = await fixture(t, {
        plainCsv: true,
        textPrefix: true,
    });
    const log = api();
    const result = await client.exclusive(() =>
        processCashlessBatch(
            batch(['CM64041400789']),
            log,
            new HybridCashlessPage(client),
        ),
    );

    assert.equal(result.status, 'DONE');
    assert.deepEqual(
        log.events.find((event) => event.type === 'approval-start')
            .verified_awbs,
        ['CM64041400789'],
    );
    assert.deepEqual(state.approvals, ['HO-015-TEST-1']);
});

void test('verification recovery uses the same HO without creating or scanning again and checks every AWB', async (t) => {
    const { client, state } = await fixture(t, { extraCsv: true });
    const first = api();
    const original = batch(['CMRECOVER']);
    const held = await client.exclusive(() =>
        processCashlessBatch(original, first, new HybridCashlessPage(client)),
    );
    assert.equal(held.status, 'UNKNOWN');
    state.settings.extraCsv = false;
    const resumed = {
        ...original,
        status: 'VERIFYING',
        ho_number: 'HO-015-TEST-1',
        items: [{ id: 1, awb: 'CMRECOVER', status: 'ACCEPTED' }],
    };
    const log = api();

    const result = await client.exclusive(() =>
        processCashlessBatch(resumed, log, new HybridCashlessPage(client)),
    );

    assert.equal(result.status, 'DONE');
    assert.equal(state.news, 1);
    assert.equal(state.scans.length, 1);
    assert.deepEqual(state.approvals, ['HO-015-TEST-1']);
    assert.deepEqual(
        log.events.map((event) => event.type),
        ['approval-start', 'approved'],
    );
});

void test('verification recovery refuses a different active HO without creating scanning or approving', async (t) => {
    const { client, state } = await fixture(t);
    const log = api();
    await client.authenticate();

    const result = await client.exclusive(() =>
        processCashlessBatch(
            {
                ...batch(['CMRECOVER']),
                status: 'VERIFYING',
                ho_number: 'HO-015-OTHER',
                items: [{ id: 1, awb: 'CMRECOVER', status: 'ACCEPTED' }],
            },
            log,
            new HybridCashlessPage(client),
        ),
    );

    assert.equal(result.status, 'UNKNOWN');
    assert.equal(state.news, 0);
    assert.deepEqual(state.scans, []);
    assert.deepEqual(state.approvals, []);
    assert.deepEqual(
        log.events.map((event) => event.type),
        ['hold'],
    );
});

void test('an unapproved HO blocks a new batch until recovery verifies and approves the original HO', async (t) => {
    const { client, state } = await fixture(t, { extraCsv: true });
    await processCashlessBatch(
        batch(['CMOLD']),
        api(),
        new HybridCashlessPage(client),
    );
    state.settings.extraCsv = false;
    const blockedLog = api();
    const blocked = await processCashlessBatch(
        { ...batch(['CMNEXT'], 2), fresh_session_required: true },
        blockedLog,
        new HybridCashlessPage(client),
    );
    assert.equal(blocked.status, 'UNKNOWN');
    assert.match(
        blockedLog.events.find((event) => event.type === 'hold').message,
        /CASHLESS_PREVIOUS_HO/,
    );
    assert.equal(state.news, 1);
    assert.equal(state.scans.length, 1);
    assert.equal(state.approvals.length, 0);

    state.hos['HO-015-TEST-2'] = [];
    await client.page.goto(
        new URL(
            '/apex/f?p=113:80:1::NO:RP,80:P80_NO:HO-015-TEST-2',
            client.profile.loginUrl,
        ).toString(),
    );
    client.session = null;
    const recovery = api();
    const result = await processCashlessBatch(
        {
            ...batch(['CMOLD', 'CANCELLED1', 'UNTRIED']),
            status: 'VERIFYING',
            ho_number: 'HO-015-TEST-1',
            items: [
                { id: 1, awb: 'CMOLD', status: 'ACCEPTED' },
                { id: 2, awb: 'CANCELLED1', status: 'MARKETPLACE_CANCELLED' },
                { id: 3, awb: 'UNTRIED', status: 'CANCELLED' },
            ],
        },
        recovery,
        new HybridCashlessPage(client),
    );
    assert.equal(result.status, 'DONE');
    assert.deepEqual(
        recovery.events.find((event) => event.type === 'approval-start')
            .verified_awbs,
        ['CMOLD'],
    );
    assert.equal(state.news, 1);
    assert.equal(state.scans.length, 1);
    assert.deepEqual(state.approvals, ['HO-015-TEST-1']);

    assert.equal(
        (
            await processCashlessBatch(
                batch(['CMNEXT'], 3),
                api(),
                new HybridCashlessPage(client),
            )
        ).status,
        'DONE',
    );
    assert.equal(state.news, 2);
    assert.deepEqual(
        state.scans.map((entry) => entry.awb),
        ['CMOLD', 'CMNEXT'],
    );
});

void test('a lost approval acknowledgment can be confirmed by reading the same HO without another Approve request', async (t) => {
    const { client, state } = await fixture(t);
    const original = batch(['CMCONFIRM']);
    const held = await client.exclusive(() =>
        processCashlessBatch(
            original,
            api({ failAt: 'approved' }),
            new HybridCashlessPage(client),
        ),
    );
    assert.equal(held.status, 'UNKNOWN');
    const log = api();

    const result = await client.exclusive(() =>
        processCashlessBatch(
            {
                ...original,
                status: 'CONFIRMING',
                ho_number: 'HO-015-TEST-1',
                items: [{ id: 1, awb: 'CMCONFIRM', status: 'ACCEPTED' }],
            },
            log,
            new HybridCashlessPage(client),
        ),
    );

    assert.equal(result.status, 'DONE');
    assert.equal(state.news, 1);
    assert.equal(state.scans.length, 1);
    assert.deepEqual(state.approvals, ['HO-015-TEST-1']);
    assert.deepEqual(
        log.events.map((event) => event.type),
        ['approved'],
    );
});

void test('confirmation never clicks Approve when the remote HO is still unapproved', async (t) => {
    const { client, state } = await fixture(t, { unconfirmedApproval: true });
    const original = batch(['CMCONFIRM']);
    await client.exclusive(() =>
        processCashlessBatch(original, api(), new HybridCashlessPage(client)),
    );
    const log = api();

    const result = await client.exclusive(() =>
        processCashlessBatch(
            {
                ...original,
                status: 'CONFIRMING',
                ho_number: 'HO-015-TEST-1',
                items: [{ id: 1, awb: 'CMCONFIRM', status: 'ACCEPTED' }],
            },
            log,
            new HybridCashlessPage(client),
        ),
    );

    assert.equal(result.status, 'UNKNOWN');
    assert.deepEqual(state.approvals, ['HO-015-TEST-1']);
    assert.deepEqual(
        log.events.map((event) => event.type),
        ['hold'],
    );
});
void test('duplicate missing and incomplete resi get their own results and zero accepted skips approval', async (t) => {
    const { client, state } = await fixture(t);
    const log = api();
    const result = await processCashlessBatch(
        batch(['DUP1', 'DUP2', 'MISSING1', 'DATA1']),
        log,
        new HybridCashlessPage(client),
    );
    assert.equal(result.status, 'FAILED');
    assert.equal(state.approvals.length, 0);
    assert.deepEqual(
        log.events
            .filter((e) => e.type === 'scan-result')
            .map((e) => e.outcome),
        ['PREVIOUSLY_ENTERED', 'PREVIOUSLY_ENTERED', 'NOT_FOUND', 'NEEDS_DATA'],
    );
});
for (const awb of ['LOST1', 'FAIL1', 'UNKNOWN1'])
    void test(`uncertain ${awb} holds the batch and prevents later AWBs or approval`, async (t) => {
        const { client, state } = await fixture(t);
        const log = api();
        const result = await processCashlessBatch(
            batch([awb, 'TGNEVER']),
            log,
            new HybridCashlessPage(client),
        );
        assert.equal(result.status, 'UNKNOWN');
        assert.equal(state.scans.length, 1);
        assert.equal(state.approvals.length, 0);
    });
void test('a slow reply exceeding timeout is unknown even when the server accepted the AWB', async (t) => {
    const { client, state } = await fixture(t, { delay: 600, timeout: 300 });
    const log = api();
    const result = await processCashlessBatch(
        batch(['SLOW1', 'TGNEVER']),
        log,
        new HybridCashlessPage(client),
    );
    assert.equal(result.status, 'UNKNOWN');
    assert.equal(state.scans.length, 1);
    assert.equal(state.approvals.length, 0);
});
void test('more than fifty accepted resi are verified through the full HO export', async (t) => {
    const { client, state } = await fixture(t);
    const log = api();
    const result = await processCashlessBatch(
        batch(Array.from({ length: 60 }, (_, i) => 'TG' + i)),
        log,
        new HybridCashlessPage(client),
    );
    assert.equal(result.status, 'DONE');
    assert.equal(state.scans.length, 60);
    assert.equal(state.approvals.length, 1);
});
for (const settings of [
    { extraCsv: true },
    { unconfirmedApproval: true },
    { lostApproval: true },
])
    void test(`unverified contents or approval cannot finish: ${JSON.stringify(settings)}`, async (t) => {
        const { client, state } = await fixture(t, settings);
        const log = api();
        const result = await processCashlessBatch(
            batch(['TG1']),
            log,
            new HybridCashlessPage(client),
        );
        assert.equal(result.status, 'UNKNOWN');
        assert(!log.events.some((e) => e.type === 'approved'));
        if (settings.extraCsv) assert.equal(state.approvals.length, 0);
        else assert.equal(state.approvals.length, 1);
    });
void test('a missing durable checkpoint prevents the next external side effect', async (t) => {
    const { client, state } = await fixture(t);
    const log = api({ failAt: 'scan-start' });
    const result = await processCashlessBatch(
        batch(['TG1']),
        log,
        new HybridCashlessPage(client),
    );
    assert.equal(result.status, 'UNKNOWN');
    assert.equal(state.scans.length, 0);
    assert.equal(state.approvals.length, 0);
});
void test('an exact Orion refusal is an exception without asserting the AWB exists', () => {
    assert.equal(
        cashlessOutcome('Connote ABCD sudah dientry di orion', 'ABCD'),
        'ORION_REJECTED',
    );
    assert.equal(
        cashlessOutcome('Connote OTHER sudah dientry di orion', 'ABCD'),
        'UNKNOWN',
    );
});

void test('marketplace cancellations are bound to the scanned AWB', () => {
    assert.equal(
        cashlessOutcome(
            'Connote CM87859076932 sudah dicancel oleh marketplace',
            'CM87859076932',
        ),
        'MARKETPLACE_CANCELLED',
    );
    assert.equal(
        cashlessOutcome(
            'Connote OTHER sudah dicancel oleh marketplace',
            'CM87859076932',
        ),
        'UNKNOWN',
    );
    assert.equal(
        cashlessOutcome(
            'Connote CM87859076932 sudah dicancel oleh marketplace?',
            'CM87859076932',
        ),
        'UNKNOWN',
    );
});

void test('a marketplace cancellation skips only that resi and approval verifies only accepted resi', async (t) => {
    const { client, state } = await fixture(t);
    const log = api();
    await processCashlessBatch(
        batch(['TG1', 'CANCELLED1', 'TG2']),
        log,
        new HybridCashlessPage(client),
    );
    assert.deepEqual(
        state.scans.map((scan) => scan.awb),
        ['TG1', 'CANCELLED1', 'TG2'],
    );
    assert.deepEqual(state.hos['HO-015-TEST-1'], ['TG1', 'TG2']);
    assert.equal(state.approvals.length, 1);
    assert.deepEqual(
        log.events
            .filter((event) => event.type === 'scan-result')
            .map((event) => event.outcome),
        ['ACCEPTED', 'MARKETPLACE_CANCELLED', 'ACCEPTED'],
    );
    assert(!log.events.some((event) => event.type === 'hold'));
});

void test('a batch containing only marketplace cancellations tries all resi without approving an empty HO', async (t) => {
    const { client, state } = await fixture(t);
    const result = await processCashlessBatch(
        batch(['CANCELLED1', 'CANCELLED2']),
        api(),
        new HybridCashlessPage(client),
    );
    assert.equal(result.status, 'FAILED');
    assert.equal(state.scans.length, 2);
    assert.equal(state.approvals.length, 0);
});

void test('Orion refusals do not prevent later scans and only accepted resi reach approval', async (t) => {
    const { client, state } = await fixture(t);
    const log = api();
    const result = await processCashlessBatch(
        batch(['ORION1', 'DUP1', 'TG2']),
        log,
        new HybridCashlessPage(client),
    );
    assert.equal(result.status, 'DONE');
    assert.deepEqual(
        state.scans.map((scan) => scan.awb),
        ['ORION1', 'DUP1', 'TG2'],
    );
    assert.deepEqual(state.hos['HO-015-TEST-1'], ['TG2']);
    assert.equal(state.approvals.length, 1);
    assert.deepEqual(
        log.events
            .filter((event) => event.type === 'scan-result')
            .map((event) => event.outcome),
        ['ORION_REJECTED', 'PREVIOUSLY_ENTERED', 'ACCEPTED'],
    );
});

void test('a batch of Orion refusals tries every resi without approval', async (t) => {
    const { client, state } = await fixture(t);
    const result = await processCashlessBatch(
        batch(['ORION1', 'ORION2']),
        api(),
        new HybridCashlessPage(client),
    );
    assert.equal(result.status, 'FAILED');
    assert.deepEqual(
        state.scans.map((scan) => scan.awb),
        ['ORION1', 'ORION2'],
    );
    assert.equal(state.approvals.length, 0);
});

for (const format of ['seconds', 'date']) {
    void test(`Retry-After ${format} is forwarded without replaying an uncertain scan`, async () => {
        const retryAfter =
            format === 'seconds'
                ? '180'
                : new Date(Date.now() + 180_000).toUTCString();
        const log = api();
        let scans = 0;
        const adapter = {
            async newHo() {
                return 'HO-RETRY-AFTER';
            },
            async scan() {
                scans++;
                const error = new Error('API_TRANSIENT: HTTP 429');
                error.retryAfter = retryAfter;
                throw error;
            },
        };
        await processCashlessBatch(batch(['CMTEST1', 'CMTEST2']), log, adapter);
        const hold = log.events.find((event) => event.type === 'hold');
        assert(
            hold.retry_after_seconds >= 150 && hold.retry_after_seconds <= 180,
        );
        assert.equal(scans, 1);
        assert(!log.events.some((event) => event.type === 'approval-start'));
    });
}
