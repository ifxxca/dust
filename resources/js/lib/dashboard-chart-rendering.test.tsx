import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test, vi } from 'vitest';
import type { ReactNode } from 'react';
import RoleDashboard from '@/components/operational-role-dashboard';
import OperationalOverview from '@/components/operational-dashboard-overview';
import type { OperationalOverviewData } from '@/types/operational-dashboard';
import {
    OperationalActivityChart,
    OperationalDonut,
} from '@/components/operational-dashboard-charts';
import { CustomerDailyChart } from '@/components/jne-customer-charts';

vi.mock('@inertiajs/react', () => ({
    Head: () => null,
    Link: ({
        children,
        href,
    }: {
        children: ReactNode;
        href: string | { url: string };
    }) => <a href={typeof href === 'string' ? href : href.url}>{children}</a>,
    useForm: (data: unknown) => ({ data, errors: {}, processing: false }),
    usePage: () => ({
        props: { auth: { user: { name: 'Audit', role: 'pickup_staff' } } },
    }),
    router: { reload: vi.fn() },
}));
vi.mock('@/components/create-pickup-dialog', () => ({ default: () => null }));

test('dashboard SLA links preserve the calendar entry cohort and separate active from delivered grades', () => {
    const data: OperationalOverviewData = {
        filters: { date_from: '2026-10-26', date_thru: '2026-10-26' },
        previousPeriod: { date_from: '2026-10-25', date_thru: '2026-10-25' },
        observed_at: '2026-10-26T10:00:00Z',
        operational_date: '2026-10-26',
        summary: {
            tasks: 0,
            customers: 0,
            packages: 0,
            attention: 0,
            picked_up: 0,
            no_packages: 0,
            cancelled: 0,
            waiting_handover: 0,
            discrepancies: 0,
            completion_rate: null,
            previous: { tasks: 0, packages: 0, customers: 0, attention: 0 },
            changes: {
                tasks: null,
                packages: null,
                customers: null,
                attention: null,
            },
        },
        daily: [],
        statuses: [],
        types: [],
        categories: [],
        team: [],
        customers: [],
        recent: [],
        attention: [],
        customerCohorts: { new: 0, returning: 0 },
        tracking: {
            statuses: [],
            destinations: [],
            observed_at: null,
            sla: {
                ON_TIME: 3,
                OVER_SLA: 2,
                DELIVERED_ON_TIME: 8,
                DELIVERED_LATE: 1,
                UNKNOWN: 4,
                RETURN: 1,
                EXCLUDED: 2,
            },
        },
    };

    const html = renderToStaticMarkup(
        <OperationalOverview data={data} timezone="Asia/Jakarta" />,
    );

    expect(html).toContain('On SLA');
    expect(html).toContain('Over SLA / breached');
    expect(html).toContain('sla_status=OVER_SLA');
    expect(html).toContain('sla_status=DELIVERED_LATE');
    expect(html).toContain('date_from=2026-10-26T00%3A00');
    expect(html).toContain('date_thru=2026-10-26T23%3A59');
    expect(html).not.toContain('Ringkasan SLA belum tersedia');

    delete data.tracking!.sla;
    const missing = renderToStaticMarkup(
        <OperationalOverview data={data} timezone="Asia/Jakarta" />,
    );
    expect(missing).toContain('Ringkasan SLA belum tersedia');
    expect(missing).not.toContain('sla_status=OVER_SLA');
});

test('operational charts expose nonempty server-rendered graphic titles', () => {
    const activity = renderToStaticMarkup(
        <OperationalActivityChart
            daily={[
                { date: '2026-10-26', tasks: 3, packages: 7, customers: 2 },
            ]}
        />,
    );
    const donut = renderToStaticMarkup(
        <OperationalDonut
            title="Kategori paket"
            description="Jumlah final"
            data={[{ key: 'cashless', label: 'Cashless Hybrid', value: 7 }]}
        />,
    );

    expect(activity).toContain('aria-label="Grafik pickup harian: 26 Okt: 3"');
    expect(donut).toContain('aria-label="Kategori paket: Cashless Hybrid 7"');
    expect(donut).toContain('Cashless Hybrid');
    expect(donut).toContain('100');
    expect(donut).toContain('7');
    expect(activity + donut).not.toContain('<title></title>');
});

test('customer trend exposes its title and dated values during server rendering', () => {
    const html = renderToStaticMarkup(
        <CustomerDailyChart
            days={[
                {
                    date: '2026-10-26',
                    shipments: 3,
                    delivered: 2,
                    amount: 15000,
                    amount_known: 3,
                },
            ]}
        />,
    );

    expect(html).toContain(
        'aria-label="Resi terkirim dan total resi harian: 26 Okt: 2 terkirim / 3 resi"',
    );
    expect(html).toContain('26 Okt: 2 terkirim / 3 resi');
    expect(html).not.toContain('<title></title>');
});

test('pickup dashboard sparklines retain their seven day values during server rendering', () => {
    const html = renderToStaticMarkup(
        <RoleDashboard
            operationalDate="2026-10-26"
            timezone="Asia/Jakarta"
            stats={{
                today: 2,
                waiting: 0,
                assigned_today: 2,
                picked_up_today: 1,
                no_packages_today: 0,
            }}
            trends={{
                today: [1, 2],
                waiting: [0, 0],
                assigned_today: [1, 2],
                picked_up_today: [0, 1],
            }}
            recent={[]}
            attention={[]}
            nextTasks={[]}
            retail={null}
        />,
    );

    expect(html).toContain(
        'Pickup hari ini — status saat ini per hari jadwal, 7 hari terakhir: 1, 2"',
    );
    expect(html).not.toContain('<title></title>');
});
