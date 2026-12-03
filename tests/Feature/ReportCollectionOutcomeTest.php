<?php

use App\Models\ReportJob;
use App\Models\User;
use Inertia\Testing\AssertableInertia as Assert;

test('run history distinguishes empty and incomplete evidence from technical failures without changing the job', function (array $attributes, string $kind) {
    $job = ReportJob::factory()->create($attributes);
    $admin = User::factory()->create(['role' => 'admin_supervisor']);

    $this->actingAs($admin)->get(route('report-runs.index', ['run_id' => $job->id]))
        ->assertOk()->assertInertia(fn (Assert $page) => $page
        ->where('runs.data.0.result_kind', $kind)
        ->where('runs.data.0.status', $attributes['status'])
        ->where('runs.data.0.error_message', $attributes['error_message'] ?? null)
        ->missing('runs.data.0.parameters'));

    expect($job->fresh()->status)->toBe($attributes['status']);
    $this->assertDatabaseCount('report_job_events', 0);
})->with([
    'verified empty period' => [['status' => 'NO_DATA', 'row_count' => 0, 'awb_count' => 0], 'EMPTY'],
    'empty active refresh selection' => [['status' => 'NO_DATA', 'report_type' => 'unresolved'], 'EMPTY'],
    'one empty day is not an empty date range' => [['status' => 'NEEDS_ATTENTION', 'error_message' => 'APEX_PARTIAL_NO_DATA: Only the first day is empty.'], 'INCOMPLETE'],
    'login failure' => [['status' => 'NEEDS_ATTENTION', 'source' => 'nuralamt', 'report_type' => 'cashless', 'error_message' => 'HYBRID_LOGIN: Login gagal.'], 'FAILED'],
    'download timeout with no row count' => [['status' => 'FAILED', 'error_message' => 'HYBRID_DOWNLOAD_TIMEOUT: Unduhan gagal.'], 'FAILED'],
    'filter error mentioning empty data is still a failure' => [['status' => 'NEEDS_ATTENTION', 'error_message' => 'HYBRID_FILTER: No Data Found belum terkonfirmasi.'], 'FAILED'],
    'zero count alone does not prove successful collection' => [['status' => 'FAILED', 'row_count' => 0, 'awb_count' => 0, 'error_message' => 'CSV_INVALID: Empty file.'], 'FAILED'],
    'retained error during scheduled retry is not a final failure' => [['status' => 'RETRY_WAIT', 'error_message' => 'DOWNLOAD_TIMEOUT: sementara.'], 'PENDING'],
    'stored CSV with import failure' => [['status' => 'COMPLETED', 'import_status' => 'FAILED'], 'FAILED'],
    'completed projection' => [['status' => 'COMPLETED', 'import_status' => 'IMPORTED', 'projection_status' => 'PROJECTED'], 'SUCCESS'],
]);

test('Hybrid source history distinguishes a verified zero-row export from absent counts and failed exports', function () {
    $parent = ReportJob::factory()->create(['source' => 'hybrid', 'report_type' => 'combined', 'status' => 'COLLECTING_SOURCES']);
    foreach ([
        ['status' => 'SOURCE_SAVED', 'source_row_count' => 0, 'awb_count' => 0],
        ['status' => 'SOURCE_SAVED', 'source_row_count' => null, 'awb_count' => null],
        ['status' => 'NEEDS_ATTENTION', 'source_row_count' => 0, 'awb_count' => 0, 'error_message' => 'HYBRID_CSV: Invalid.'],
    ] as $attributes) {
        ReportJob::factory()->create([...$attributes, 'source' => 'roberto', 'report_type' => 'manual', 'hybrid_batch_id' => $parent->id]);
    }

    $this->actingAs(User::factory()->create(['role' => 'admin_supervisor']))
        ->get(route('report-runs.index', ['run_id' => $parent->id]))
        ->assertInertia(fn (Assert $page) => $page
            ->where('runs.data.0.result_kind', 'PENDING')
            ->where('runs.data.0.sources.0.result_kind', 'EMPTY')
            ->where('runs.data.0.sources.1.result_kind', 'SUCCESS')
            ->where('runs.data.0.sources.2.result_kind', 'FAILED'));
});
