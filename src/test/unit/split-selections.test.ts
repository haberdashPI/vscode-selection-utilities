import * as vscode from 'vscode';
import * as assert from 'assert';
import { editorWithText } from './utils';
import { computeSplitSelections } from '../../extension/selectionModifiers';

suite('Selection splitting', () => {
    let editor: vscode.TextEditor;
    const startText = `joe, boe, woe
            moe,b foe,c doe,d
            bill
            phill
        `;

    setup(async () => {
        [editor] = await editorWithText(startText);
        await vscode.commands.executeCommand('editor.action.selectAll');
    });

    test('can split by string', async () => {
        await vscode.commands.executeCommand('selection-utilities.splitBy', {
            text: ',',
        });
        await new Promise(resolve => setTimeout(resolve, 100));
        await vscode.commands.executeCommand('cursorRight');
        await vscode.commands.executeCommand('type', { text: '+' });

        const expected = 'joe+, boe+, woe\n            moe+,b foe+,c doe+,d\n' +
            '            bill\n            phill\n        +';
        assert.strictEqual(editor.document.getText(), expected);
    });

    test('can split by newline', async () => {
        await vscode.commands.executeCommand('selection-utilities.splitByNewline');
        await new Promise(resolve => setTimeout(resolve, 100));
        await vscode.commands.executeCommand('cursorRight');
        await vscode.commands.executeCommand('type', { text: '+' });

        const expected = 'joe, boe, woe+\n            moe,b foe,c doe,d+\n' +
            '            bill+\n            phill+\n        +';
        assert.strictEqual(editor.document.getText(), expected);
    });

    test('can split by regex', async () => {
        await vscode.commands.executeCommand('selection-utilities.splitByRegex', {
            text: ',[a-z]\\s*',
        });
        await new Promise(resolve => setTimeout(resolve, 100));
        await vscode.commands.executeCommand('cursorRight');
        await vscode.commands.executeCommand('type', { text: '+' });

        const expected = 'joe, boe, woe\n            moe+,b foe+,c doe+,d\n' +
            '            bill\n            phill\n        +';
        assert.strictEqual(editor.document.getText(), expected);
    });

    test('can create by string', async () => {
        await vscode.commands.executeCommand('selection-utilities.createBy', {
            text: 'oe',
        });
        await new Promise(resolve => setTimeout(resolve, 100));
        await vscode.commands.executeCommand('cursorRight');
        await vscode.commands.executeCommand('type', { text: '+' });

        const expected = 'joe+, boe+, woe+\n            moe+,b foe+,c doe+,d\n' +
            '            bill\n            phill\n        ';
        assert.strictEqual(editor.document.getText(), expected);
    });

    test('can create by regex', async () => {
        await vscode.commands.executeCommand('selection-utilities.createByRegex', {
            text: '[a-z]\\s+',
        });
        await new Promise(resolve => setTimeout(resolve, 100));
        await vscode.commands.executeCommand('cursorRight');
        await vscode.commands.executeCommand('type', { text: '+' });

        const expected = 'joe, boe, woe\n            moe,b +foe,c +doe,d\n' +
            '            bill\n            phill\n        ';
        assert.strictEqual(editor.document.getText(), expected);
    });
});

suite('Split transformations', () => {
    function bounds(ranges: readonly vscode.Range[]) {
        return ranges.map(r => [r.start.character, r.end.character]);
    }

    test('splits literal string into gaps and match ranges', async () => {
        const [editor] = await editorWithText('a,b,c');
        const whole = [new vscode.Selection(0, 0, 0, 5)];
        const { selections, matches } = computeSplitSelections(
            editor,
            whole,
            ',',
            false,
            false,
        );
        assert.deepStrictEqual(bounds(selections), [[0, 1], [2, 3], [4, 5]]);
        assert.deepStrictEqual(bounds(matches), [[1, 2], [3, 4]]);
    });

    test('creates selections from literal matches', async () => {
        const [editor] = await editorWithText('foo boo');
        const whole = [new vscode.Selection(0, 0, 0, 7)];
        const { selections, matches } = computeSplitSelections(
            editor,
            whole,
            'oo',
            false,
            true,
        );
        assert.deepStrictEqual(bounds(selections), [[1, 3], [5, 7]]);
        assert.deepStrictEqual(bounds(matches), [[1, 3], [5, 7]]);
    });

    test('escapes literal patterns', async () => {
        const [editor] = await editorWithText('a.b axb');
        const whole = [new vscode.Selection(0, 0, 0, 7)];
        const literal = computeSplitSelections(
            editor,
            whole,
            'a.b',
            false,
            true,
        );
        assert.deepStrictEqual(bounds(literal.selections), [[0, 3]]);
        const regex = computeSplitSelections(
            editor,
            whole,
            'a.b',
            true,
            true,
        );
        assert.deepStrictEqual(bounds(regex.selections), [[0, 3], [4, 7]]);
    });

    test('returns no selections when create pattern does not match', async () => {
        const [editor] = await editorWithText('abc');
        const whole = [new vscode.Selection(0, 0, 0, 3)];
        const { selections, matches } = computeSplitSelections(
            editor,
            whole,
            'zz',
            false,
            true,
        );
        assert.deepStrictEqual(selections, []);
        assert.deepStrictEqual(matches, []);
    });

    test('handles zero-length regex matches without duplicating them', async () => {
        const [editor] = await editorWithText('abc');
        const whole = [new vscode.Selection(0, 0, 0, 3)];
        const { selections, matches } = computeSplitSelections(
            editor,
            whole,
            '^',
            true,
            true,
        );
        assert.deepStrictEqual(bounds(selections), [[0, 0]]);
        assert.deepStrictEqual(bounds(matches), [[0, 0]]);
    });
});
