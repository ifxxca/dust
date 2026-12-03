import { cn } from '@/lib/utils';
import { router, useHttp } from '@inertiajs/react';
import {
    Bell,
    CheckCheck,
    CircleAlert,
    PackageCheck,
    RefreshCw,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from '@/components/ui/sheet';
import {
    newPickupNotifications,
    notificationKey,
    type PickupNotification,
} from '@/lib/pickup-notifications';
import { operations } from '@/routes';
import { show as cashlessResult } from '@/routes/cashless-results';
import { index, update } from '@/routes/api/pickup-notifications';

type Feed = {
    data: PickupNotification[];
    meta: { unread_count: number; current_page: number; last_page: number };
};

export function PickupNotifications() {
    const [open, setOpen] = useState(false);
    const [page, setPage] = useState(1);
    const [revision, setRevision] = useState(0);
    const [feed, setFeed] = useState<Feed | null>(null);
    const [error, setError] = useState('');
    const [stopped, setStopped] = useState(false);
    const seen = useRef<Set<number | string> | null>(null);
    const active = useRef(true);
    const list = useHttp<Record<string, never>, Feed>({});
    const read = useHttp<{
        event_ids?: number[];
        cashless_alert_ids?: number[];
    }>({});
    const target = (item: PickupNotification) =>
        item.type === 'cashless_entry_attention'
            ? cashlessResult.url(item.batch_id!)
            : operations.url({ screen: 'detail', task: item.task_id });

    useEffect(() => {
        active.current = true;
        return () => {
            active.current = false;
            read.cancel();
            toast.dismiss('pickup-activity');
        };
        // Requests must not outlive the authenticated account's header.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (stopped) return;
        let cancelled = false;
        let busy = false;
        const refresh = async () => {
            if (busy || document.visibilityState === 'hidden') return;
            busy = true;
            const timeout = window.setTimeout(() => {
                if (cancelled) return;
                list.cancel();
                setError(
                    'Pembaruan notifikasi melewati batas waktu. Periksa koneksi lalu coba lagi.',
                );
            }, 30_000);
            try {
                const response = await list.get(index.url({ query: { page } }));
                if (cancelled || !response) return;
                setFeed(response);
                setError('');
                if (page === 1) {
                    const added = newPickupNotifications(
                        seen.current,
                        response.data,
                    );
                    seen.current ??= new Set();
                    for (const item of response.data)
                        seen.current.add(notificationKey(item));
                    if (added.length > 0) {
                        const newest = added[0];
                        toast.info(
                            added.length === 1
                                ? newest.title
                                : `${added.length} aktivitas pickup baru`,
                            {
                                id: 'pickup-activity',
                                description: `${newest.staff_name ?? 'Petugas'} · ${newest.customer_name} · ${newest.reference}`,
                                action: {
                                    label: 'Lihat detail',
                                    onClick: () => router.visit(target(newest)),
                                },
                            },
                        );
                    }
                }
            } catch (failure: unknown) {
                if (cancelled) return;
                const status = (failure as { response?: { status?: number } })
                    ?.response?.status;
                if ([401, 403, 419].includes(status ?? 0)) {
                    toast.dismiss('pickup-activity');
                    setFeed(null);
                    setStopped(true);
                    setError(
                        'Sesi atau akses berubah. Muat ulang halaman dan login kembali.',
                    );
                } else {
                    setError(
                        'Notifikasi belum dapat diperbarui. Periksa koneksi lalu coba lagi.',
                    );
                }
            } finally {
                window.clearTimeout(timeout);
                busy = false;
            }
        };
        void refresh();
        const timer = window.setInterval(() => void refresh(), 10_000);
        document.addEventListener('visibilitychange', refresh);
        window.addEventListener('online', refresh);
        return () => {
            cancelled = true;
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', refresh);
            window.removeEventListener('online', refresh);
            list.cancel();
        };
        // Page/revision owns this request; visibility recovery shares its in-flight guard.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page, revision, stopped]);

    const markRead = async (items: PickupNotification[]) => {
        const unread = items.filter((item) => !item.read);
        const eventIds = unread
            .filter((item) => item.type === 'pickup_finalized')
            .map((item) => item.id);
        const cashlessIds = unread
            .filter((item) => item.type === 'cashless_entry_attention')
            .map((item) => item.id);
        if (unread.length === 0) return;
        read.transform(() => ({
            ...(eventIds.length ? { event_ids: eventIds } : {}),
            ...(cashlessIds.length ? { cashless_alert_ids: cashlessIds } : {}),
        }));
        try {
            await read.patch(update.url());
            if (active.current) setRevision((value) => value + 1);
        } catch {
            if (active.current)
                toast.error(
                    'Status dibaca belum tersimpan. Silakan coba lagi.',
                );
        }
    };
    const unread = feed?.meta.unread_count ?? 0;
    return (
        <Sheet
            open={open}
            onOpenChange={(value) => {
                setOpen(value);
                if (value) setRevision((current) => current + 1);
            }}
        >
            <SheetTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className="relative"
                    aria-label={`Notifikasi pickup${unread > 0 ? `, ${unread} belum dibaca` : ''}${error ? ', pembaruan terganggu' : ''}`}
                >
                    <Bell className="size-5" />
                    {(unread > 0 || error) && (
                        <span
                            className="absolute -top-1 -right-1 min-w-4 rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground"
                            aria-hidden="true"
                        >
                            {error ? '!' : unread > 99 ? '99+' : unread}
                        </span>
                    )}
                </Button>
            </SheetTrigger>
            <SheetContent className="flex w-full min-w-0 flex-col gap-0 sm:max-w-md">
                <SheetHeader className="shrink-0">
                    <SheetTitle>Notifikasi operasional</SheetTitle>
                    <SheetDescription>
                        Aktivitas pickup dan masalah pemrosesan cashless.
                    </SheetDescription>
                </SheetHeader>
                <div className="flex shrink-0 items-center justify-between gap-2 border-y px-4 py-1">
                    <span
                        className="text-sm text-muted-foreground"
                        aria-live="polite"
                    >
                        {unread} belum dibaca
                    </span>
                    <Button
                        size="icon"
                        variant="ghost"
                        className="size-11"
                        disabled={list.processing || stopped}
                        onClick={() => setRevision((value) => value + 1)}
                        aria-label="Perbarui notifikasi"
                    >
                        <RefreshCw
                            aria-hidden="true"
                            className={cn(
                                list.processing && 'motion-safe:animate-spin',
                            )}
                        />
                    </Button>
                </div>
                {error && (
                    <Alert
                        variant="destructive"
                        className="shrink-0 rounded-none border-x-0 border-t-0"
                    >
                        <CircleAlert aria-hidden="true" />
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
                <div
                    className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-2"
                    aria-busy={list.processing}
                >
                    {!feed && !error && (
                        <div role="status" className="flex flex-col gap-5 p-3">
                            <span className="sr-only">
                                Memuat aktivitas pickup…
                            </span>
                            {[0, 1, 2, 3].map((item) => (
                                <div key={item} className="flex flex-col gap-2">
                                    <Skeleton className="h-4 w-28" />
                                    <Skeleton className="h-4 w-3/4" />
                                    <Skeleton className="h-3 w-1/2" />
                                </div>
                            ))}
                        </div>
                    )}
                    {feed?.data.length === 0 && !error && (
                        <p className="py-6 text-sm text-muted-foreground">
                            Belum ada aktivitas pickup.
                        </p>
                    )}
                    {feed?.data.map((item) => (
                        <Button
                            variant="ghost"
                            key={notificationKey(item)}
                            type="button"
                            disabled={read.processing || stopped}
                            className={cn(
                                'h-auto min-h-11 w-full min-w-0 items-start justify-start gap-3 p-3 text-left whitespace-normal',
                                !item.read && 'bg-primary/5',
                            )}
                            onClick={async () => {
                                await markRead([item]);
                                if (!active.current) return;
                                setOpen(false);
                                router.visit(target(item));
                            }}
                        >
                            <span
                                className={cn(
                                    'flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground',
                                    item.type === 'cashless_entry_attention' &&
                                        'bg-destructive/10 text-destructive',
                                )}
                            >
                                {item.type === 'cashless_entry_attention' ? (
                                    <CircleAlert aria-hidden="true" />
                                ) : (
                                    <PackageCheck aria-hidden="true" />
                                )}
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col gap-1 [overflow-wrap:anywhere]">
                                <span className="flex items-start justify-between gap-2">
                                    <span className="text-xs leading-5 text-muted-foreground">
                                        {item.title}
                                    </span>
                                    {!item.read && (
                                        <span
                                            className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                                            aria-label="Belum dibaca"
                                        />
                                    )}
                                </span>
                                <span className="text-sm leading-5 font-semibold">
                                    {item.customer_name}
                                </span>
                                {item.message && (
                                    <span className="line-clamp-2 text-sm leading-5 text-muted-foreground">
                                        {item.message}
                                    </span>
                                )}
                                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-5 text-muted-foreground">
                                    <span>{item.staff_name ?? 'Petugas'}</span>
                                    <span aria-hidden="true">·</span>
                                    <time dateTime={item.occurred_at}>
                                        {new Date(
                                            item.occurred_at,
                                        ).toLocaleString('id-ID', {
                                            timeZone: 'Asia/Jakarta',
                                            day: 'numeric',
                                            month: 'short',
                                            hour: '2-digit',
                                            minute: '2-digit',
                                        })}{' '}
                                        WIB
                                    </time>
                                </span>
                            </span>
                        </Button>
                    ))}
                </div>
                {feed && (
                    <div className="flex shrink-0 flex-col gap-2 border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                        <Button
                            variant="outline"
                            className="min-h-11 w-full"
                            disabled={
                                read.processing ||
                                stopped ||
                                !feed.data.some((item) => !item.read)
                            }
                            onClick={() => void markRead(feed.data)}
                        >
                            <CheckCheck aria-hidden="true" />
                            Tandai halaman ini dibaca
                        </Button>
                        <div className="flex items-center justify-between gap-2">
                            <Button
                                variant="ghost"
                                size="sm"
                                className="min-h-11"
                                disabled={page <= 1 || list.processing}
                                onClick={() => setPage((value) => value - 1)}
                            >
                                Sebelumnya
                            </Button>
                            <span className="text-xs text-muted-foreground">
                                {page} / {feed.meta.last_page}
                            </span>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="min-h-11"
                                disabled={
                                    page >= feed.meta.last_page ||
                                    list.processing
                                }
                                onClick={() => setPage((value) => value + 1)}
                            >
                                Berikutnya
                            </Button>
                        </div>
                    </div>
                )}
            </SheetContent>
        </Sheet>
    );
}
