<?php

namespace App\Actions\Pickup;

use App\Actions\Reports\QueryShipmentMonitoring;
use App\Models\Customer;
use App\Models\JneShipment;
use App\Models\PickupRecord;
use App\Models\PickupTask;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder as EloquentBuilder;
use Illuminate\Database\Query\Builder;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Facades\DB;

class QueryCustomerPortal
{
    /** @param array<string, mixed> $filters
     * @return array<string, mixed>
     */
    public function filters(array $filters): array
    {
        $today = CarbonImmutable::today('Asia/Jakarta');
        $from = $filters['date_from'] ?? $today->startOfMonth()->toDateString();
        $to = $filters['date_to'] ?? max($from, $today->toDateString());
        abort_if($to < $from, 422, 'Tanggal akhir harus sesudah tanggal mulai.');

        return ['date_from' => $from, 'date_to' => $to, 'q' => $filters['q'] ?? '', 'status' => $filters['status'] ?? '', 'category' => $filters['category'] ?? '', 'sla' => $filters['sla'] ?? ''];
    }

    public function shipments(Customer $customer): Builder
    {
        return DB::table('jne_shipments as s')->join('jne_report_awbs as a', 'a.id', '=', 's.latest_report_awb_id')
            ->leftJoin('pickup_tasks as p', function ($join) use ($customer): void {
                $join->on('p.id', '=', 's.pickup_task_id')->where('p.customer_id', $customer->id)->where('s.match_status', 'MATCHED');
            })->leftJoin('pickup_records as r', function ($join): void {
                $join->on('r.pickup_task_id', '=', 'p.id')->whereNotNull('r.finalized_at');
            })
            ->where('s.customer_id', $customer->id)->where('s.customer_match_status', 'MATCHED');
    }

    /** @return literal-string */
    public function amountSql(): string
    {
        $cod = DB::getDriverName() === 'sqlite' ? "json_extract(a.raw_data, '$.COD_FLAG')" : "JSON_UNQUOTE(JSON_EXTRACT(a.raw_data, '$.COD_FLAG'))";

        return "CASE WHEN (s.category_status = 'MATCHED' AND s.category = 'cashless_hybrid') OR UPPER(TRIM($cod)) = 'Y' THEN 0 WHEN s.category_status = 'MATCHED' AND s.category IN ('manual_hybrid','css_orion') AND UPPER(TRIM($cod)) = 'N' THEN a.amount_cents ELSE NULL END";
    }

    /** @param array<string, mixed> $filters */
    private function period(Builder $query, string $column, array $filters): Builder
    {
        return $query->where($column, '>=', CarbonImmutable::parse($filters['date_from'], 'Asia/Jakarta')->utc()->format('Y-m-d H:i:s'))
            ->where($column, '<', CarbonImmutable::parse($filters['date_to'], 'Asia/Jakarta')->addDay()->utc()->format('Y-m-d H:i:s'));
    }

    /** @param array<string, mixed> $filters
     * @return array<string, mixed>
     */
    public function summary(Customer $customer, array $filters): array
    {
        $query = $this->period($this->shipments($customer), 'r.picked_up_at', $filters);
        $sla = $this->slaRows((clone $query)->whereIn('s.tracking_status', ['IN_TRANSIT', 'EXCEPTION']));
        $cod = DB::getDriverName() === 'sqlite' ? "json_extract(a.raw_data, '$.COD_FLAG')" : "JSON_UNQUOTE(JSON_EXTRACT(a.raw_data, '$.COD_FLAG'))";
        $row = $query->leftJoinSub($sla, 'sla', 'sla.id', '=', 's.id')->selectRaw("COUNT(*) AS total,
            SUM(CASE WHEN s.tracking_status='DELIVERED' THEN 1 ELSE 0 END) AS delivered,
            SUM(CASE WHEN s.tracking_status='DELIVERED' THEN 0 ELSE 1 END) AS active,
            SUM(CASE WHEN s.tracking_status <> 'DELIVERED' AND sla.sla_status = 'ON_TIME' THEN 1 ELSE 0 END) AS active_on_sla,
            SUM(CASE WHEN s.tracking_status <> 'DELIVERED' AND sla.sla_status = 'OVER_SLA' THEN 1 ELSE 0 END) AS active_over_sla,
            SUM(CASE WHEN s.category_status = 'MATCHED' AND s.category IN ('manual_hybrid', 'css_orion') THEN 1 ELSE 0 END) AS manual,
            SUM(CASE WHEN s.category_status = 'MATCHED' AND s.category = 'cashless_hybrid' THEN 1 ELSE 0 END) AS cashless,
            SUM(CASE WHEN s.category_status = 'MATCHED' AND s.category IN ('manual_hybrid', 'css_orion') AND UPPER(TRIM($cod)) = 'Y' THEN 1 ELSE 0 END) AS cod,
            SUM(CASE WHEN s.category_status = 'MATCHED' AND s.category IN ('manual_hybrid', 'css_orion') AND UPPER(TRIM($cod)) = 'N' THEN 1 ELSE 0 END) AS non_cod,
            MAX(s.last_observed_at) AS updated_at")->first();
        $pickups = $this->period(DB::table('pickup_tasks as p')->join('pickup_records as r', 'r.pickup_task_id', '=', 'p.id')->where('p.customer_id', $customer->id)->whereNotNull('r.finalized_at'), 'r.picked_up_at', $filters)->count();

        $recent = $this->pickupQuery($customer, $filters)->limit(5)->get();
        $amounts = $this->pickupAmounts($customer, array_values($recent->map(fn (PickupTask $task): int => $task->id)->all()));

        return ['total' => (int) $row->total, 'pickups' => $pickups, 'delivered' => (int) $row->delivered, 'active' => (int) $row->active,
            'active_sla' => ['on_sla' => (int) $row->active_on_sla, 'over_sla' => (int) $row->active_over_sla,
                'unknown' => (int) $row->active - (int) $row->active_on_sla - (int) $row->active_over_sla],
            'by_status' => [['status' => 'DELIVERED', 'total' => (int) $row->delivered], ['status' => 'IN_TRANSIT', 'total' => (int) $row->active]],
            'groups' => ['manual' => (int) $row->manual, 'cashless' => (int) $row->cashless, 'cod' => (int) $row->cod, 'non_cod' => (int) $row->non_cod,
                'cod_unknown' => (int) $row->manual - (int) $row->cod - (int) $row->non_cod],
            'recent_pickups' => $recent->map(fn (PickupTask $task): array => $this->pickupRow($task, $amounts[$task->id] ?? null))->all(),
            'updated_at' => $row->updated_at];
    }

    /** @param array<string, mixed> $filters
     * @return LengthAwarePaginator<int, object>
     */
    public function monitoring(Customer $customer, array $filters, ?int $taskId = null): LengthAwarePaginator
    {
        $query = $this->shipments($customer);
        if ($taskId !== null) {
            $query->where('s.pickup_task_id', $taskId)->where('s.match_status', 'MATCHED');
        } else {
            $this->period($query, 'r.picked_up_at', $filters);
        }
        if ($filters['q'] !== '') {
            $search = '%'.addcslashes($filters['q'], '%_\\').'%';
            $query->where(fn (Builder $q) => $q->where('s.awb', 'like', $search)->orWhere('a.shipper_name', 'like', $search)->orWhere('a.consignee_name', 'like', $search));
        }
        if (($filters['status'] ?? '') === 'DELIVERED') {
            $query->where('s.tracking_status', 'DELIVERED');
        } elseif (($filters['status'] ?? '') === 'IN_TRANSIT') {
            $query->where(fn (Builder $status) => $status->where('s.tracking_status', '<>', 'DELIVERED')->orWhereNull('s.tracking_status'));
        }
        foreach (['category' => 's.category'] as $filter => $column) {
            if ($filters[$filter] !== '') {
                $query->where($column, $filters[$filter]);
            }
        }

        $scope = clone $query;
        $filterSla = ($filters['sla'] ?? '') !== '';
        if ($filterSla) {
            $query->where(fn (Builder $status) => $status->where('s.tracking_status', '<>', 'DELIVERED')->orWhereNull('s.tracking_status'));
            $query->joinSub($this->slaRows(clone $query), 'sla', 'sla.id', '=', 's.id');
            if ($filters['sla'] === 'UNKNOWN') {
                $query->whereNotIn('sla.sla_status', ['ON_TIME', 'OVER_SLA']);
            } else {
                $query->where('sla.sla_status', $filters['sla']);
            }
        }

        $query->select(['s.id', 's.awb', 's.category', 's.last_observed_at', 'a.shipper_name', 'a.consignee_name', 'a.service', 'a.entry_at', 'r.picked_up_at', 'p.reference as pickup_reference', 'p.id as pickup_id'])
            ->selectRaw("CASE WHEN s.tracking_status = 'DELIVERED' THEN 'DELIVERED' ELSE 'IN_TRANSIT' END AS tracking_status")
            ->selectRaw($this->amountSql().' AS amount_cents');
        if ($filterSla) {
            $query->addSelect('sla.m_etd as etd_days')->selectRaw("CASE WHEN sla.sla_status IN ('ON_TIME', 'OVER_SLA') THEN sla.sla_status ELSE 'UNKNOWN' END AS sla_status");
        }
        $page = $query->orderByDesc('r.picked_up_at')->orderByDesc('s.id')->paginate(20)->withQueryString();
        if ($filterSla || $page->isEmpty()) {
            return $page;
        }
        $grades = $this->slaRows($scope->whereIn('s.id', $page->pluck('id')->all()))->get()->keyBy('id');

        $page->getCollection()->each(function (\stdClass $row) use ($grades): void {
            $grade = $grades->get($row->id);
            $row->sla_status = in_array($grade?->sla_status, ['ON_TIME', 'OVER_SLA'], true) ? $grade->sla_status : 'UNKNOWN';
            $row->etd_days = $grade?->m_etd;
        });

        return $page;
    }

    private function slaRows(Builder $query): Builder
    {
        $scope = JneShipment::query()->whereIn('jne_shipments.id', (clone $query)->select('s.id'));
        $population = app(QueryShipmentMonitoring::class)->population($scope);

        return DB::query()->fromSub($population, 'portal_sla')->select(['id', 'sla_status', 'm_etd']);
    }

    /** @param array<string, mixed> $filters
     * @return LengthAwarePaginator<int, mixed>
     */
    public function history(Customer $customer, array $filters): LengthAwarePaginator
    {
        $tasks = $this->pickupQuery($customer, $filters)->paginate(20)->withQueryString();
        $amounts = $this->pickupAmounts($customer, array_values($tasks->getCollection()->map(fn (PickupTask $task): int => $task->id)->all()));

        return $tasks->through(fn (PickupTask $task): array => $this->pickupRow($task, $amounts[$task->id] ?? null));
    }

    /** @param array<string, mixed> $filters
     * @return EloquentBuilder<PickupTask>
     */
    private function pickupQuery(Customer $customer, array $filters): EloquentBuilder
    {
        return PickupTask::where('customer_id', $customer->id)->whereHas('proof', function ($proof) use ($filters): void {
            $proof->whereNotNull('finalized_at')->where('picked_up_at', '>=', CarbonImmutable::parse($filters['date_from'], 'Asia/Jakarta')->utc())
                ->where('picked_up_at', '<', CarbonImmutable::parse($filters['date_to'], 'Asia/Jakarta')->addDay()->utc());
        })->when($filters['q'] !== '', fn ($q) => $q->where('reference', 'like', '%'.addcslashes($filters['q'], '%_\\').'%'))
            ->with(['assignedStaff:id,name', 'proof.revisions', 'handoverItem.revisions', 'processingReconciliation'])
            ->orderByDesc(PickupRecord::select('picked_up_at')->whereColumn('pickup_records.pickup_task_id', 'pickup_tasks.id')->limit(1))->orderByDesc('id');
    }

    /** @return LengthAwarePaginator<int, object> */
    public function shipmentHistory(JneShipment $shipment): LengthAwarePaginator
    {
        return DB::table('jne_shipment_observations as o')->join('jne_report_awbs as a', 'a.id', '=', 'o.jne_report_awb_id')
            ->where('o.jne_shipment_id', $shipment->id)->where('a.awb', $shipment->awb)
            ->groupBy('o.status_signature', 'o.tracking_status', 'a.status_web', 'a.status_pod')
            ->select(['a.status_web as description', 'a.status_pod as pod'])
            ->selectRaw("CASE WHEN o.tracking_status = 'DELIVERED' THEN 'DELIVERED' ELSE 'IN_TRANSIT' END AS status")
            ->selectRaw('MAX(a.source_status_at) AS status_at, MAX(o.observed_at) AS observed_at')
            ->orderByDesc('observed_at')->orderBy('o.status_signature')->paginate(20)->withQueryString();
    }

    /** @param list<int> $ids
     * @return array<int, \stdClass>
     */
    public function pickupAmounts(Customer $customer, array $ids): array
    {
        $amount = $this->amountSql();

        return $this->shipments($customer)->whereIn('s.pickup_task_id', $ids)->where('s.match_status', 'MATCHED')
            ->groupBy('s.pickup_task_id')->selectRaw("s.pickup_task_id, COUNT(*) AS awbs, COUNT($amount) AS amount_known, SUM($amount) AS amount_cents")
            ->get()->keyBy('pickup_task_id')->all();
    }

    /** @return array<string, mixed> */
    public function pickupRow(PickupTask $task, ?\stdClass $amount): array
    {
        $proof = $task->proof;
        $counts = $proof?->effectiveValues() ?? [];
        $total = array_sum(array_intersect_key($counts, array_flip(['manual_hybrid', 'cashless_hybrid', 'css_orion'])));
        $handover = $task->handoverItem?->effectiveValues();

        return ['id' => $task->id, 'reference' => $task->reference, 'picked_up_at' => $proof?->picked_up_at?->toIso8601String(), 'staff' => $task->assignedStaff?->name,
            'manual' => (int) ($counts['manual_hybrid'] ?? 0), 'cashless' => (int) ($counts['cashless_hybrid'] ?? 0), 'orion' => (int) ($counts['css_orion'] ?? 0), 'total' => $total,
            'awb_count' => (int) ($amount->awbs ?? 0), 'amount_cents' => $amount?->amount_cents === null ? null : (int) $amount->amount_cents,
            'amount_complete' => $proof?->finalized_at !== null && (int) ($amount->awbs ?? 0) === $total && (int) ($amount->amount_known ?? 0) === $total,
            'handover_status' => $handover['status'] ?? 'PENDING', 'reconciliation_status' => $task->processingReconciliation?->locked_at ? 'Selesai' : 'Dalam proses'];
    }
}
