import { Bar, BarChart, CartesianGrid, Cell, XAxis, YAxis } from 'recharts';
import {
    ChartContainer,
    ChartTooltip,
    ChartTooltipContent,
} from '@/components/ui/chart';
import { useState, type ReactNode } from 'react';
import { BarChart3, CircleDot, Table2, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type {
    ChartDatum,
    OperationalOverviewData,
} from '@/types/operational-dashboard';

export const opNumber = (value: number) =>
    new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(value);
export const opDate = (date: string) =>
    new Intl.DateTimeFormat('id-ID', {
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
    }).format(new Date(`${date}T00:00:00Z`));

const palette = [
    'var(--primary)',
    'var(--chart-2)',
    'var(--chart-4)',
    'var(--chart-3)',
    'var(--chart-5)',
    'var(--muted-foreground)',
];

export function OperationalPanel({
    title,
    icon: Icon,
    action,
    children,
    className,
    contentClassName,
}: {
    title: string;
    icon?: LucideIcon;
    action?: ReactNode;
    children: ReactNode;
    className?: string;
    contentClassName?: string;
}) {
    return (
        <Card className={cn('min-w-0 gap-4 py-5', className)}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 px-5">
                <CardTitle>
                    <h2 className="flex items-center gap-2 text-sm leading-5 sm:text-base">
                        {Icon && (
                            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                                <Icon aria-hidden="true" className="size-4" />
                            </span>
                        )}
                        {title}
                    </h2>
                </CardTitle>
                {action}
            </CardHeader>
            <CardContent className={cn('min-w-0 px-5', contentClassName)}>
                {children}
            </CardContent>
        </Card>
    );
}

export function OperationalDonut({
    title,
    description,
    data,
    empty = 'Belum ada data pada periode ini.',
    totalLabel = 'Total',
    footer,
    action,
    compact = false,
    icon = CircleDot,
}: {
    title: string;
    description?: string;
    data: ChartDatum[];
    empty?: string;
    totalLabel?: string;
    footer?: ReactNode;
    action?: ReactNode;
    compact?: boolean;
    icon?: LucideIcon;
}) {
    const total = data.reduce((sum, row) => sum + row.value, 0);
    return (
        <OperationalPanel
            title={title}
            icon={icon}
            action={action}
            className="h-full"
            contentClassName="flex flex-1 flex-col justify-center gap-4"
        >
            {description && (
                <p className="text-sm text-muted-foreground">{description}</p>
            )}
            <p className="text-sm text-muted-foreground">
                {totalLabel}:{' '}
                <strong className="font-semibold text-foreground tabular-nums">
                    {opNumber(total)}
                </strong>
            </p>
            {total === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">{empty}</p>
            ) : (
                <>
                    <ChartContainer
                        config={{
                            value: {
                                label: totalLabel,
                                color: 'var(--primary)',
                            },
                        }}
                        className="aspect-auto w-full"
                        style={{
                            height: Math.max(
                                32,
                                data.filter((row) => row.value > 0).length *
                                    (compact ? 24 : 20),
                            ),
                        }}
                        aria-label={`${title}: ${data.map((row) => `${row.label ?? row.key} ${row.value}`).join(', ')}`}
                    >
                        <BarChart
                            accessibilityLayer
                            layout="vertical"
                            data={data
                                .filter((row) => row.value > 0)
                                .map((row) => ({
                                    ...row,
                                    label: row.label ?? row.key,
                                }))}
                            margin={{ top: 0, bottom: 0, left: 0, right: 0 }}
                        >
                            <XAxis type="number" allowDecimals={false} hide />
                            <YAxis type="category" dataKey="label" hide />
                            <ChartTooltip
                                content={
                                    <ChartTooltipContent
                                        nameKey="label"
                                        hideLabel
                                    />
                                }
                            />
                            <Bar
                                dataKey="value"
                                maxBarSize={16}
                                radius={3}
                                isAnimationActive={false}
                            >
                                {data
                                    .filter((row) => row.value > 0)
                                    .map((row) => (
                                        <Cell
                                            key={row.key}
                                            fill={
                                                row.color ??
                                                palette[
                                                    data.indexOf(row) %
                                                        palette.length
                                                ]
                                            }
                                        />
                                    ))}
                            </Bar>
                        </BarChart>
                    </ChartContainer>
                    <ul className="flex min-w-0 flex-col gap-2 text-sm">
                        {data
                            .filter((row) => row.value > 0)
                            .map((row) => (
                                <li
                                    key={row.key}
                                    className="flex items-center gap-2"
                                >
                                    <span
                                        aria-hidden="true"
                                        className="size-2 shrink-0 rounded-full"
                                        style={{
                                            backgroundColor:
                                                row.color ??
                                                palette[
                                                    data.indexOf(row) %
                                                        palette.length
                                                ],
                                        }}
                                    />
                                    <span className="min-w-0 flex-1">
                                        {row.label ?? row.key}
                                    </span>
                                    <span className="font-semibold tabular-nums">
                                        {opNumber(row.value)}
                                    </span>
                                    <span className="w-12 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                                        {opNumber((row.value / total) * 100)}%
                                    </span>
                                </li>
                            ))}
                    </ul>
                </>
            )}
            {footer}
        </OperationalPanel>
    );
}

const metrics = [
    ['tasks', 'Pickup'],
    ['packages', 'Paket'],
    ['customers', 'Customer'],
] as const;
type Metric = (typeof metrics)[number][0];

export function OperationalActivityChart({
    daily,
}: {
    daily: OperationalOverviewData['daily'];
}) {
    const [metric, setMetric] = useState<Metric>('tasks');
    const metricLabel = metrics.find(([key]) => key === metric)![1];
    return (
        <Dialog>
            <OperationalPanel
                title="Aktivitas harian"
                icon={BarChart3}
                className="h-full"
                contentClassName="flex flex-1 flex-col"
                action={
                    <div className="flex max-w-full min-w-0 flex-wrap items-center gap-1">
                        <ToggleGroup
                            type="single"
                            value={metric}
                            onValueChange={(value) => {
                                if (value) {
                                    setMetric(value as Metric);
                                }
                            }}
                            aria-label="Metrik aktivitas"
                            variant="outline"
                            className="max-w-full flex-wrap"
                        >
                            {metrics.map(([key, label]) => (
                                <ToggleGroupItem
                                    key={key}
                                    value={key}
                                    className="min-h-11 px-3 sm:min-h-9"
                                >
                                    {label}
                                </ToggleGroupItem>
                            ))}
                        </ToggleGroup>
                        <DialogTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                className="size-11 sm:size-8"
                                aria-label="Data aktivitas harian"
                            >
                                <Table2 aria-hidden="true" />
                            </Button>
                        </DialogTrigger>
                    </div>
                }
            >
                <ChartContainer
                    config={{
                        [metric]: {
                            label: metricLabel,
                            color: 'var(--primary)',
                        },
                    }}
                    className="aspect-auto h-56 min-h-56 w-full flex-1"
                    aria-label={`Grafik ${metricLabel.toLowerCase()} harian: ${daily.map((row) => `${opDate(row.date)}: ${opNumber(row[metric])}`).join(', ')}`}
                >
                    <BarChart
                        accessibilityLayer
                        data={daily}
                        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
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
                            width={36}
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
                        <Bar
                            dataKey={metric}
                            fill={'var(--color-' + metric + ')'}
                            maxBarSize={28}
                            radius={[3, 3, 0, 0]}
                            isAnimationActive={false}
                        />
                    </BarChart>
                </ChartContainer>
                {!daily.some((row) => row[metric] > 0) && (
                    <p className="text-xs text-muted-foreground">
                        Belum ada aktivitas
                    </p>
                )}
                <DialogContent className="sm:max-w-2xl">
                    <DialogHeader>
                        <DialogTitle>Data aktivitas harian</DialogTitle>
                        <DialogDescription>
                            Pickup, paket final, dan customer unik per hari
                            operasional.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="max-h-80 overflow-auto">
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>Tanggal</TableHead>
                                    <TableHead>Pickup</TableHead>
                                    <TableHead>Paket</TableHead>
                                    <TableHead>Customer</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {daily.map((row) => (
                                    <TableRow key={row.date}>
                                        <TableCell>
                                            {opDate(row.date)}
                                        </TableCell>
                                        <TableCell>
                                            {opNumber(row.tasks)}
                                        </TableCell>
                                        <TableCell>
                                            {opNumber(row.packages)}
                                        </TableCell>
                                        <TableCell>
                                            {opNumber(row.customers)}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                </DialogContent>
            </OperationalPanel>
        </Dialog>
    );
}
