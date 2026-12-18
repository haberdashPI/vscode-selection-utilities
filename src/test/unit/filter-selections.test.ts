import * as vscode from 'vscode';
import * as assert from 'assert';
import { editorWithText } from './utils';
import { computeFilteredSelectionsAndMatches } from '../../extension/selectionFilters';

suite('Selection filtering', () => {
    let editor: vscode.TextEditor;

    async function setupCursors(editor: vscode.TextEditor) {
        await vscode.commands.executeCommand('selection-utilities.cancelSelection');

        // Setup initial cursors at the beginning of each line
        editor.selections = [
            new vscode.Selection(0, 0, 0, 0),
            new vscode.Selection(1, 12, 1, 12),
            new vscode.Selection(2, 12, 2, 12),
            new vscode.Selection(3, 12, 3, 12),
        ];

        await vscode.commands.executeCommand('selection-utilities.moveBy', {
            unit: 'word',
            value: 1,
            boundary: 'both',
            selectWhole: true,
        });
    }

    test('can filter by inclusion', async () => {
        [editor] = await editorWithText(`joe
            moe
            bill
            phill`);
        await setupCursors(editor);

        await vscode.commands.executeCommand('selection-utilities.includeBy', {
            text: 'oe',
        });
        await vscode.commands.executeCommand('deleteRight');

        const expected = `
            bill
            phill`;
        assert.equal(editor.document.getText().trim(), expected.trim());
    });

    test('can filter by exclusion', async () => {
        [editor] = await editorWithText(`joe
            moe
            bill
            phill`);
        await setupCursors(editor);

        await vscode.commands.executeCommand('selection-utilities.excludeBy', {
            text: 'oe',
        });
        await vscode.commands.executeCommand('deleteRight');

        const expected = `joe
            moe`;
        assert.equal(editor.document.getText().trim(), expected.trim());
    });

    test('can filter by regex inclusion', async () => {
        [editor] = await editorWithText(`joe
            moe
            bill
            phill`);
        await setupCursors(editor);

        await vscode.commands.executeCommand('selection-utilities.includeByRegex', {
            text: '^[jb]',
        });
        await vscode.commands.executeCommand('deleteRight');

        const expected = `
            moe
            
            phill`;
        assert.equal(editor.document.getText().trim(), expected.trim());
    });

    test('can filter by regex exclusion', async () => {
        [editor] = await editorWithText(`joe
            moe
            bill
            phill`);
        await setupCursors(editor);

        await vscode.commands.executeCommand('selection-utilities.excludeByRegex', {
            text: '^[jb]',
        });
        await vscode.commands.executeCommand('deleteRight');

        const expected = `joe
            
            bill`;
        assert.equal(editor.document.getText().trim(), expected.trim());
    });

    test('computeFilteredSelectionsAndMatches escapes literal patterns', async () => {
        [editor] = await editorWithText('a.b axb');
        const selections = [
            new vscode.Selection(0, 0, 0, 3),
            new vscode.Selection(0, 4, 0, 7),
        ];
        const literal = computeFilteredSelectionsAndMatches(
            editor,
            selections,
            'a.b',
            true,
            false,
        );
        assert.deepStrictEqual(
            literal.selections.map(s => [s.start.character, s.end.character]),
            [[0, 3]],
        );
        assert.deepStrictEqual(
            literal.highlightRanges?.map(r => [r.start.character, r.end.character]),
            [[0, 3]],
        );
        const regex = computeFilteredSelectionsAndMatches(
            editor,
            selections,
            'a.b',
            true,
            true,
        );
        assert.deepStrictEqual(
            regex.selections.map(s => [s.start.character, s.end.character]),
            [[0, 3], [4, 7]],
        );
        assert.deepStrictEqual(
            regex.highlightRanges?.map(r => [r.start.character, r.end.character]),
            [[0, 3], [4, 7]],
        );
    });

    test('computeFilteredSelectionsAndMatches highlights matched substrings', async () => {
        [editor] = await editorWithText('joe moe bill');
        const selections = [
            new vscode.Selection(0, 0, 0, 3),
            new vscode.Selection(0, 4, 0, 7),
            new vscode.Selection(0, 8, 0, 12),
        ];
        const result = computeFilteredSelectionsAndMatches(
            editor,
            selections,
            'oe',
            true,
            false,
        );
        assert.deepStrictEqual(
            result.selections.map(s => [s.start.character, s.end.character]),
            [[0, 3], [4, 7]],
        );
        assert.deepStrictEqual(
            result.highlightRanges?.map(r => [r.start.character, r.end.character]),
            [[1, 3], [5, 7]],
        );
    });

    test('computeFilteredSelectionsAndMatches handles multiline matches', async () => {
        [editor] = await editorWithText('foo\nbar\nbaz');
        const selection = new vscode.Selection(0, 0, 2, 3);
        const result = computeFilteredSelectionsAndMatches(
            editor,
            [selection],
            'bar',
            true,
            false,
        );
        assert.deepStrictEqual(
            result.selections.map(s => [
                s.start.line, s.start.character, s.end.line, s.end.character,
            ]),
            [[0, 0, 2, 3]],
        );
        assert.strictEqual(result.highlightRanges?.length, 1);
        const highlight = result.highlightRanges![0];
        assert.deepStrictEqual(
            [
                highlight.start.line, highlight.start.character,
                highlight.end.line, highlight.end.character,
            ],
            [1, 0, 1, 3],
        );
    });

    test('computeFilteredSelectionsAndMatches returns empty for no match', async () => {
        [editor] = await editorWithText('abc def');
        const selections = [
            new vscode.Selection(0, 0, 0, 3),
            new vscode.Selection(0, 4, 0, 7),
        ];
        const included = computeFilteredSelectionsAndMatches(
            editor,
            selections,
            'zzz',
            true,
            false,
        );
        assert.deepStrictEqual(included.selections, []);
        assert.deepStrictEqual(included.highlightRanges, []);
        const excluded = computeFilteredSelectionsAndMatches(
            editor,
            selections,
            'abc',
            false,
            true,
        );
        assert.deepStrictEqual(
            excluded.selections.map(s => [s.start.character, s.end.character]),
            [[4, 7]],
        );
        assert.deepStrictEqual(
            excluded.highlightRanges?.map(r => [r.start.character, r.end.character]),
            [[0, 3]],
        );
    });
});
