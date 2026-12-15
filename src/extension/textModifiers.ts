import * as vscode from 'vscode';

interface NumberUpdateArgs {
    by?: number;
    stepEachSelection?: boolean;
}

function changeNumberHelper(text: string, index: number, args: NumberUpdateArgs) {
    let number = parseInt(text);
    const step = args.by || 1;
    if (args.stepEachSelection) {
        number += step * index;
    } else {
        number += step;
    }
    return number.toString();
}

function findClosestNumberRange(
    document: vscode.TextDocument,
    pos: vscode.Position,
): vscode.Range | undefined {
    const line = document.lineAt(pos.line);
    const regex = /-?[0-9]+/g;
    const character = pos.character;
    let chosen: { start: number; end: number } | undefined;
    let bestDistance = Infinity;

    let match: RegExpExecArray | null;
    while ((match = regex.exec(line.text)) !== null) {
        const start = match.index;
        const end = start + match[0].length;
        let distance: number;
        if (character < start) {
            distance = start - character;
        } else if (character > end) {
            distance = character - end;
        } else {
            distance = 0;
        }
        if (distance > bestDistance) {
            break;
        }
        bestDistance = distance;
        chosen = { start, end };
    }

    if (!chosen) {
        return;
    }
    return new vscode.Range(pos.line, chosen.start, pos.line, chosen.end);
}

async function changeClosestNumber(args: NumberUpdateArgs) {
    const editor = vscode.window.activeTextEditor;
    if (editor) {
        const ranges = editor.selections.map(sel =>
            findClosestNumberRange(editor.document, sel.active),
        );
        const missingIndex = ranges.findIndex(range => !range);
        if (missingIndex >= 0) {
            vscode.window.showErrorMessage(
                'No number found near the cursor.',
            );
            return;
        }

        await editor.edit((edit) => {
            for (let i = 0; i < ranges.length; i++) {
                const range = ranges[i]!;
                edit.replace(
                    range,
                    changeNumberHelper(editor.document.getText(range), i, args),
                );
            }
        });
    }
}

async function changeNumber(args: NumberUpdateArgs) {
    const editor = vscode.window.activeTextEditor;
    if (editor) {
        const selTexts = editor.selections.map(s => editor.document.getText(s));
        const badTexts = selTexts.filter(s => !/[0-9]/.test(s));
        if (badTexts.length > 0) {
            vscode.window.showErrorMessage(
                `The selected text '${badTexts[0]}' is not a number.`,
            );
            return;
        }

        await editor.edit((edit) => {
            for (let i = 0; i < editor.selections.length; i++) {
                edit.replace(
                    editor.selections[i],
                    changeNumberHelper(selTexts[i], i, args),
                );
            }
        });
    }
}

export function registerTextModifiers(context: vscode.ExtensionContext) {
    /**
     * @section Number Editing
     * @sectionBody These commands increment or decrement a selected number, or the
     * closest number to a cursor.
     * @command incrementNumber
     * @order 5
     *
     * Increase all numbers by 1.
     */
    context.subscriptions.push(
        vscode.commands.registerCommand('selection-utilities.incrementNumber', () =>
            changeNumber({ by: 1 }),
        ),
    );

    /**
     * @command decrementNumber
     * @order 5
     *
     * Decrease all numbers by 1.
     */
    context.subscriptions.push(
        vscode.commands.registerCommand('selection-utilities.decrementNumber', () =>
            changeNumber({ by: -1 }),
        ),
    );

    /**
     * @command incrementNumberPerSelection
     * @order 5
     *
     * Increase the first selection by 0, the second by 1, the third by 2, etc.
     */
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'selection-utilities.incrementNumberPerSelection',
            () => changeNumber({ by: 1, stepEachSelection: true }),
        ),
    );

    /**
     * @command decrementNumberPerSelection
     * @order 5
     *
     * Decrease the first selection by 0, the second by 1, the third by 2, etc.
     */
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'selection-utilities.decrementNumberPerSelection',
            () => changeNumber({ by: -1, stepEachSelection: true }),
        ),
    );

    /**
     * @command incrementClosestNumber
     * @order 5
     *
     * Increase the closest number to each cursor by 1. If the cursor is immediately
     * before a number, that number is incremented.
     */
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'selection-utilities.incrementClosestNumber',
            () => changeClosestNumber({ by: 1 }),
        ),
    );

    /**
     * @command decrementClosestNumber
     * @order 5
     *
     * Decrease the closest number to each cursor by 1. If the cursor is immediately
     * before a number, that number is decremented.
     */
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'selection-utilities.decrementClosestNumber',
            () => changeClosestNumber({ by: -1 }),
        ),
    );
}
