<?php

use App\Actions\Pickup\ReconcilePickupProcessing;
use App\Actions\Reports\ProjectJneShipments;
use App\Actions\Reports\ReviewJneExceptions;
use App\Jobs\RenderPickupAwbManifestJob;
use App\Models\Customer;
use App\Models\JneReportAwb;
use App\Models\JneShipment;
use App\Models\JneShipperAlias;
use App\Models\PickupCustomerReconciliation;
use App\Models\PickupPendingItem;
use App\Models\PickupRecord;
use App\Models\PickupTask;
use App\Models\ReportJob;
use Illuminate\Support\Facades\Queue;

require_once __DIR__.'/../Fixtures/pickup-automation.php';

beforeEach(function () {
    $this->travelTo('2026-10-01 16:51:48 UTC');
    config(['jne-reports.evidence_policies_enabled' => true, 'jne-reports.category_reconciliation_enabled' => false,
        'jne-reports.category_markers_enabled' => true, 'pickup.automation.enabled' => false]);
});

function storedPrefixPickupReport(string $shipper, int $count = 1, string $entryAt = '2026-10-01 16:16:00', string $status = 'COMPLETED'): ReportJob
{
    $job = ReportJob::factory()->create(['source' => 'hybrid', 'report_type' => 'combined', 'report_mode' => 'A',
        'status' => $status, 'import_status' => 'IMPORTED', 'date_from' => '2026-10-01', 'date_thru' => '2026-10-01']);
    for ($index = 0; $index < $count; $index++) {
        JneReportAwb::factory()->create(['report_job_id' => $job->id, 'source_row' => $index + 1,
            'awb' => '0101'.str_pad((string) ($job->id * 100 + $index), 12, '0', STR_PAD_LEFT),
            'shipper_name' => $shipper, 'entry_at' => $entryAt, 'reference' => null, 'raw_data' => ['QTY' => 3]]);
    }
    app(ProjectJneShipments::class)->handle($job->id);

    return $job->fresh();
}

test('seventeen registered prefix AWBs lock matching operational quantities without claiming source coverage', function () {
    Queue::fake([RenderPickupAwbManifestJob::class]);
    $fixture = pickupAutomationFixture(17, 0);
    $fixture['contract']->delete();
    storedPrefixPickupReport('4000 VANNY', 17);
    JneShipment::query()->update(['category' => null, 'category_status' => 'UNCONFIGURED']);

    $result = app(ReconcilePickupProcessing::class)->handle($fixture['task']->id);
    app(ReconcilePickupProcessing::class)->handle($fixture['task']->id);

    expect($result->status)->toBe('DONE');
    expect($result->locked_at)->not->toBeNull();
    expect(PickupCustomerReconciliation::sole()->status)->toBe('DONE');
    expect(PickupCustomerReconciliation::sole()->approval_snapshot['lock_basis'])->toBe('MATCHED_OPERATIONAL_AWBS');
    expect(PickupCustomerReconciliation::sole()->approval_snapshot['coverage']['required_for_lock'])->toBeFalse();
    expect($result->reasons)->toBe([]);
    expect($result->categories['manual_hybrid'])->toBe(['pop' => 17, 'received' => 17, 'expected' => 17, 'confirmed' => 17, 'shortfall' => 0, 'excess' => 0]);
    expect(JneShipment::where('pickup_task_id', $fixture['task']->id)->where('match_status', 'MATCHED')->count())->toBe(17);
    expect($result->evidence['coverage']['complete'])->toBeFalse();
    expect($fixture['task']->proof->manual_hybrid)->toBe(17);
    $this->assertDatabaseCount('pickup_awb_manifests', 1);
    $this->assertDatabaseCount('pickup_awb_manifest_items', 17);
    $this->assertDatabaseCount('pickup_processing_reconciliation_events', 1);
    Queue::assertPushed(RenderPickupAwbManifestJob::class, 1);
    $this->actingAs($fixture['admin'])->getJson(route('pickup-automation.show', $fixture['task']))
        ->assertOk()->assertJsonPath('reconciliation.status', 'DONE')
        ->assertJsonPath('reconciliation.reasons', [])
        ->assertJsonPath('reconciliation.evidence.coverage.complete', false);
});

test('verified suffix code aliases also fill a same day pickup', function () {
    $fixture = pickupAutomationFixture(1, 0);
    $fixture['contract']->delete();
    JneShipperAlias::factory()->create(['customer_id' => $fixture['customer']->id, 'shipper_name' => '4000A REGISTERED SENDER']);
    storedPrefixPickupReport('4000A CHANGED SENDER');

    expect(JneShipment::sole()->pickup_task_id)->toBe($fixture['task']->id);
    expect(JneShipment::sole()->match_status)->toBe('MATCHED');
});

test('a registered sender name fills and locks all twenty two AWBs without a numeric customer code', function () {
    Queue::fake([RenderPickupAwbManifestJob::class]);
    $fixture = pickupAutomationFixture(22, 0);
    $fixture['customer']->update(['name' => 'BRIK', 'customer_code' => 'CUST-BRIK']);
    $fixture['contract']->delete();
    JneShipperAlias::factory()->create(['customer_id' => $fixture['customer']->id, 'shipper_name' => 'PT BANGUN RANCANG INDONESIA KI']);
    storedPrefixPickupReport('PT BANGUN RANCANG INDONESIA KI', 22);

    $result = app(ReconcilePickupProcessing::class)->handle($fixture['task']->id);

    expect($result->status)->toBe('DONE')->and($result->locked_at)->not->toBeNull();
    expect(JneShipment::where('pickup_task_id', $fixture['task']->id)->where('match_status', 'MATCHED')->count())->toBe(22);
    expect(PickupCustomerReconciliation::sole()->categories['manual_hybrid']['confirmed'])->toBe(22);
    app(ReconcilePickupProcessing::class)->handle($fixture['task']->id);
    $this->assertDatabaseCount('pickup_awb_manifests', 1);
});

test('registered sender allocation keeps the operational date boundary and completed source requirement', function (string $entryAt, string $status, bool $linked) {
    $fixture = pickupAutomationFixture(1, 0);
    $fixture['customer']->update(['customer_code' => 'CUST-GLAMDEFAUX']);
    $fixture['contract']->delete();
    JneShipperAlias::factory()->create(['customer_id' => $fixture['customer']->id, 'shipper_name' => 'GLAMDEFAUX']);

    storedPrefixPickupReport('  glamdefaux  ', entryAt: $entryAt, status: $status);

    expect(JneShipment::sole()->pickup_task_id)->toBe($linked ? $fixture['task']->id : null);
})->with([
    '04:59 remains in the pickup day' => ['2026-10-01 21:59:00', 'COMPLETED', true],
    '05:00 belongs to the next pickup day' => ['2026-10-01 22:00:00', 'COMPLETED', false],
    'a failed source cannot allocate' => ['2026-10-01 16:16:00', 'NEEDS_ATTENTION', false],
]);

test('sender typos produce suggestions without silently attributing an AWB', function (string $name) {
    $fixture = pickupAutomationFixture(1, 0);
    $fixture['customer']->update(['customer_code' => 'CUST-GLAMDEFAUX']);
    JneShipperAlias::factory()->create(['customer_id' => $fixture['customer']->id, 'shipper_name' => 'GLAMDEFAUX']);

    storedPrefixPickupReport($name);

    $shipment = JneShipment::sole();
    expect($shipment->pickup_task_id)->toBeNull()->and($shipment->customer_id)->toBeNull();
    expect(array_column($shipment->customer_match_candidates, 'customer_id'))->toContain($fixture['customer']->id);
})->with(['GLAMDAEFAUX', 'GLAMDEAFAUX', 'GLAMDEFAIX', 'GLAMFDEFAUX', 'GLAMDEFUAX']);

test('a typo near two registered customers remains a choice instead of an automatic assignment', function () {
    $fixture = pickupAutomationFixture(1, 0);
    $other = Customer::factory()->create(['customer_code' => 'CUST-OTHER']);
    JneShipperAlias::factory()->create(['customer_id' => $fixture['customer']->id, 'shipper_name' => 'GLAMDEFAUX']);
    JneShipperAlias::factory()->create(['customer_id' => $other->id, 'shipper_name' => 'GLAMDEFAUY']);

    storedPrefixPickupReport('GLAMDEFAUZ');

    $shipment = JneShipment::sole();
    expect($shipment->customer_id)->toBeNull()->and($shipment->pickup_task_id)->toBeNull();
    expect(array_column($shipment->customer_match_candidates, 'customer_id'))->toContain($fixture['customer']->id, $other->id);
});

test('a supporting alias preserves a reviewed pickup only while its operational date still agrees', function (string $entryAt, string $expectedStatus) {
    $fixture = pickupAutomationFixture(1, 0);
    $fixture['customer']->update(['customer_code' => 'CUST-BRIK']);
    $job = storedPrefixPickupReport('PT BANGUN RANCANG INDONESIA KI');
    $shipment = JneShipment::sole();
    app(ReviewJneExceptions::class)->handle($fixture['admin'], [
        'items' => [$shipment->only(['id', 'version'])],
        'group_key' => ReviewJneExceptions::groupKey($shipment),
        'action' => 'CONFIRM', 'customer_id' => $fixture['customer']->id,
        'pickup_reference' => $fixture['task']->reference, 'reason' => 'Pemilik dan buku pickup sudah diperiksa.',
    ]);
    $reviewHash = $shipment->fresh()->identity_review_hash;
    JneShipperAlias::factory()->create(['customer_id' => $fixture['customer']->id, 'shipper_name' => 'PT BANGUN RANCANG INDONESIA KI']);
    $shipment->latestSource->update(['entry_at' => $entryAt]);

    app(ProjectJneShipments::class)->handle($job->id);

    expect($shipment->fresh()->match_status)->toBe($expectedStatus)
        ->and($shipment->fresh()->pickup_task_id)->toBe($fixture['task']->id)
        ->and($shipment->fresh()->identity_review_hash)->toBe($reviewHash);
})->with([
    'verified alias agrees with reviewed date' => ['2026-10-01 16:16:00', 'MATCHED'],
    'new source date conflicts with reviewed date' => ['2026-10-01 22:00:00', 'CONFLICT'],
]);

test('a newly recognized base code suffix fills the verified pickup in its retail day', function () {
    $fixture = pickupAutomationFixture(1, 0);
    $fixture['contract']->delete();
    storedPrefixPickupReport('4000C OTHER SENDER');

    expect(JneShipment::sole()->pickup_task_id)->toBe($fixture['task']->id);
    expect(JneShipment::sole()->match_status)->toBe('MATCHED');
});

test('prefix date allocation respects the five AM retail boundary', function (string $entryAt, bool $linked) {
    $fixture = pickupAutomationFixture(1, 0);
    $fixture['contract']->delete();
    storedPrefixPickupReport('4000 VANNY', entryAt: $entryAt);

    expect(JneShipment::sole()->pickup_task_id)->toBe($linked ? $fixture['task']->id : null);
})->with([
    '04:59 belongs to previous retail day' => ['2026-10-01 21:59:00', true],
    '05:00 starts next retail day' => ['2026-10-01 22:00:00', false],
    'previous day is never borrowed' => ['2026-09-30 16:16:00', false],
]);

test('multiple same day pickups wait for bucket reconciliation after projection', function () {
    $fixture = pickupAutomationFixture(1, 0);
    $fixture['contract']->delete();
    $other = PickupTask::factory()->create(['customer_id' => $fixture['customer']->id, 'status' => 'PICKED_UP']);
    PickupRecord::factory()->create(['pickup_task_id' => $other->id]);
    storedPrefixPickupReport('4000 VANNY');

    expect(JneShipment::sole()->pickup_task_id)->toBeNull();
    expect(JneShipment::sole()->match_status)->toBe('AMBIGUOUS');
});

test('failed source reports never establish a prefix date allocation', function () {
    $fixture = pickupAutomationFixture(1, 0);
    $fixture['contract']->delete();
    storedPrefixPickupReport('4000 VANNY', status: 'NEEDS_ATTENTION');

    expect(JneShipment::sole()->customer_id)->toBe($fixture['customer']->id);
    expect(JneShipment::sole()->pickup_task_id)->toBeNull();
});

test('pending items block an automatic prefix date allocation', function () {
    $fixture = pickupAutomationFixture(1, 0);
    $fixture['contract']->delete();
    $previous = PickupTask::factory()->create(['customer_id' => $fixture['customer']->id, 'status' => 'PICKED_UP']);
    PickupRecord::factory()->create(['pickup_task_id' => $previous->id, 'picked_up_at' => '2026-09-30 16:00:00']);
    PickupPendingItem::factory()->create(['pickup_task_id' => $previous->id, 'status' => 'PENDING']);
    storedPrefixPickupReport('4000 VANNY');

    expect(JneShipment::sole()->pickup_task_id)->toBeNull();
});
