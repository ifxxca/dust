import type { LucideIcon } from 'lucide-react';
import { Monitor, Moon, Sun } from 'lucide-react';
import type { HTMLAttributes } from 'react';
import type { Appearance } from '@/hooks/use-appearance';
import { useAppearance } from '@/hooks/use-appearance';
import { cn } from '@/lib/utils';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

export default function AppearanceToggleTab({
    className = '',
    ...props
}: HTMLAttributes<HTMLDivElement>) {
    const { appearance, updateAppearance } = useAppearance();

    const tabs: { value: Appearance; icon: LucideIcon; label: string }[] = [
        { value: 'light', icon: Sun, label: 'Terang' },
        { value: 'dark', icon: Moon, label: 'Gelap' },
        { value: 'system', icon: Monitor, label: 'Sistem' },
    ];

    return (
        <div className={cn('w-fit max-w-full', className)} {...props}>
            <ToggleGroup
                type="single"
                value={appearance}
                variant="outline"
                aria-label="Tema tampilan"
                onValueChange={(value) => {
                    if (
                        value === 'light' ||
                        value === 'dark' ||
                        value === 'system'
                    )
                        updateAppearance(value);
                }}
                className="flex-wrap"
            >
                {tabs.map(({ value, icon: Icon, label }) => (
                    <ToggleGroupItem
                        value={value}
                        key={value}
                        className="min-h-11 gap-2 px-3"
                    >
                        <Icon aria-hidden="true" />
                        {label}
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
        </div>
    );
}
