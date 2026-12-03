import { Badge } from '@/components/ui/badge';
import { trackingLabels } from '@/lib/jne-monitoring';
import {
    CircleCheck,
    CircleHelp,
    TriangleAlert,
    Truck,
    Undo2,
    XCircle,
} from 'lucide-react';

export default function JneShipmentStatus({ status }: { status: string }) {
    const Icon =
        status === 'DELIVERED'
            ? CircleCheck
            : status === 'CANCELLED'
              ? XCircle
              : status === 'RETURNED'
                ? Undo2
                : status === 'IN_TRANSIT'
                  ? Truck
                  : status === 'EXCEPTION'
                    ? TriangleAlert
                    : CircleHelp;
    const variant =
        status === 'DELIVERED'
            ? 'success'
            : status === 'IN_TRANSIT'
              ? 'default'
              : status === 'EXCEPTION'
                ? 'warning'
                : 'outline';
    return (
        <Badge
            variant={variant}
            className="max-w-full text-left whitespace-normal"
        >
            <Icon aria-hidden="true" />
            {trackingLabels[status] || status || trackingLabels.UNKNOWN}
        </Badge>
    );
}
