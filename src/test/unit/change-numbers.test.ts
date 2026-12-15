import * as vscode from 'vscode';
import * as assert from 'assert';
import { editorWithText, cursorToPos } from './utils';

suite('Change numbers', () => {
    let editor: vscode.TextEditor;

    async function setupCursors() {
        await vscode.commands.executeCommand('selection-utilities.cancelSelection');

        const selections = [];
        for (let i = 0; i < 4; i++) {
            const pos = new vscode.Position(i, 0);
            selections.push(new vscode.Selection(pos, new vscode.Position(i, 1)));
        }
        editor.selections = selections;
        await new Promise(resolve => setTimeout(resolve, 200));
    }

    setup(async () => {
        [editor] = await editorWithText('1\n1\n1\n1');
        await setupCursors();
    });

    test('Can increment numbers', async () => {
        await vscode.commands.executeCommand('selection-utilities.incrementNumber');
        const text = editor.document.getText();
        assert.strictEqual(text, '2\n2\n2\n2');
    });

    test('Can decrement numbers', async () => {
        await setupCursors();
        await vscode.commands.executeCommand('selection-utilities.decrementNumber');
        const text = editor.document.getText();
        assert.strictEqual(text, '0\n0\n0\n0');
    });

    test('Can increment numbers per selection', async () => {
        await setupCursors();
        await vscode.commands.executeCommand(
            'selection-utilities.incrementNumberPerSelection',
        );
        const text = editor.document.getText();
        assert.strictEqual(text, '1\n2\n3\n4');
    });

    test('Can decrement numbers per selection', async () => {
        await setupCursors();
        await vscode.commands.executeCommand(
            'selection-utilities.decrementNumberPerSelection',
        );
        const text = editor.document.getText();
        assert.strictEqual(text, '1\n0\n-1\n-2');
    });
});

suite('Change closest numbers', () => {
    let editor: vscode.TextEditor;

    test('Can increment a number to the right of the cursor', async () => {
        [editor] = await editorWithText('value: 42');
        cursorToPos(editor, 0, 7);
        await vscode.commands.executeCommand(
            'selection-utilities.incrementClosestNumber',
        );
        assert.strictEqual(editor.document.getText(), 'value: 43');
    });

    test('Can decrement a number to the right of the cursor', async () => {
        [editor] = await editorWithText('value: 42');
        cursorToPos(editor, 0, 7);
        await vscode.commands.executeCommand(
            'selection-utilities.decrementClosestNumber',
        );
        assert.strictEqual(editor.document.getText(), 'value: 41');
    });

    test('Can increment a number containing the cursor', async () => {
        [editor] = await editorWithText('42');
        cursorToPos(editor, 0, 1);
        await vscode.commands.executeCommand(
            'selection-utilities.incrementClosestNumber',
        );
        assert.strictEqual(editor.document.getText(), '43');
    });

    test('Can increment numbers with multiple cursors', async () => {
        [editor] = await editorWithText('1 and 10\n2 and 20');
        editor.selections = [
            new vscode.Selection(0, 0, 0, 0),
            new vscode.Selection(1, 0, 1, 0),
        ];
        await vscode.commands.executeCommand(
            'selection-utilities.incrementClosestNumber',
        );
        assert.strictEqual(editor.document.getText(), '2 and 10\n3 and 20');
    });

    test('Can increment a negative number', async () => {
        [editor] = await editorWithText('x -2');
        cursorToPos(editor, 0, 2);
        await vscode.commands.executeCommand(
            'selection-utilities.incrementClosestNumber',
        );
        assert.strictEqual(editor.document.getText(), 'x -1');
    });
});
