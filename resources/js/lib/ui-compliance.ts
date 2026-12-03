import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

export type UiViolation = {
    file: string;
    line: number;
    rule: string;
    message: string;
};

// Reviewed official primitives and existing native adapters. New UI files require review.
const primitives = new Set(
    'alert avatar badge breadcrumb button calendar card chart checkbox collapsible dialog disclosure dropdown-menu icon input label native-checkbox native-select navigation-menu placeholder-pattern popover select separator sheet sidebar skeleton sonner spinner table tabs textarea toggle-group toggle tooltip'.split(
        ' ',
    ),
);
const approvedPackages = new Set([
    'react',
    'react-dom',
    '@inertiajs/react',
    '@inertiajs/core',
    'lucide-react',
    'recharts',
    'sonner',
    'class-variance-authority',
    'clsx',
    'tailwind-merge',
    'date-fns',
    'react-day-picker',
    '@tanstack/react-table',
    '@zxing/browser',
    '@capacitor/core',
    '@capacitor/app',
    '@capacitor/camera',
    '@capacitor/push-notifications',
    '@capacitor-mlkit/barcode-scanning',
    ...'avatar checkbox collapsible dialog dropdown-menu label navigation-menu popover select separator slot tabs toggle toggle-group tooltip'
        .split(' ')
        .map((name) => '@radix-ui/react-' + name),
]);

export const mobileAssessment = {
    'app.tsx':
        'Native shell, back navigation, task modes and device lifecycle; physical device QA remains required.',
    'cashless-alerts-panel.tsx':
        'Mobile alert selection and acknowledgement use the native touch layout.',
    'cashless-handover-panel.tsx':
        'Mobile handover selection retains device navigation and draft state.',
    'execution-panel.tsx':
        'Visually hidden native select retains label and native accessibility/form contract.',
    'photo-gallery.tsx':
        'Native camera/gallery capture, photo preview and deletion targets retain touch geometry.',
    'proof-panel.tsx':
        'Native proof workflow, offline draft and mobile back handling retain custom composition.',
    'workspace-ui.tsx':
        'Native bottom navigation and touch task cards use mobile-specific safe-area CSS.',
} satisfies Record<string, string>;

const mobileFiles = new Set(
    'app cashless-alerts-panel cashless-camera-scanner cashless-handover-panel cashless-result-panel cashless-scan-progress draft-list execution-panel feedback handover-panel home-overview main manual-pickup notification-settings photo-gallery private-proof proof-panel pwa-status scanner-feedback-settings workspace-ui'
        .split(' ')
        .map((name) => name + '.tsx'),
);

export function analyzeUiSource(file: string, content: string): UiViolation[] {
    const relative = (
        path.isAbsolute(file) ? path.relative(process.cwd(), file) : file
    ).replaceAll('\\', '/');
    const source = ts.createSourceFile(
        relative,
        content,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
    );
    const violations: UiViolation[] = [];
    const add = (node: ts.Node, rule: string, message: string) =>
        violations.push({
            file: relative,
            line:
                source.getLineAndCharacterOfPosition(node.getStart(source))
                    .line + 1,
            rule,
            message,
        });
    const ui = relative.startsWith('resources/js/components/ui/');
    if (ui && !primitives.has(path.basename(relative, '.tsx'))) {
        add(
            source,
            'duplicate-primitive',
            'Unreviewed UI primitive file: reuse an existing primitive or review an official registry addition.',
        );
    }
    const reviewedPrimitive =
        ui && primitives.has(path.basename(relative, '.tsx'));
    const mobile = relative.startsWith('resources/mobile/src/');
    const assessedMobile = mobile && mobileFiles.has(path.basename(relative));
    const printedEvidence =
        relative === 'resources/js/components/pickup-preview.tsx';
    const attribute = (
        node: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
        name: string,
    ): string => {
        const item = node.attributes.properties.find(
            (entry): entry is ts.JsxAttribute =>
                ts.isJsxAttribute(entry) && entry.name.getText(source) === name,
        );
        return item?.initializer && ts.isStringLiteral(item.initializer)
            ? item.initializer.text
            : '';
    };
    function visit(node: ts.Node): void {
        if (
            ts.isImportDeclaration(node) &&
            ts.isStringLiteral(node.moduleSpecifier)
        ) {
            const specifier = node.moduleSpecifier.text;
            if (
                !specifier.startsWith('.') &&
                !specifier.startsWith('@/') &&
                !specifier.startsWith('node:')
            ) {
                const root = specifier.startsWith('@')
                    ? specifier.split('/').slice(0, 2).join('/')
                    : specifier.split('/')[0];
                if (!approvedPackages.has(root))
                    add(
                        node.moduleSpecifier,
                        'unapproved-import',
                        'External UI import requires approval: ' + root,
                    );
            }
        }
        if (
            !reviewedPrimitive &&
            ts.isFunctionDeclaration(node) &&
            node.name &&
            /^(?:(?:Custom|Base))?(?:Button|Input|Textarea|Select|Card|Badge|Dialog|Sheet|Tabs|Table|Skeleton|Tooltip)(?:Primitive|Root)?$/.test(
                node.name.text,
            )
        ) {
            add(
                node,
                'duplicate-primitive',
                'Do not declare a replacement for an existing UI primitive.',
            );
        }
        if (
            !reviewedPrimitive &&
            ts.isVariableDeclaration(node) &&
            ts.isIdentifier(node.name) &&
            /^(?:(?:Custom|Base))?(?:Button|Input|Textarea|Select|Card|Badge|Dialog|Sheet|Tabs|Table|Skeleton|Tooltip)(?:Primitive|Root)?$/.test(
                node.name.text,
            ) &&
            node.initializer &&
            (ts.isArrowFunction(node.initializer) ||
                ts.isFunctionExpression(node.initializer))
        ) {
            add(
                node,
                'duplicate-primitive',
                'Do not declare a replacement for an existing UI primitive.',
            );
        }
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
            const tag = node.tagName.getText(source);
            const owner = ts.isJsxElement(node.parent)
                ? node.parent.parent
                : node.parent;
            const composedChild =
                owner &&
                ts.isJsxElement(owner) &&
                owner.openingElement.tagName.getText(source) === 'Button' &&
                owner.openingElement.attributes.properties.some(
                    (item) =>
                        ts.isJsxAttribute(item) &&
                        item.name.getText(source) === 'asChild',
                );
            const option =
                tag === 'button' &&
                attribute(node, 'role') === 'option' &&
                [
                    'resources/js/components/customer-picker.tsx',
                    'resources/js/components/jne-account-picker.tsx',
                ].includes(relative);
            const radio =
                relative === 'resources/js/pages/push-test.tsx' &&
                tag === 'input' &&
                attribute(node, 'type') === 'radio';
            const hidden =
                tag === 'input' && attribute(node, 'type') === 'hidden';
            const mobileControl =
                assessedMobile && path.basename(relative) in mobileAssessment;
            if (
                [
                    'button',
                    'input',
                    'select',
                    'textarea',
                    'table',
                    'dialog',
                    'details',
                    'summary',
                ].includes(tag) &&
                !reviewedPrimitive &&
                !composedChild &&
                !option &&
                !radio &&
                !hidden &&
                !mobileControl
            ) {
                add(
                    node,
                    'native-control',
                    'Use an existing UI primitive or register a narrowly scoped technical exception for <' +
                        tag +
                        '>.',
                );
            }
            const classes = attribute(node, 'className');
            if (
                !reviewedPrimitive &&
                !assessedMobile &&
                !printedEvidence &&
                tag === 'span' &&
                classes.includes('rounded') &&
                classes.includes('text-xs') &&
                /(?:bg|border)-(?:primary|secondary|muted|success|warning|destructive)/.test(
                    classes,
                ) &&
                /px-/.test(classes)
            ) {
                add(
                    node,
                    'duplicate-primitive',
                    'Use Badge instead of a styled status pill.',
                );
            }
            if (
                tag === 'svg' &&
                !reviewedPrimitive &&
                relative !== 'resources/js/components/app-logo-icon.tsx'
            )
                add(
                    node,
                    'custom-chart',
                    'Use ChartContainer/Recharts for charts; SVG identity assets need a reviewed exception.',
                );
        }
        if (
            !reviewedPrimitive &&
            !printedEvidence &&
            !assessedMobile &&
            (ts.isStringLiteral(node) ||
                ts.isNoSubstitutionTemplateLiteral(node) ||
                ts.isTemplateHead(node) ||
                ts.isTemplateMiddle(node) ||
                ts.isTemplateTail(node))
        ) {
            if (
                /(?:text|bg|border|ring|fill|stroke)-(?:red|rose|amber|orange|yellow|emerald|green|blue|sky|cyan|teal|indigo|violet|purple)-\d+|(?:text|bg|border)-\[#[\da-fA-F]+\]/.test(
                    node.text,
                )
            )
                add(
                    node,
                    'status-color',
                    'Use a semantic theme token for status/action colors.',
                );
        }
        ts.forEachChild(node, visit);
    }
    visit(source);
    return violations;
}

export function uiSourceFiles(directory: string): string[] {
    return fs
        .readdirSync(directory, { withFileTypes: true })
        .flatMap((entry) => {
            const file = path.join(directory, entry.name);
            if (entry.isDirectory())
                return ['actions', 'routes', 'wayfinder'].includes(entry.name)
                    ? []
                    : uiSourceFiles(file);
            return /\.(ts|tsx)$/.test(file) &&
                !file.includes('.test.') &&
                !file.endsWith('.d.ts') &&
                !file.endsWith('ui-compliance.ts')
                ? [file]
                : [];
        });
}

export function checkUiCompliance(): {
    files: string[];
    violations: UiViolation[];
} {
    const files = [
        ...uiSourceFiles('resources/js'),
        ...uiSourceFiles('resources/mobile/src'),
    ];
    return {
        files,
        violations: files.flatMap((file) =>
            analyzeUiSource(file, fs.readFileSync(file, 'utf8')),
        ),
    };
}

if (
    process.argv[1] &&
    path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    const { files, violations } = checkUiCompliance();
    for (const issue of violations)
        process.stderr.write(
            `${issue.file}:${issue.line} [${issue.rule}] ${issue.message}\n`,
        );
    process.stdout.write(
        `UI compliance: ${files.length} source files, ${violations.length} violations.\n`,
    );
    if (violations.length) process.exitCode = 1;
}
