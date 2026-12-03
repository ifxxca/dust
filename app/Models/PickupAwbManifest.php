<?php

namespace App\Models;

use Carbon\CarbonImmutable;
use Database\Factories\PickupAwbManifestFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * @property array{customer_id: int, customer_name: string, customer_code: string|null, reference: string, pickup_date: string, categories: array<string, mixed>, unit: string, template_version: int, pickup_task_ids?: list<int>, pickup_references?: list<string>, shipment_details?: array<string, array{shipper_name?: string|null, consignee_address?: string|null, consignee_district?: string|null, destination_code?: string|null, district_status?: string, cod_flag?: string|null, amount_cents?: int|null}>, closure?: array<string, mixed>} $snapshot
 * @property array<string, string>|null $checksums
 */
class PickupAwbManifest extends Model
{
    /** @use HasFactory<PickupAwbManifestFactory> */
    use HasFactory;

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['snapshot' => 'array', 'checksums' => 'array', 'revision' => 'integer', 'render_attempts' => 'integer', 'next_render_at' => 'immutable_datetime'];
    }

    public function downloadFilename(string $format): string
    {
        $customer = preg_replace('/[^A-Za-z0-9 .,&()_@+-]+/', ' ', Str::ascii($this->snapshot['customer_name'])) ?? '';
        $customer = rtrim(Str::limit(Str::squish($customer), 100, ''), ' .') ?: 'Customer';
        $pickupDate = CarbonImmutable::createFromFormat('!Y-m-d', $this->snapshot['pickup_date']);
        $pickupDate->locale('id');
        $date = $pickupDate->translatedFormat('j F Y');

        return 'Rekap Resi - '.$customer.' - '.$date.' - v'.$this->revision.'.'.$format;
    }

    /** @return BelongsTo<PickupTask, $this> */
    public function pickup(): BelongsTo
    {
        return $this->belongsTo(PickupTask::class, 'pickup_task_id');
    }

    /** @return HasMany<PickupAwbDelivery, $this> */
    public function deliveries(): HasMany
    {
        return $this->hasMany(PickupAwbDelivery::class);
    }
}
