<?php

namespace App\Actions\Reports;

use App\Models\JneReportAwb;
use App\Models\JneReportProfile;
use App\Models\JneShipment;
use App\Models\JneShipperAlias;
use Illuminate\Support\Collection;

class ResolveJneCustomers
{
    public function __construct(private SuggestJneCustomers $suggestions, private ResolveJneCustomerCodes $codes, private JneEvidenceScope $scope) {}

    /**
     * @param  Collection<int, JneReportAwb>  $sources
     * @return array<int, array{customer_id: ?int, status: string, method: string, note: string, evidence: list<array<string, mixed>>, candidates?: list<array<string, mixed>>}>
     */
    public function handle(Collection $sources): array
    {
        (new \Illuminate\Database\Eloquent\Collection($sources->all()))->loadMissing('reportJob:id,source,report_type,status,import_status');
        $accounts = JneReportProfile::where('source', 'apex')->where('report_type', 'apex')
            ->where('customer_mapping_mode', 'ACCOUNT_VERIFIED')->whereNotNull('customer_id')
            ->whereIn('customer_account', $sources->pluck('customer_account')->filter()->unique())
            ->with('customer:id,is_active')->get()->groupBy('customer_account');
        $aliases = collect();
        $keys = $sources->map(fn (JneReportAwb $source): string => hash('sha256', JneShipperAlias::normalize($source->shipper_name ?? '')))->unique();
        $groups = config('jne-reports.shipper_alias_groups', []);
        $keys = $keys->merge(array_map(fn (string $name): string => hash('sha256', JneShipperAlias::normalize($name)), array_filter(array_keys($groups), is_string(...))))->unique();
        foreach ($keys->chunk(500) as $chunk) {
            $aliases = $aliases->concat(JneShipperAlias::whereNotNull('mapping_key')->where('is_active', true)
                ->whereIn('alias_key', $chunk)->with('customer:id,is_active')->get());
        }
        $byKey = $aliases->groupBy('alias_key');
        $groupAwbs = $sources->filter(fn (JneReportAwb $source): bool => array_any($groups,
            fn (array $group): bool => str_contains(JneShipperAlias::normalize($source->shipper_name ?? ''), $group['word'])))->pluck('awb')->unique();
        $categories = $groupAwbs->isEmpty() ? collect() : JneShipment::whereIn('awb', $groupAwbs)->get(['awb', 'category', 'category_status'])->keyBy('awb');
        $resolved = [];
        $codes = $this->codes->handle($sources);
        foreach ($sources as $source) {
            $id = null;
            $status = 'UNMATCHED';
            $method = 'SHIPPER_NAME';
            $name = JneShipperAlias::normalize($source->shipper_name ?? '');
            $category = $categories->get($source->awb);
            $eligibleGroups = array_filter($groups, fn (array $group): bool => $source->reportJob?->source === 'apex'
                && (($category === null || $category->category_status === 'UNMATCHED')
                    ? preg_match('/^'.preg_quote($group['awb_prefix'], '/').'[0-9]+$/D', mb_strtoupper($source->awb)) === 1
                    : $category->category_status === 'MATCHED' && $category->category === $group['category'])
                && preg_match('/(?<![\p{L}\p{N}])'.preg_quote($group['word'], '/').'(?![\p{L}\p{N}])/u', $name) === 1);
            $matches = $byKey->get(hash('sha256', $name), collect())->filter(fn (JneShipperAlias $alias): bool => $alias->normalized_name === $name
                && (! isset($groups[$alias->normalized_name]) || isset($eligibleGroups[$alias->normalized_name])) && $this->scope->allows($alias, $source));
            foreach ($eligibleGroups as $registeredName => $group) {
                $matches = $matches->concat($byKey->get(hash('sha256', JneShipperAlias::normalize($registeredName)), collect())
                    ->filter(fn (JneShipperAlias $alias): bool => $this->scope->allows($alias, $source)))->unique('id');
            }
            if ($this->suggestions->isNonIdentifying($name)) {
                $matches = collect();
            }
            $ids = $matches->pluck('customer_id')->unique();
            $note = 'SHIPPER_NAME belum mempunyai alias customer aktif.';
            if ($ids->count() > 1) {
                $status = 'AMBIGUOUS';
                $note = 'Nama pengirim mengarah ke beberapa kode customer. Periksa daftar nama pengirim.';
            } elseif ($ids->count() === 1 && $matches->first()?->customer?->is_active) {
                $id = (int) $ids->first();
            }
            if ($id !== null) {
                $status = 'MATCHED';
                $note = 'Customer dikenali dari daftar nama pengirim milik customer.';
            }
            $resolved[$source->id] = ['customer_id' => $id, 'status' => $status, 'method' => $method, 'note' => $note,
                'evidence' => array_values($matches->map(fn (JneShipperAlias $alias): array => ['source_id' => $source->id, 'alias_id' => $alias->id, 'customer_id' => $alias->customer_id,
                    ...($alias->normalized_name === $name ? [] : ['registered_name' => $alias->normalized_name, 'match' => 'SHIPPER_GROUP',
                        'category' => $groups[$alias->normalized_name]['category'], 'awb_prefix' => $groups[$alias->normalized_name]['awb_prefix']])])->values()->all())];
            if ($code = $codes[$source->id] ?? null) {
                $decision = &$resolved[$source->id];
                $decision['evidence'] = [...$decision['evidence'], ...$code['evidence']];
                if ($code['status'] === 'CONFLICT' || ($code['status'] === 'MATCHED' && ($status === 'AMBIGUOUS' || ($id !== null && $id !== $code['customer_id'])))) {
                    $decision['customer_id'] = null;
                    $decision['status'] = 'CONFLICT';
                    $decision['note'] = 'Kode customer dan bukti nama pengirim bertentangan; perlu pemeriksaan.';
                } elseif ($code['status'] === 'MATCHED' || ($code['status'] === 'CANDIDATE' && $status === 'UNMATCHED')) {
                    $decision = [...$code, 'evidence' => $decision['evidence']];
                } elseif ($code['status'] === 'UNMATCHED' && $status === 'UNMATCHED') {
                    $decision['note'] = 'Kode sumber belum terdaftar; nama pengirim juga belum terverifikasi.';
                }
                unset($decision);
            }
            $accountMatches = $source->reportJob?->source === 'apex'
                ? $accounts->get($source->customer_account, collect())->filter(fn (JneReportProfile $profile): bool => $profile->customer?->is_active === true)
                : collect();
            if ($accountMatches->isNotEmpty()) {
                $decision = &$resolved[$source->id];
                $accountIds = $accountMatches->pluck('customer_id')->unique();
                $decision['evidence'] = [...$decision['evidence'], ...$accountMatches->map(fn (JneReportProfile $profile): array => [
                    'source_id' => $source->id, 'method' => 'ACCOUNT', 'column' => 'ID_ACCOUNT',
                    'account' => $source->customer_account, 'profile_id' => $profile->id, 'profile_version' => $profile->version,
                    'customer_id' => $profile->customer_id,
                ])->values()->all()];
                if ($accountIds->count() !== 1 || in_array($decision['status'], ['CONFLICT', 'AMBIGUOUS'], true)
                    || ($decision['status'] === 'MATCHED' && $decision['customer_id'] !== (int) $accountIds->first())) {
                    $decision['customer_id'] = null;
                    $decision['status'] = 'CONFLICT';
                    $decision['note'] = 'Pemilik nomor account bertentangan dengan bukti identitas customer; perlu pemeriksaan.';
                } else {
                    $decision['customer_id'] = (int) $accountIds->first();
                    $decision['status'] = 'MATCHED';
                    $decision['method'] = 'ACCOUNT';
                    $decision['note'] = 'ID_ACCOUNT sesuai pemilik account yang ditetapkan Admin pada pengaturan penarikan.';
                }
                unset($decision);
            }
        }

        return $resolved;
    }
}
