<?php

namespace App\Models;

use Carbon\CarbonImmutable;
use Database\Factories\PickupCustomerReconciliationFactory;
use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

/**
 * @property array<string, array<string, int|null>>|null $categories
 * @property array{mode: string, included_awbs: list<array<string, mixed>>, categories: array<string, array<string, int|null>>, members: list<array{id: int}>, reviewer: array{id: int|null, name: string}, customer: array<string, mixed>, exception?: array<string, mixed>, version: int, material_fingerprint?: string, ...<string, mixed>}|null $approval_snapshot
 * @property list<string>|null $reasons
 * @property array{pickup_task_ids?: list<int>, shipments?: list<array<string, mixed>>, ...<string, mixed>}|null $evidence
 */
class PickupCustomerReconciliation extends Model
{
    /** @use HasFactory<PickupCustomerReconciliationFactory> */
    use HasFactory;

    protected $guarded = ['id'];

    protected $hidden = ['approval_snapshot', 'post_lock_change'];

    /** @return Attribute<CarbonImmutable, string|\DateTimeInterface> */
    protected function businessDate(): Attribute
    {
        return Attribute::make(get: fn (string $date): CarbonImmutable => CarbonImmutable::parse($date)->startOfDay(),
            set: fn (string|\DateTimeInterface $date): string => CarbonImmutable::parse($date)->toDateString());
    }

    protected function casts(): array
    {
        return ['approval_snapshot' => 'array', 'post_lock_change' => 'array', 'categories' => 'array', 'reasons' => 'array', 'evidence' => 'array', 'pickup_count' => 'integer', 'revision' => 'integer', 'locked_at' => 'immutable_datetime', 'evaluated_at' => 'immutable_datetime'];
    }
}
