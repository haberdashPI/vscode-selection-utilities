import * as vscode from 'vscode';
import z from 'zod';
import { updateView } from './selectionMemory';

export const tokenArgs = z.
    object({
        text: z.string().optional(),
    }).
    strict();

export type TokenArgs = z.infer<typeof tokenArgs>;

export function validateRegexInput(str: string): string | undefined {
    try {
        new RegExp(str);
        return undefined;
    } catch {
        return 'Invalid regular expression';
    }
}

const regexString = () => z.string().superRefine((val, ctx) => {
    const message = validateRegexInput(val);
    if (message !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    }
});

export const regexTokenArgs = z.
    object({
        text: regexString().optional(),
    }).
    strict();

export type RegexTokenArgs = z.infer<typeof regexTokenArgs>;

export function escapeRegex(text: string): string {
    return text.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
}

export function buildSearchRegex(text: string, useRegex: boolean, flags?: string): RegExp {
    return new RegExp(useRegex ? text : escapeRegex(text), flags);
}

/**
 * A PreviewResult shows the user what will happen if they complete a command with the text
 * currently in their inputu box: this includes a selection and optiontally some highlighted
 * text, along with an accept-only error message. Selections are applied to
 * `vscode.TextEditor.selections`; highlights use `vscode.TextEditor.setDecorations`.
 *
 * @see https://code.visualstudio.com/api/references/vscode-api#TextEditor.selections
 * @see https://code.visualstudio.com/api/references/vscode-api#TextEditor
 */
export interface PreviewResult {
    selections: vscode.Selection[];
    highlightRanges?: vscode.Range[];
    /** Shown as an error message only when the prompt is accepted. */
    error?: string;
    /** Set to false to skip revealing the primary selection. */
    updateView?: boolean;
}

/**
 * Configuration for {@link promptWithPreview}: prompt text, optional title
 * and validation, and the transform producing live previews.
 *
 * @see https://code.visualstudio.com/api/references/vscode-api#InputBox
 */
export interface PreviewPromptOptions {
    message: string;
    title?: string;
    validate?: (str: string) => string | undefined;
    transform: (
        text: string,
        originalSelections: readonly vscode.Selection[],
    ) => PreviewResult;
}

/**
 * Accepted prompt value: the entered `text` and the transformed
 * {@link PreviewResult} applied to the editor.
 */
export interface PreviewPromptResult {
    text: string;
    result: PreviewResult;
}

let selectionPreviewDecorator: vscode.TextEditorDecorationType | undefined;
let matchPreviewDecorator: vscode.TextEditorDecorationType | undefined;

function getPreviewDecorators() {
    if (selectionPreviewDecorator === undefined || matchPreviewDecorator === undefined) {
        selectionPreviewDecorator = vscode.window.createTextEditorDecorationType({
            backgroundColor: new vscode.ThemeColor('editorWarning.background'),
            borderColor: new vscode.ThemeColor('editorWarning.border'),
            borderStyle: 'solid',
        });
        matchPreviewDecorator = vscode.window.createTextEditorDecorationType({
            backgroundColor: new vscode.ThemeColor('diffEditor.insertedTextBackground'),
            borderColor: new vscode.ThemeColor('diffEditor.insertedTextBorder'),
            borderStyle: 'solid',
        });
    }
    return { selectionPreviewDecorator, matchPreviewDecorator };
}

function setPreviewDecorations(
    editor: vscode.TextEditor,
    result: PreviewResult,
) {
    const { selectionPreviewDecorator, matchPreviewDecorator } = getPreviewDecorators();
    editor.setDecorations(
        matchPreviewDecorator,
        result.highlightRanges ? Array.from(result.highlightRanges) : [],
    );
    editor.setDecorations(
        selectionPreviewDecorator,
        result.selections.map(s => new vscode.Range(s.start, s.end)),
    );
}

function clearPreviewDecorations(editor: vscode.TextEditor) {
    const { selectionPreviewDecorator, matchPreviewDecorator } = getPreviewDecorators();
    editor.setDecorations(matchPreviewDecorator, []);
    editor.setDecorations(selectionPreviewDecorator, []);
}

function cloneSelections(
    selections: readonly vscode.Selection[],
): vscode.Selection[] {
    return selections.map(s => new vscode.Selection(s.anchor, s.active));
}

function restoreBaseline(
    editor: vscode.TextEditor,
    baseline: readonly vscode.Selection[],
) {
    editor.selections = cloneSelections(baseline);
    clearPreviewDecorations(editor);
}

function applyResult(
    editor: vscode.TextEditor,
    result: PreviewResult,
    commit: boolean,
) {
    editor.selections = result.selections;
    if (commit) {
        clearPreviewDecorations(editor);
    } else {
        setPreviewDecorations(editor, result);
    }
    if (result.updateView !== false) {
        updateView(editor);
    }
}

function createPromptInputBox(): vscode.InputBox {
    if (typeof __PRODUCTION__ === 'undefined' || !__PRODUCTION__) {
        const testFactory = getTestInputBoxFactory();
        if (testFactory !== undefined) {
            return testFactory();
        }
    }
    return vscode.window.createInputBox();
}

export async function promptWithPreview(
    args: { text?: string } | undefined,
    editor: vscode.TextEditor,
    options: PreviewPromptOptions,
): Promise<PreviewPromptResult | undefined> {
    const baseline = cloneSelections(editor.selections);

    if (args?.text !== undefined) {
        const result = options.transform(args.text, baseline);
        applyResult(editor, result, true);
        if (result.error !== undefined) {
            vscode.window.showErrorMessage(result.error);
        }
        return { text: args.text, result };
    }

    return new Promise<PreviewPromptResult | undefined>((resolve) => {
        const box = createPromptInputBox();
        const disposables: vscode.Disposable[] = [];
        let finished = false;
        let accepted = false;

        const finish = (value: PreviewPromptResult | undefined) => {
            if (finished) {
                return;
            }
            finished = true;
            for (const disposable of disposables) {
                disposable.dispose();
            }
            disposables.length = 0;
            box.dispose();
            resolve(value);
        };

        if (options.title !== undefined) {
            box.title = options.title;
        }
        box.prompt = options.message;

        disposables.push(box.onDidChangeValue((value) => {
            if (finished) {
                return;
            }
            const validationMessage = options.validate?.(value);
            box.validationMessage = validationMessage;
            if (validationMessage !== undefined) {
                restoreBaseline(editor, baseline);
                return;
            }
            const result = options.transform(value, baseline);
            applyResult(editor, result, false);
        }));

        disposables.push(box.onDidAccept(() => {
            if (finished) {
                return;
            }
            const value = box.value ?? '';
            const validationMessage = options.validate?.(value);
            box.validationMessage = validationMessage;
            if (validationMessage !== undefined) {
                return;
            }
            const result = options.transform(value, baseline);
            applyResult(editor, result, true);
            if (result.error !== undefined) {
                vscode.window.showErrorMessage(result.error);
            }
            accepted = true;
            finish({ text: value, result });
        }));

        disposables.push(box.onDidHide(() => {
            if (finished || accepted) {
                return;
            }
            restoreBaseline(editor, baseline);
            finish(undefined);
        }));

        box.show();
    });
}

// =============================================================================
// TEST SCAFFOLDING
// Unit tests substitute a fake input box with setInputBoxFactory. Production
// builds define __PRODUCTION__ = true so esbuild dead-code-eliminates this
// section; tsc test builds leave it undefined, keeping the scaffolding active.
// =============================================================================

declare const __PRODUCTION__: boolean | undefined;

/**
 * Structural subset of `vscode.InputBox` used by {@link promptWithPreview}
 * so tests can substitute a fake input box.
 *
 * @see https://code.visualstudio.com/api/references/vscode-api#InputBox
 * @see https://code.visualstudio.com/api/references/vscode-api#window.createInputBox
 */
export interface PreviewInputBox {
    title?: string;
    prompt?: string;
    value?: string;
    validationMessage?: string | vscode.InputBoxValidationMessage;
    show(): void;
    hide(): void;
    dispose(): void;
    onDidChangeValue(listener: (value: string) => void): vscode.Disposable;
    onDidAccept(listener: () => void): vscode.Disposable;
    onDidHide(listener: () => void): vscode.Disposable;
}

/** Creates a {@link PreviewInputBox}. */
export type InputBoxFactory = () => PreviewInputBox;

let inputBoxFactory: InputBoxFactory | undefined;

/** Overrides input box creation for tests; omit the factory to reset it. */
export function setInputBoxFactory(factory?: InputBoxFactory) {
    inputBoxFactory = factory;
}

function getTestInputBoxFactory(): (() => vscode.InputBox) | undefined {
    const factory = inputBoxFactory;
    if (factory === undefined) {
        return undefined;
    }
    return () => factory() as unknown as vscode.InputBox;
}
