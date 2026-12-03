import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { expect, test, vi } from 'vitest';
import HandoverSessionDetail from '@/components/handover-session-detail';
import type { HandoverSession } from '@/types/handover';

const navigation = vi.hoisted(() => ({ url: '/handover?session_id=26' }));

vi.mock('@inertiajs/react', () => ({
    usePage: () => ({ url: navigation.url }),
    useHttp: (data = {}) => ({ data, processing: false, errors: {} }),
    router: { on: vi.fn() },
    Link: ({ href, children }: { href: string; children: ReactNode }) => (
        <a href={href}>{children}</a>
    ),
}));

function session(): HandoverSession {
    return {
        id: 26,
        reference: 'HO-0026',
        status: 'CLOSED',
        version: 1,
        created_at: '2026-12-03T02:19:00Z',
        closed_at: '2026-12-03T02:25:00Z',
        can: { edit: false, verify: false, receive: false },
        items: Array.from({ length: 40 }, (_, index) => ({
            id: index + 1,
            task_id: index + 1001,
            reference: `BOOK-${index + 1}`,
            customer_name: `Customer ${String(index + 1).padStart(3, '0')}`,
            pickup_staff: { name: 'Petugas' },
            status: 'VERIFIED',
            pickup: {
                manual_hybrid: 3,
                cashless_hybrid: 0,
                css_orion: 0,
                total: 3,
            },
            retail: {
                manual_hybrid: 3,
                cashless_hybrid: 0,
                css_orion: 0,
                total: 3,
            },
            differences: { manual_hybrid: 0, cashless_hybrid: 0, css_orion: 0 },
            discrepancy_notes: null,
            verified_by: 6,
            verified_at: '2026-12-03T02:20:00Z',
            needs_review: false,
            pickup_revision: 0,
            verified_pickup_revision: 0,
            verified_pickup: null,
            verified_differences: null,
            original_retail: {},
            revisions: [],
        })),
    };
}

function render(value: HandoverSession) {
    return renderToStaticMarkup(
        <HandoverSessionDetail
            session={value}
            timezone="Asia/Jakarta"
            history
            isAdmin={false}
            loading={false}
            onRefresh={vi.fn()}
            onClose={vi.fn()}
            onAmend={vi.fn()}
            onUpdated={vi.fn()}
        />,
    );
}

test('handover renders ten tasks while summary quantities cover the complete session', () => {
    navigation.url = '/handover?session_id=26';
    const html = render(session());

    expect(html).toContain('1–10 dari 40 pickup');
    expect(html).toContain('Customer 010');
    expect(html).not.toContain('Customer 011');
    expect(html).not.toContain('Customer 040');
    expect(html).toContain('>120<');
    expect(html).toContain('aria-label="Halaman pickup"');
    expect(html).toContain('Cari pickup');
});

test('a linked task opens its own page instead of leaving its selection hidden', () => {
    navigation.url = '/handover?session_id=26&item=38';
    const html = render(session());

    expect(html).toContain('31–40 dari 40 pickup');
    expect(html).toContain('Customer 038');
    expect(html).not.toContain('Customer 001');
    expect(html).toMatch(/aria-pressed="true"/);
});

test('an empty session and an unknown task link keep a valid first page', () => {
    navigation.url = '/handover?session_id=26&item=999';
    expect(render(session())).toContain('1–10 dari 40 pickup');
    expect(render({ ...session(), items: [] })).toContain(
        'Session belum memiliki task',
    );
});
