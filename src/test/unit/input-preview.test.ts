import * as vscode from 'vscode';
import * as assert from 'assert';
import {
    PreviewInputBox,
    PreviewResult,
    promptWithPreview,
    setInputBoxFactory,
    validateRegexInput,
} from '../../extension/inputCapture';

class FakeInputBox implements PreviewInputBox {
    title?: string;
    prompt?: string;
    value = '';
    validationMessage?: string | vscode.InputBoxValidationMessage;
    shown = false;
    disposed = false;
    private changeListeners: ((value: string) => void)[] = [];
    private acceptListeners: (() => void)[] = [];
    private hideListeners: (() => void)[] = [];

    show() {
        this.shown = true;
    }

    hide() {
        this.triggerHide();
    }

    dispose() {
        this.disposed = true;
    }

    onDidChangeValue(listener: (value: string) => void): vscode.Disposable {
        this.changeListeners.push(listener);
        return {
            dispose: () => {
                const index = this.changeListeners.indexOf(listener);
                if (index >= 0) {
                    this.changeListeners.splice(index, 1);
                }
            },
        };
    }

    onDidAccept(listener: () => void): vscode.Disposable {
        this.acceptListeners.push(listener);
        return {
            dispose: () => {
                const index = this.acceptListeners.indexOf(listener);
                if (index >= 0) {
                    this.acceptListeners.splice(index, 1);
                }
            },
        };
    }

    onDidHide(listener: () => void): vscode.Disposable {
        this.hideListeners.push(listener);
        return {
            dispose: () => {
                const index = this.hideListeners.indexOf(listener);
                if (index >= 0) {
                    this.hideListeners.splice(index, 1);
                }
            },
        };
    }

    change(value: string) {
        this.value = value;
        for (const listener of [...this.changeListeners]) {
            listener(value);
        }
    }

    accept() {
        for (const listener of [...this.acceptListeners]) {
            listener();
        }
    }

    triggerHide() {
        for (const listener of [...this.hideListeners]) {
            listener();
        }
    }
}

function fakeEditor(selections: readonly vscode.Selection[]) {
    let current = selections;
    const decorationCalls: Array<readonly (vscode.Range | vscode.DecorationOptions)[]> = [];
    const decorationLog: Array<{
        type: vscode.TextEditorDecorationType;
        ranges: readonly (vscode.Range | vscode.DecorationOptions)[];
    }> = [];
    const editor = {
        get selections() {
            return current;
        },
        set selections(value: readonly vscode.Selection[]) {
            current = value;
        },
        setDecorations(
            type: vscode.TextEditorDecorationType,
            ranges: readonly (vscode.Range | vscode.DecorationOptions)[],
        ) {
            decorationCalls.push(ranges);
            decorationLog.push({ type, ranges });
        },
        revealRange() {},
    } as unknown as vscode.TextEditor;
    return {
        editor,
        decorationCalls,
        decorationLog,
        currentSelections: () => current,
    };
}

function rangeSelection(start: number, end: number) {
    return new vscode.Selection(0, start, 0, end);
}

function selectionBounds(selections: readonly vscode.Selection[]) {
    return selections.map(s => [s.start.character, s.end.character]);
}

function filterTransform(
    text: string,
    original: readonly vscode.Selection[],
): PreviewResult {
    const words = ['foo', 'bar', 'baz'];
    const index = words.indexOf(text);
    if (index < 0) {
        return { selections: [] };
    }
    const selection = original[index];
    return {
        selections: [selection],
        highlightRanges: [new vscode.Range(selection.start, selection.end)],
    };
}

const baseline = [
    rangeSelection(0, 3),
    rangeSelection(4, 7),
    rangeSelection(8, 11),
];

suite('Input preview lifecycle', () => {
    teardown(() => setInputBoxFactory());

    test('changes preview from baseline without compounding', async () => {
        const { editor, currentSelections } = fakeEditor(baseline);
        const box = new FakeInputBox();
        setInputBoxFactory(() => box);
        const pending = promptWithPreview(undefined, editor, {
            message: 'filter',
            transform: filterTransform,
        });
        assert.strictEqual(box.shown, true);
        assert.strictEqual(box.prompt, 'filter');

        box.change('bar');
        assert.deepStrictEqual(selectionBounds(currentSelections()), [[4, 7]]);

        box.change('baz');
        assert.deepStrictEqual(selectionBounds(currentSelections()), [[8, 11]]);

        box.change('foo');
        assert.deepStrictEqual(selectionBounds(currentSelections()), [[0, 3]]);

        box.triggerHide();
        assert.strictEqual(await pending, undefined);
        assert.deepStrictEqual(
            selectionBounds(currentSelections()),
            [[0, 3], [4, 7], [8, 11]],
        );
        assert.strictEqual(box.disposed, true);
    });

    test('invalid regex shows message and restores baseline preview', async () => {
        const { editor, decorationCalls, currentSelections } = fakeEditor(baseline);
        const box = new FakeInputBox();
        setInputBoxFactory(() => box);
        let transforms = 0;
        const pending = promptWithPreview(undefined, editor, {
            message: 'regex',
            validate: validateRegexInput,
            transform: (text, original) => {
                transforms++;
                return filterTransform(text, original);
            },
        });

        box.change('bar');
        assert.deepStrictEqual(selectionBounds(currentSelections()), [[4, 7]]);
        assert.ok(decorationCalls[decorationCalls.length - 1].length > 0);
        assert.strictEqual(transforms, 1);

        box.change('[');
        assert.strictEqual(box.validationMessage, 'Invalid regular expression');
        assert.deepStrictEqual(
            selectionBounds(currentSelections()),
            [[0, 3], [4, 7], [8, 11]],
        );
        assert.deepStrictEqual(decorationCalls[decorationCalls.length - 1], []);
        assert.strictEqual(transforms, 1);

        box.accept();
        await Promise.resolve();
        assert.strictEqual(box.disposed, false);
        assert.strictEqual(box.validationMessage, 'Invalid regular expression');

        box.triggerHide();
        assert.strictEqual(await pending, undefined);
        assert.deepStrictEqual(
            selectionBounds(currentSelections()),
            [[0, 3], [4, 7], [8, 11]],
        );
    });

    test('accept commits preview and later hide does not restore', async () => {
        const { editor, decorationCalls, currentSelections } = fakeEditor(baseline);
        const box = new FakeInputBox();
        setInputBoxFactory(() => box);
        const pending = promptWithPreview(undefined, editor, {
            message: 'filter',
            transform: filterTransform,
        });

        box.change('bar');
        assert.ok(decorationCalls[decorationCalls.length - 1].length > 0);
        box.accept();
        const result = await pending;
        assert.strictEqual(result?.text, 'bar');
        assert.deepStrictEqual(selectionBounds(currentSelections()), [[4, 7]]);
        assert.deepStrictEqual(decorationCalls[decorationCalls.length - 1], []);
        assert.strictEqual(box.disposed, true);

        box.triggerHide();
        assert.deepStrictEqual(selectionBounds(currentSelections()), [[4, 7]]);
    });

    test('cancel restores selections and clears preview decorations', async () => {
        const { editor, decorationCalls, currentSelections } = fakeEditor(baseline);
        const box = new FakeInputBox();
        setInputBoxFactory(() => box);
        const pending = promptWithPreview(undefined, editor, {
            message: 'filter',
            transform: filterTransform,
        });

        box.change('bar');
        assert.ok(decorationCalls[decorationCalls.length - 1].length > 0);
        box.triggerHide();
        assert.strictEqual(await pending, undefined);
        assert.deepStrictEqual(
            selectionBounds(currentSelections()),
            [[0, 3], [4, 7], [8, 11]],
        );
        assert.deepStrictEqual(decorationCalls[decorationCalls.length - 1], []);
        assert.strictEqual(box.disposed, true);
    });

    test('args.text bypasses the input box', async () => {
        const { editor, currentSelections } = fakeEditor(baseline);
        let factoryCalls = 0;
        setInputBoxFactory(() => {
            factoryCalls++;
            return new FakeInputBox();
        });
        const result = await promptWithPreview({ text: 'bar' }, editor, {
            message: 'filter',
            transform: filterTransform,
        });
        assert.strictEqual(factoryCalls, 0);
        assert.strictEqual(result?.text, 'bar');
        assert.deepStrictEqual(selectionBounds(currentSelections()), [[4, 7]]);
    });

    test('uses distinct decorations for selections and matched ranges', async () => {
        const { editor, decorationLog } = fakeEditor(baseline);
        const box = new FakeInputBox();
        setInputBoxFactory(() => box);
        const matchRange = new vscode.Range(
            new vscode.Position(0, 8),
            new vscode.Position(0, 9),
        );
        const pending = promptWithPreview(undefined, editor, {
            message: 'split',
            transform: (_text, original) => ({
                selections: [original[1]],
                highlightRanges: [matchRange],
            }),
        });

        box.change('x');
        const lastTwo = decorationLog.slice(-2);
        assert.notStrictEqual(lastTwo[0].type, lastTwo[1].type);
        const bounds = lastTwo.map(({ ranges }) => ranges.map((r) => {
            const range = r instanceof vscode.Range ? r : r.range;
            return [range.start.character, range.end.character];
        }));
        assert.deepStrictEqual(bounds, [[[8, 9]], [[4, 7]]]);

        box.triggerHide();
        assert.strictEqual(await pending, undefined);
    });

    test('setInputBoxFactory overrides the default factory', async () => {
        const { editor, currentSelections } = fakeEditor(baseline);
        const box = new FakeInputBox();
        setInputBoxFactory(() => box);
        try {
            const pending = promptWithPreview(undefined, editor, {
                message: 'filter',
                transform: filterTransform,
            });
            box.change('foo');
            assert.deepStrictEqual(selectionBounds(currentSelections()), [[0, 3]]);
            box.triggerHide();
            assert.strictEqual(await pending, undefined);
        } finally {
            setInputBoxFactory();
        }
    });
});
