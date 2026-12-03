import type { ReportResultKind } from '@/lib/scraping';

export type ReportProcessing = {
    result_kind?: ReportResultKind;
    status: string;

    import_status: string;

    projection_status?: string;
};

export function reportStage(report: ReportProcessing) {
    if (report.result_kind === 'INCOMPLETE')
        return { label: 'Hasil belum lengkap', issue: true };
    if (
        ['FAILED', 'NEEDS_ATTENTION'].includes(report.status) ||
        report.import_status === 'FAILED' ||
        report.projection_status === 'FAILED'
    )
        return { label: 'Perlu tindakan', issue: true };

    if (report.result_kind === 'EMPTY' || report.status === 'NO_DATA')
        return { label: 'Kosong terkonfirmasi', issue: false };

    if (report.status === 'COMPLETED') {
        if (
            report.import_status === 'IMPORTED' &&
            report.projection_status === 'PROJECTED'
        )
            return { label: 'Siap dimonitor', issue: false };

        if (['QUEUED', 'IMPORTED'].includes(report.import_status))
            return { label: 'Memproses data CSV', issue: false };

        return { label: 'CSV tersimpan · belum diproses', issue: false };
    }

    const labels: Record<string, string> = {
        QUEUED: 'Menunggu worker',
        RETRY_WAIT: 'Menunggu retry otomatis',
        RUNNING: 'Mengambil report',
        WAITING_REPORT: 'Menunggu JNE',
        DOWNLOADING: 'Mengunduh CSV',
    };

    return { label: labels[report.status] ?? report.status, issue: false };
}
