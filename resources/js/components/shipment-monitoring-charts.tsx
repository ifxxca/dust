import { useId, useState } from 'react';
import { Link } from '@inertiajs/react';
import {
    Area,
    AreaChart,
    Bar,
    BarChart,
    CartesianGrid,
    XAxis,
    YAxis,
} from 'recharts';
import {
    OperationalPanel,
    opDate,
} from '@/components/operational-dashboard-charts';
import {
    ChartContainer,
    ChartTooltip,
    ChartTooltipContent,
    ChartLegend,
    ChartLegendContent,
    type ChartConfig,
} from '@/components/ui/chart';
import { NativeSelect } from '@/components/ui/native-select';
import { Disclosure, DisclosureSummary } from '@/components/ui/disclosure';
import { Label } from '@/components/ui/label';
import {
    Table,
    TableBody,
    TableCaption,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { trackingNumber } from '@/components/shipment-monitoring-ui';
import {
    attentionCategories,
    type TrackingFilters,
} from '@/lib/shipment-monitoring';
import { trackingLabels } from '@/lib/jne-monitoring';
import { attention } from '@/routes/shipment-monitoring';
import type { MonitoringSummary } from '@/types/shipment-monitoring';

export type ShipmentTrendRow = {
    date: string;
    entered: number;
    delivered: number;
};

const trendConfig = {
    entered: { label: 'AWB masuk', color: 'var(--primary)' },
    delivered: { label: 'Terkirim', color: 'var(--success)' },
} satisfies ChartConfig;

export function ShipmentTrend({ data }: { data: ShipmentTrendRow[] }) {
    const [days, setDays] = useState('14');
    const id = useId();
    const rows = data.slice(-Number(days));
    return (
        <OperationalPanel
            title="Tren Pengiriman"
            className="h-full"
            action={
                <div className="flex items-center gap-2">
                    <Label htmlFor={id} className="sr-only">
                        Rentang tren pengiriman
                    </Label>
                    <NativeSelect
                        id={id}
                        value={days}
                        onChange={(event) => setDays(event.target.value)}
                    >
                        <option value="7">7 hari terakhir</option>
                        <option value="14">14 hari terakhir</option>
                    </NativeSelect>
                </div>
            }
        >
            <p className="text-xs text-muted-foreground">
                Volume AWB masuk dan terkirim · hari operasional WIB
            </p>
            {rows.length ? (
                <>
                    <ChartContainer
                        config={trendConfig}
                        className="mt-3 h-48 w-full"
                        aria-label="Tren AWB masuk dan terkirim dalam periode terpilih"
                    >
                        <AreaChart
                            accessibilityLayer
                            data={rows}
                            margin={{ left: 0, right: 12, top: 8 }}
                        >
                            <CartesianGrid vertical={false} />
                            <XAxis
                                dataKey="date"
                                tickFormatter={opDate}
                                tickLine={false}
                                axisLine={false}
                                minTickGap={24}
                            />
                            <YAxis
                                allowDecimals={false}
                                tickLine={false}
                                axisLine={false}
                                width={40}
                            />
                            <ChartTooltip
                                content={
                                    <ChartTooltipContent
                                        labelFormatter={(value) =>
                                            opDate(String(value))
                                        }
                                    />
                                }
                            />
                            <ChartLegend content={<ChartLegendContent />} />
                            <Area
                                dataKey="entered"
                                type="linear"
                                fill="var(--color-entered)"
                                fillOpacity={0.08}
                                stroke="var(--color-entered)"
                                strokeWidth={2}
                                isAnimationActive={false}
                            />
                            <Area
                                dataKey="delivered"
                                type="linear"
                                fill="var(--color-delivered)"
                                fillOpacity={0.12}
                                stroke="var(--color-delivered)"
                                strokeWidth={2}
                                isAnimationActive={false}
                            />
                        </AreaChart>
                    </ChartContainer>
                    <Disclosure
                        variant="plain"
                        className="mt-1 text-xs text-muted-foreground"
                    >
                        <DisclosureSummary className="px-0 text-xs text-muted-foreground">
                            Data harian
                        </DisclosureSummary>
                        <div className="max-h-44 overflow-auto pt-2">
                            <Table>
                                <TableCaption className="sr-only">
                                    Jumlah harian dari resi dalam periode entry
                                    terpilih. Hari operasional 05.00–04.59 WIB.
                                </TableCaption>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>Tanggal</TableHead>
                                        <TableHead>AWB masuk</TableHead>
                                        <TableHead>Terkirim</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {rows.map((row) => (
                                        <TableRow key={row.date}>
                                            <TableCell>
                                                {opDate(row.date)}
                                            </TableCell>
                                            <TableCell
                                                aria-label={
                                                    'AWB masuk ' + row.entered
                                                }
                                            >
                                                {trackingNumber(row.entered)}
                                            </TableCell>
                                            <TableCell
                                                aria-label={
                                                    'Terkirim ' + row.delivered
                                                }
                                            >
                                                {trackingNumber(row.delivered)}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        </div>
                    </Disclosure>
                </>
            ) : (
                <p className="py-12 text-center text-sm text-muted-foreground">
                    Belum ada data tren pada periode ini.
                </p>
            )}
        </OperationalPanel>
    );
}

const deliveryConfig = {
    onTime: { label: 'Tepat waktu', color: 'var(--success)' },
    late: { label: 'Terlambat', color: 'var(--destructive)' },
} satisfies ChartConfig;

export function DeliveryPerformance({
    summary,
}: {
    summary: MonitoringSummary;
}) {
    const onTime = summary.sla_distribution?.DELIVERED_ON_TIME ?? 0;
    const late = summary.sla_distribution?.DELIVERED_LATE ?? 0;
    const rate = summary.on_time_rate;
    const percent = (value: number) =>
        new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(
            value,
        ) + '%';
    return (
        <OperationalPanel title="Delivery Performance" className="h-full">
            <div className="flex items-baseline gap-3 py-3">
                <strong className="text-3xl tabular-nums">
                    {rate === null ? '—' : percent(rate)}
                </strong>
                <span className="text-xs text-muted-foreground">
                    On-time Delivery Rate
                </span>
            </div>
            {summary.delivered_evaluated > 0 && (
                <ChartContainer
                    config={deliveryConfig}
                    className="h-16 w-full"
                    aria-label={'Tepat waktu ' + onTime + ', Terlambat ' + late}
                >
                    <BarChart
                        accessibilityLayer
                        layout="vertical"
                        data={[{ label: 'Delivered', onTime, late }]}
                    >
                        <XAxis type="number" hide />
                        <YAxis type="category" dataKey="label" hide />
                        <ChartTooltip
                            content={<ChartTooltipContent hideLabel />}
                        />
                        <Bar
                            dataKey="onTime"
                            stackId="delivery"
                            fill="var(--color-onTime)"
                            isAnimationActive={false}
                        />
                        <Bar
                            dataKey="late"
                            stackId="delivery"
                            fill="var(--color-late)"
                            isAnimationActive={false}
                        />
                    </BarChart>
                </ChartContainer>
            )}
            <dl className="grid grid-cols-2 gap-3 py-3 text-sm">
                {[
                    [onTime, 'Tepat waktu'],
                    [late, 'Terlambat'],
                ].map(([count, label]) => (
                    <div key={label}>
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd className="font-semibold tabular-nums">
                            {trackingNumber(Number(count))}{' '}
                            <span className="text-xs font-normal text-muted-foreground">
                                (
                                {summary.delivered_evaluated
                                    ? percent(
                                          (Number(count) /
                                              summary.delivered_evaluated) *
                                              100,
                                      )
                                    : '—'}
                                )
                            </span>
                        </dd>
                    </div>
                ))}
            </dl>
            <p className="text-xs text-muted-foreground">
                {trackingNumber(summary.delivered_evaluated)} delivered dapat
                dinilai
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
                Belum dapat dinilai: {trackingNumber(summary.delivered_unknown)}{' '}
                · Dikecualikan (cancel/return):{' '}
                {trackingNumber(summary.excluded)}
            </p>
        </OperationalPanel>
    );
}

export const shipmentColors: Record<string, string> = {
    DELIVERED: 'var(--success)',
    IN_TRANSIT: 'var(--primary)',
    CANCELLED: 'var(--muted-foreground)',
    RETURNED: 'var(--warning)',
    EXCEPTION: 'var(--chart-4)',
    UNKNOWN: 'var(--chart-5)',
};

export function ShipmentDistribution({
    summary,
}: {
    summary: MonitoringSummary;
}) {
    const entries = Object.entries(summary.distribution ?? {});
    const config = Object.fromEntries(
        entries.map(([key]) => [
            key,
            {
                label: trackingLabels[key] ?? key,
                color: shipmentColors[key] ?? 'var(--chart-3)',
            },
        ]),
    ) satisfies ChartConfig;
    return (
        <OperationalPanel title="Distribusi Status Pengiriman">
            {summary.total > 0 ? (
                <ChartContainer
                    config={config}
                    className="h-20 w-full"
                    aria-label={entries
                        .map(
                            ([key, value]) =>
                                (trackingLabels[key] ?? key) + ' ' + value,
                        )
                        .join(', ')}
                >
                    <BarChart
                        accessibilityLayer
                        layout="vertical"
                        data={[{ label: 'Resi', ...summary.distribution }]}
                    >
                        <XAxis type="number" hide />
                        <YAxis type="category" dataKey="label" hide />
                        <ChartTooltip
                            content={<ChartTooltipContent hideLabel />}
                        />
                        {entries.map(([key]) => (
                            <Bar
                                key={key}
                                dataKey={key}
                                stackId="status"
                                fill={'var(--color-' + key + ')'}
                                isAnimationActive={false}
                            />
                        ))}
                    </BarChart>
                </ChartContainer>
            ) : (
                <p className="py-6 text-sm text-muted-foreground">
                    Belum ada resi pada periode ini.
                </p>
            )}
            <dl className="flex flex-wrap gap-x-5 gap-y-3 text-xs">
                {entries.map(([key, value]) => (
                    <div key={key}>
                        <dt>{trackingLabels[key] ?? key}</dt>
                        <dd className="font-medium tabular-nums">
                            {trackingNumber(value)} (
                            {new Intl.NumberFormat('id-ID', {
                                style: 'percent',
                                maximumFractionDigits: 1,
                            }).format(
                                summary.total ? value / summary.total : 0,
                            )}
                            )
                        </dd>
                    </div>
                ))}
            </dl>
        </OperationalPanel>
    );
}

export function ShipmentExceptions({
    summary,
    filters,
}: {
    summary: MonitoringSummary;
    filters: Partial<TrackingFilters>;
}) {
    const rows = attentionCategories
        .filter(([key]) => key !== 'all')
        .map(([key, label, count]) => ({ key, label, count: summary[count] }));
    return (
        <OperationalPanel title="Kendala Pengiriman">
            <p className="text-xs text-muted-foreground">
                Jumlah AWB per kategori perhatian; satu resi dapat memiliki
                beberapa alasan.
            </p>
            <ChartContainer
                config={{
                    count: { label: 'Resi', color: 'var(--destructive)' },
                }}
                className="h-40 w-full"
                aria-label={rows
                    .map((row) => row.label + ' ' + row.count)
                    .join(', ')}
            >
                <BarChart
                    accessibilityLayer
                    layout="vertical"
                    data={rows}
                    margin={{ left: 0, right: 12 }}
                >
                    <CartesianGrid horizontal={false} />
                    <XAxis
                        type="number"
                        allowDecimals={false}
                        tickLine={false}
                        axisLine={false}
                    />
                    <YAxis
                        type="category"
                        dataKey="label"
                        width={124}
                        tickLine={false}
                        axisLine={false}
                    />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar
                        dataKey="count"
                        fill="var(--color-count)"
                        radius={3}
                        isAnimationActive={false}
                    />
                </BarChart>
            </ChartContainer>
            <dl className="flex flex-wrap gap-x-4 gap-y-2 text-xs">
                {rows.map((row) => (
                    <div key={row.key} className="flex items-center gap-1">
                        <dt>
                            <Link
                                className="inline-flex min-h-11 items-center rounded-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                                href={attention({
                                    query: { ...filters, attention: row.key },
                                })}
                            >
                                {row.label}
                            </Link>
                        </dt>
                        <dd className="font-semibold tabular-nums">
                            {trackingNumber(row.count)}
                        </dd>
                    </div>
                ))}
            </dl>
        </OperationalPanel>
    );
}
