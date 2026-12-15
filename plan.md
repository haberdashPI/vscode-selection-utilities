# Issue 90: Live preview for string input boxes

## Goal

Implement issue 90: when any of the commands in this extension prompts for a string via an input box, show a live preview of the resulting selections as the user types, matching the interaction model in `../vscode-master-key/src/extension/commands/search.ts:625-666`.

Commands affected — all eight callers of `getInput`:

| File | Commands |
|---|---|
| `src/extension/selectionFilters.ts` | `includeBy`, `excludeBy`, `includeByRegex`, `excludeByRegex` |
| `src/extension/selectionModifiers.ts` | `splitBy`, `splitByRegex`, `createBy`, `createByRegex` |

No other commands use `showInputBox`/`createInputBox` (`src/extension/inputCapture.ts:31` is the only input-box site).

## Design borrowed from `master-key.search`

In `../vscode-master-key/src/extension/commands/search.ts`:

- Creates a persistent `vscode.window.createInputBox()` instead of `showInputBox`.
- `onDidChangeValue` updates state and immediately applies the result to `editor.selections` + decorations.
- `onDidAccept` sets an `accepted` flag and disposes the box, keeping the previewed result.
- `onDidHide` distinguishes accept from cancel; cancel restores the saved baseline selection.
- Matches are highlighted with `createTextEditorDecorationType` using theme colors (`editor.findMatchHighlightBackground` / `Border`), defined in `updateSearchHighlights` (`search.ts:441-465`).

## Implementation plan

### 1. Generalize input capture with a preview lifecycle

Replace/extend `getInput` in `src/extension/inputCapture.ts` with an async helper that owns the input-box lifecycle and preview application. Something shaped like:

```ts
promptWithPreview(args, editor, {
  message,
  validate,
  transform: (text, originalSelections) => {
    selections: vscode.Selection[];
    highlightRanges?: vscode.Range[];
  },
}): Promise<{ text: string; result: ... } | undefined>
```

Behaviour:

- **`args.text` supplied:** skip the input box, compute the transform once from current selections, apply it, and return — preserving existing programmatic API behavior.
- **No `args.text`:** snapshot `editor.selections` as the immutable baseline, create an `InputBox`, set `prompt` (and optionally `title`), then wire:
  - `onDidChangeValue(value)`:
    - Keep `validationMessage` in sync with the existing validator.
    - If invalid, do not preview: restore baseline selections and clear preview decorations so stale results are not shown.
    - If valid, compute the transform **from the original snapshot**, assign `editor.selections`, set preview highlight decorations, and call `updateView(editor)`.
  - `onDidAccept()`:
    - Re-validate; if invalid, keep the box open with its validation message.
    - Otherwise recompute/apply from the original snapshot, mark `accepted`, dispose the box, and leave the result applied.
  - `onDidHide()`:
    - If not accepted, restore the original selections, clear preview decorations, and resolve as cancelled (`undefined`).
    - If accepted, do nothing — the previewed result is now committed.
- Ensure listeners/input box are disposed and only one promise resolution occurs.

### 2. Add a preview highlight decoration

- Add one `vscode.TextEditorDecorationType` using theme defaults like master-key (`backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground')`, `borderColor: new vscode.ThemeColor('editor.findMatchHighlightBorder')`, solid border).
- Use it to show matched strings/delimiters, which is especially useful for `splitBy` (the resulting selections exclude the matched separators) and `createBy` (selections correspond to matches); clear it on cancel/commit/empty results.
- Resulting selections themselves are previewed through `editor.selections`, matching `master-key.search`'s live selection movement.
- No new settings required; theme defaults mirror master-key's fallback behavior.

### 3. Extract pure selection transformations

Make preview and final execution use the exact same code, always computed from the baseline snapshot rather than from the currently previewed selections:

- In `src/extension/selectionFilters.ts`:
  - Extract `computeFilteredSelections(editor, selections, text, include, useRegex): vscode.Selection[]`.
  - Extract shared literal/regex construction (`useRegex ? text : escapeRegex(text)`) so all eight commands use one escaping path.
- In `src/extension/selectionModifiers.ts`:
  - Extract `computeSplitSelections(editor, selections, text, useRegex, into): { selections, matches }`, reusing `matchPos` and collecting match ranges for highlighting.
  - Preserve current split vs. create semantics (`into=false` produces gaps, `into=true` produces match ranges).
- Share regex validation so invalid patterns produce the same `'Invalid regular expression'` message as today.

### 4. Wire the eight command handlers

- `filterBy` in `selectionFilters.ts`: switch to the preview helper; preview assigns the filtered subset; accept applies final subset and calls `updateView(editor)`.
- `splitBy` in `selectionModifiers.ts`: switch to the preview helper; preview assigns flattened split/create selections and highlights matches; accept keeps the existing `'No match for search pattern'` error when the flattened result is empty (do not show this error while typing).
- Preserve all current validation, error messages, and `updateView` calls on commit.

### 5. Edge cases to handle explicitly

- Invalid regex while typing: validation message shown, no preview applied.
- Empty input string and strings with no matches: clear preview decorations and handle zero resulting selections consistently with current command behavior.
- Zero-length regex matches (already special-cased in `matchPos`): ensure preview matches commit output.
- Repeated edits must not compound transformations — always derive from the initial selection snapshot.
- Cancel after preview must restore both selections and decorations.
- Accept must not be undone by the `onDidHide` path.
- `args.text` path must bypass the input box and preview entirely.

### 6. Tests and verification

- Because VS Code's input box is not drivable from extension tests, factor input-box creation behind a tiny injectable factory/interface (defaulting to `vscode.window.createInputBox`) so the lifecycle can be unit tested with a fake input box. Add tests covering:
  - value change updates preview from baseline; repeated changes do not compound,
  - invalid regex updates validation and leaves baseline preview,
  - accept keeps the final preview; hide after accept does not restore,
  - cancel/hide restores original selections and clears decorations,
  - `args.text` bypasses the input box.
- Add pure-transform tests alongside existing `filter-selections.test.ts`, `split-selections.test.ts`, and `select-edits.test.ts` for literal/regex, no-match, and zero-length-match cases.
- Run `mise run check-types`, `mise run lint`, and the relevant tests via `mise run test`.
- Manually verify in an Extension Development Host for all eight commands: live preview while typing, Esc restore, Enter commit, invalid regex messaging, and no-match behavior.

### 7. Documentation

- Update the JSDoc comments for the eight commands in `selectionFilters.ts` / `selectionModifiers.ts` (these generate the docs via `simple-src-docs`) to state that the prompt shows a live preview.
