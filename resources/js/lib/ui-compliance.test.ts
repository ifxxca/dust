import { expect, test } from 'vitest';
import { analyzeUiSource, checkUiCompliance } from './ui-compliance';

test('the complete source inventory passes the UI gate', () => {
    const result = checkUiCompliance();
    expect(result.files.length).toBeGreaterThanOrEqual(289);
    expect(result.violations).toEqual([]);
});

test.each([
    ['<button>Save</button>', 'native-control'],
    ['const CustomButton = () => <div />;', 'duplicate-primitive'],
    [
        '<span className="rounded bg-success px-2 text-xs">Done</span>',
        'duplicate-primitive',
    ],
    ['function CustomCard() { return <div />; }', 'duplicate-primitive'],
    ['<svg><path d="M0 0" /></svg>', 'custom-chart'],
    ['import { Button } from "unapproved-ui";', 'unapproved-import'],
    ['<Badge className="bg-red-500" />', 'status-color'],
])('rejects a regression: %s', (source, rule) => {
    expect(
        analyzeUiSource('resources/js/pages/example.tsx', source).map(
            (issue) => issue.rule,
        ),
    ).toContain(rule);
});

test('exceptions are scoped to their exact element and file', () => {
    expect(
        analyzeUiSource(
            'resources/js/components/customer-picker.tsx',
            '<button role="option">A</button>',
        ),
    ).toEqual([]);
    expect(
        analyzeUiSource(
            'resources/js/components/customer-picker.tsx',
            '<input />',
        ),
    ).toHaveLength(1);
    expect(
        analyzeUiSource(
            'resources/js/pages/example.tsx',
            '<button role="option">A</button>',
        ),
    ).toHaveLength(1);
    expect(
        analyzeUiSource('resources/js/components/ui/input.tsx', '<input />'),
    ).toEqual([]);
    expect(
        analyzeUiSource(
            'resources/js/components/ui/custom-input.tsx',
            '<input />',
        ).map((issue) => issue.rule),
    ).toContain('duplicate-primitive');
    expect(
        analyzeUiSource(
            'resources/js/pages/example.tsx',
            '<main><section><h1>Work</h1><input type="hidden" /></section></main>',
        ),
    ).toEqual([]);
});
