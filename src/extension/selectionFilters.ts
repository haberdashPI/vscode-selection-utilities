import * as vscode from 'vscode';
import {
    TokenArgs,
    RegexTokenArgs,
    tokenArgs,
    regexTokenArgs,
    promptWithPreview,
    buildSearchRegex,
    validateRegexInput,
} from './inputCapture';
import { validateInput } from './util';

export function registerSelectionFilters(context: vscode.ExtensionContext) {
    /**
     * @command includeBy
     * @order -2
     * @section Selection Filters
     *
     * Include all selections that match the given string.
     *
     * ## Arguments
     * - `text`: Optional; the string selections must match. If not provided, a prompt will
     *   be shown to the user with a live preview of the matching selections.
     */
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'selection-utilities.includeBy',
            (args_: unknown) => {
                const args = validateInput(
                    'selection-utilities.includeBy',
                    args_,
                    tokenArgs,
                );
                if (!args) {
                    return;
                }
                return filterBy(args, true);
            },
        ),
    );
    /**
     * @command excludeBy
     * @order -2
     *
     * Exclude all selections that match the given string.
     *
     * ## Arguments
     * - `text`: Optional; the string selections must not match. If not provided, a prompt
     *   will be shown to the user with a live preview of the matching selections.
     */
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'selection-utilities.excludeBy',
            (args_: unknown) => {
                const args = validateInput(
                    'selection-utilities.excludeBy',
                    args_,
                    tokenArgs,
                );
                if (!args) {
                    return;
                }
                return filterBy(args, false);
            },
        ),
    );
    /**
     * @command includeByRegex
     * @order -2
     *
     * Include all selections that match the given regex.
     *
     * ## Arguments
     * - `text`: Optional; the regex selections must match. If not provided, a prompt will
     *   be shown to the user with a live preview of the matching selections.
     */
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'selection-utilities.includeByRegex',
            (args_: unknown) => {
                const args = validateInput(
                    'selection-utilities.includeByRegex',
                    args_,
                    regexTokenArgs,
                );
                if (!args) {
                    return;
                }
                return filterBy(args, true, true);
            },
        ),
    );
    /**
     * @command excludeByRegex
     * @order -2
     *
     * Exclude all selections that match the given regex.
     *
     * ## Arguments
     * - `text`: Optional; the regex selections must match. If not provided, a prompt will
     *   be shown to the user with a live preview of the matching selections.
     */
    context.subscriptions.push(
        vscode.commands.registerCommand(
            'selection-utilities.excludeByRegex',
            (args_: unknown) => {
                const args = validateInput(
                    'selection-utilities.excludeByRegex',
                    args_,
                    regexTokenArgs,
                );
                if (!args) {
                    return;
                }
                return filterBy(args, false, true);
            },
        ),
    );
}

export function computeFilteredSelections(
    editor: vscode.TextEditor,
    selections: readonly vscode.Selection[],
    text: string,
    include: boolean,
    useRegex: boolean,
): vscode.Selection[] {
    const regex = buildSearchRegex(text, useRegex);
    const getText = (x: vscode.Selection) =>
        editor.document.getText(new vscode.Range(x.start, x.end));
    return selections.filter(x =>
        include ? regex.test(getText(x)) : !regex.test(getText(x)),
    );
}

function filterBy(
    args: TokenArgs | RegexTokenArgs | undefined,
    include: boolean,
    useRegex: boolean = false,
) {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
        return;
    }
    if (editor.selection.isEmpty && editor.selections.length <= 1) {
        return;
    }
    const message =
        `Enter a ${useRegex ? 'regular expression' : 'string'} to ` +
        `${include ? 'include' : 'exclude'} selections by:`;
    return promptWithPreview(args, editor, {
        message,
        validate: useRegex ? validateRegexInput : undefined,
        transform: (text, originalSelections) => ({
            selections: computeFilteredSelections(
                editor,
                originalSelections,
                text,
                include,
                useRegex,
            ),
        }),
    });
}
