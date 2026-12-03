<?php

namespace App\Actions\Reports;

use App\Jobs\SyncJneCustomerMappings;
use App\Models\JneMappingRun;
use App\Models\JneShipment;
use App\Models\JneShipperAlias;

class QueueJneCustomerMappings
{
    /** @param list<string> $normalizedNames */
    public function handle(array $normalizedNames, int $actorId, bool $all = false): JneMappingRun
    {
        foreach (array_intersect_key(config('jne-reports.shipper_alias_groups', []), array_flip($normalizedNames)) as $group) {
            $names = JneShipment::join('jne_report_awbs as group_source', 'group_source.id', '=', 'jne_shipments.latest_report_awb_id')
                ->where(fn ($query) => $query->where('jne_shipments.awb', 'like', $group['awb_prefix'].'%')
                    ->orWhere(fn ($category) => $category->where('jne_shipments.category', $group['category'])->where('jne_shipments.category_status', 'MATCHED')))
                ->where('group_source.shipper_name', 'like', '%'.$group['word'].'%')
                ->distinct()->pluck('group_source.shipper_name')->map(fn (string $name): string => JneShipperAlias::normalize($name))->all();
            $normalizedNames = [...$normalizedNames, ...$names];
        }
        $run = JneMappingRun::create([
            'normalized_names' => array_values(array_unique($normalizedNames)),
            'created_by' => $actorId, 'upper_id' => JneShipment::max('id') ?? 0,
            ...($all ? ['reapply_all' => true] : []),
        ]);
        SyncJneCustomerMappings::dispatch($run->id)->afterCommit();

        return $run;
    }
}
