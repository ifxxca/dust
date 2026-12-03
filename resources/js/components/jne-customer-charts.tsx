import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import {
    ChartContainer,
    ChartTooltip,
    ChartTooltipContent,
    ChartLegend,
    ChartLegendContent,
} from '@/components/ui/chart';
import { useState } from 'react';
import { ArrowRight, BarChart3, MapPin, Package, Table2 } from 'lucide-react';
import { OperationalPanel } from '@/components/operational-dashboard-charts';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import type {
    CustomerDashboardDay,
    CustomerDashboardRank,
} from '@/types/jne-customer-dashboard';

export const dashboardNumber = (value: number | null) =>
    value === null
        ? 'Tidak tersedia'
        : new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 }).format(
              value,
          );
export const dashboardMoney = (value: number | null) =>
    value === null
        ? 'Tidak tersedia'
        : new Intl.NumberFormat('id-ID', {
              style: 'currency',
              currency: 'IDR',
              maximumFractionDigits: 2,
          }).format(value);
const dayLabel = (date: string) =>
    new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
    }).format(new Date(date + 'T00:00:00Z'));

export function CustomerDailyChart({ days }: { days: CustomerDashboardDay[] }) {
    const [metric, setMetric] = useState<'shipments' | 'amount'>('shipments');
    const available =
        metric === 'shipments' || days.some((day) => day.amount_known > 0);
    return (
        <OperationalPanel
            title="Tren resi harian"
            icon={BarChart3}
            className="h-full"
            contentClassName="flex flex-col gap-4 pt-3"
            action={
                <ToggleGroup
                    type="single"
                    value={metric}
                    onValueChange={(value) => {
                        if (value) {
                            setMetric(value as typeof metric);
                        }
                    }}
                    aria-label="Metrik grafik"
                    size="sm"
                    className="bg-muted/60"
                >
                    <ToggleGroupItem
                        value="shipments"
                        className="min-h-10 px-4"
                    >
                        Resi
                    </ToggleGroupItem>
                    <ToggleGroupItem value="amount" className="min-h-10 px-4">
                        Amount
                    </ToggleGroupItem>
                </ToggleGroup>
            }
        >
            {available ? (
                <ChartContainer
                    config={{
                        shipments: {
                            label: 'Total resi',
                            color: 'var(--primary)',
                        },
                        delivered: {
                            label: 'Terkirim',
                            color: 'var(--success)',
                        },
                        amount: {
                            label: 'Amount APEX',
                            color: 'var(--primary)',
                        },
                    }}
                    className="h-60 w-full"
                    aria-label={
                        (metric === 'amount'
                            ? 'Amount APEX harian'
                            : 'Resi terkirim dan total resi harian') +
                        ': ' +
                        days
                            .map(
                                (day) =>
                                    dayLabel(day.date) +
                                    ': ' +
                                    (metric === 'amount'
                                        ? dashboardMoney(day.amount)
                                        : dashboardNumber(day.delivered) +
                                          ' terkirim / ' +
                                          dashboardNumber(day.shipments) +
                                          ' resi'),
                            )
                            .join(', ')
                    }
                >
                    <BarChart accessibilityLayer data={days}>
                        <CartesianGrid vertical={false} />
                        <XAxis
                            dataKey="date"
                            tickFormatter={dayLabel}
                            tickLine={false}
                            axisLine={false}
                            minTickGap={24}
                        />
                        <YAxis
                            tickLine={false}
                            axisLine={false}
                            width={48}
                            tickFormatter={(value: number) =>
                                new Intl.NumberFormat('id-ID', {
                                    notation: 'compact',
                                }).format(value)
                            }
                        />
                        <ChartTooltip
                            content={
                                <ChartTooltipContent
                                    labelFormatter={(value) =>
                                        dayLabel(String(value))
                                    }
                                />
                            }
                        />
                        <ChartLegend content={<ChartLegendContent />} />
                        {metric === 'shipments' && (
                            <Bar
                                dataKey="delivered"
                                fill="var(--color-delivered)"
                                radius={3}
                                isAnimationActive={false}
                            />
                        )}
                        <Bar
                            dataKey={metric}
                            fill={'var(--color-' + metric + ')'}
                            radius={3}
                            isAnimationActive={false}
                        />
                    </BarChart>
                </ChartContainer>
            ) : (
                <div className="flex h-60 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
                    <Package className="size-7" aria-hidden="true" />
                    <p>Amount APEX belum tersedia pada periode ini.</p>
                </div>
            )}
            <Dialog>
                <DialogTrigger asChild>
                    <Button
                        variant="outline"
                        className="min-h-11 w-full justify-start"
                    >
                        <Table2 data-icon="inline-start" aria-hidden="true" />
                        Lihat data harian
                    </Button>
                </DialogTrigger>
                <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Data resi harian</DialogTitle>
                        <DialogDescription>
                            Jumlah resi dan amount berdasarkan tanggal kirim
                            pada periode terpilih.
                        </DialogDescription>
                    </DialogHeader>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>Tanggal</TableHead>
                                <TableHead className="text-right">
                                    Total resi
                                </TableHead>
                                <TableHead className="text-right">
                                    Terkirim
                                </TableHead>
                                <TableHead className="text-right">
                                    Amount APEX
                                </TableHead>
                                <TableHead className="text-right">
                                    Cakupan amount
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {days.map((day) => (
                                <TableRow key={day.date}>
                                    <TableCell>{dayLabel(day.date)}</TableCell>
                                    <TableCell className="text-right tabular-nums">
                                        {dashboardNumber(day.shipments)}
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">
                                        {dashboardNumber(day.delivered)}
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">
                                        {dashboardMoney(day.amount)}
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">
                                        {day.amount_known}/{day.shipments}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </DialogContent>
            </Dialog>
        </OperationalPanel>
    );
}

export function CustomerRanking({
    title,
    kind,
    rows,
    total,
    onSelect,
}: {
    title: string;
    kind: 'destination' | 'service';
    rows: CustomerDashboardRank[];
    total: number;
    onSelect: (value: string) => void;
}) {
    const [expanded, setExpanded] = useState(false);
    const displayed = expanded ? rows : rows.slice(0, 5);
    const maximum = Math.max(1, ...rows.map((row) => row.shipments));
    return (
        <OperationalPanel
            title={title}
            icon={kind === 'destination' ? MapPin : Package}
            className="h-full"
            contentClassName="flex flex-col gap-1 pt-2"
            action={
                rows.length > 5 ? (
                    <Button
                        variant="ghost"
                        size="sm"
                        className="min-h-11"
                        aria-expanded={expanded}
                        onClick={() => setExpanded(!expanded)}
                    >
                        {expanded ? 'Ringkas' : 'Lihat semua'}
                        <ArrowRight data-icon="inline-end" aria-hidden="true" />
                    </Button>
                ) : undefined
            }
        >
            <p className="mb-2 text-xs text-muted-foreground">
                {kind === 'destination'
                    ? '5 tujuan dengan jumlah resi terbanyak.'
                    : 'Distribusi layanan dari seluruh resi.'}
            </p>
            {rows.length === 0 && (
                <p className="flex min-h-36 items-center justify-center text-sm text-muted-foreground">
                    Belum ada data pada periode ini.
                </p>
            )}
            {displayed.map((row) => {
                const percentage = total ? (row.shipments / total) * 100 : 0;
                const name =
                    row.label ??
                    (kind === 'destination'
                        ? (row.key ?? 'Nama daerah belum tersedia')
                        : 'Tidak tersedia');
                return (
                    <Button
                        key={row.key ?? row.label ?? 'missing'}
                        variant="ghost"
                        disabled={(row.key ?? row.label) === null}
                        title={
                            name +
                            (row.multiple_names
                                ? ' · beberapa nama lokasi JNE'
                                : '')
                        }
                        className="h-auto min-h-11 w-full flex-col items-stretch gap-1.5 px-1 py-2"
                        onClick={() => {
                            const value = row.key ?? row.label;
                            if (value) onSelect(value);
                        }}
                    >
                        {kind === 'destination' ? (
                            <>
                                <span className="truncate text-left text-xs font-normal">
                                    {name}
                                </span>
                                <span className="flex items-center gap-4">
                                    <span
                                        className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                                        aria-hidden="true"
                                    >
                                        <span
                                            className="block h-full rounded-full bg-primary"
                                            style={{
                                                width:
                                                    (row.shipments / maximum) *
                                                        100 +
                                                    '%',
                                            }}
                                        />
                                    </span>
                                    <span className="w-9 text-right text-xs tabular-nums">
                                        {dashboardNumber(row.shipments)}
                                    </span>
                                </span>
                            </>
                        ) : (
                            <span className="grid w-full grid-cols-[5.5rem_1fr_3rem_2.5rem] items-center gap-3 text-xs">
                                <span className="truncate text-left font-normal">
                                    {name}
                                </span>
                                <span
                                    className="h-1.5 overflow-hidden rounded-full bg-muted"
                                    aria-hidden="true"
                                >
                                    <span
                                        className="block h-full rounded-full bg-primary"
                                        style={{ width: percentage + '%' }}
                                    />
                                </span>
                                <span className="text-right tabular-nums">
                                    {dashboardNumber(row.shipments)}
                                </span>
                                <span className="text-right font-normal text-muted-foreground tabular-nums">
                                    {Math.round(percentage)}%
                                </span>
                            </span>
                        )}
                    </Button>
                );
            })}
        </OperationalPanel>
    );
}
