import * as vscode from 'vscode';
import z from 'zod';
import { updateView } from './selectionMemory';
import { clampedLineTranslate, IHash, validateInput } from './util';
import { cloneDeep } from 'lodash';

export const moveByArgs = z.
    object({
        unit: z.string().optional(),
        select: z.boolean().default(false),
        selectWhole: z.boolean().default(false),
        selectOneUnit: z.boolean().optional(),
        value: z.number().default(1),
        boundary: z.enum(['start', 'end', 'both']).default('start'),
    }).
    strict();

export type MoveByArgs = z.infer<typeof moveByArgs>;

export const narrowToArgs = z.
    object({
        unit: z.string().optional(),
        boundary: z.enum(['start', 'end', 'both']).optional(),
    }).
    strict();

export type NarrowByArgs = z.infer<typeof narrowToArgs>;

interface UnitDef {
    name: string;
    regex: string;
}

interface MultiUnitDef {
    name: string;
    regexs: string | string[];
}

interface MultiLineUnit {
    regexs: RegExp[];
}

const allUnits: IHash<IHash<RegExp | MultiLineUnit>> = {};

const defaultUnits = ['subword', 'word', 'BigWord', 'paragraph', 'section', 'subsection'];

export function updateUnits(event?: vscode.ConfigurationChangeEvent, newid?: string) {
    if (!event || event.affectsConfiguration('selection-utilities')) {
        const ids = Object.keys(allUnits);
        ids.push('[GENERIC]');
        if (newid !== undefined) {
            ids.push(newid);
        }

        for (const id of ids) {
            let config;
            if (id !== '[GENERIC]') {
                config = vscode.workspace.getConfiguration('selection-utilities', {
                    languageId: id,
                });
            } else {
                config = vscode.workspace.getConfiguration('selection-utilities');
            }
            const newUnits = config.get<Array<UnitDef | MultiUnitDef>>('motionUnits');
            const units: IHash<RegExp | MultiLineUnit> = {};
            if (newUnits) {
                for (const unit of newUnits) {
                    if ((unit as UnitDef).regex) {
                        units[unit.name] = RegExp((unit as UnitDef).regex, 'gu');
                    } else if ((unit as MultiUnitDef).regexs) {
                        const unitdef = unit as MultiUnitDef;
                        let regexs: string[];
                        if (unitdef.regexs instanceof Array) {
                            regexs = unitdef.regexs as string[];
                        } else {
                            regexs = [unitdef.regexs as string];
                        }
                        units[unit.name] = {
                            regexs: regexs.map(x => RegExp(x, 'u')),
                        };
                    } else {
                        vscode.window.showErrorMessage('Malformed unit definition');
                    }
                }
            }
            allUnits[id] = units;
        }
    }
}

export function registerUnitMotions(context: vscode.ExtensionContext) {
    /* eslint-disable @stylistic/max-len */
    /**
     * @section Unit Motions
     * @sectionBody Moves or selects text according to a unit. Units are defined by one or
     * more regular expressions.
     * @command moveBy
     *
     * Move or select text according to a given unit. The units are predefined in the
     * configuration for selection utilities. See below for details on how to define your
     * own units.
     *
     * ## Arguments
     *
     * - `unit`: The name of the unit to move or select.
     * - `select`: If true, select the text instead of moving the cursor.
     * - `value`: The number of units to move or select forward. Use negative numbers to
     *   move or select backwards.
     * - `selectWhole`: If true, move the selection so it starts at the beginning of the
     *   unit and ends at the end of the unit. If `value` > 1, multiple units will be
     *   selected.
     * - `selectOneUnit`: Like `selectWhole`, but only one unit is selected when the count
     *   is greater than 1, moving to the nth such unit.
     * - `boundary`: The boundaries to consder when moving. One of "start", "end", "both".
     *   `selectWhole` with `start` set will select from the beginning of one unit up until
     *   the beginning of the next unit.
     *
     * ## Defining Units
     *
     * Units are defined in your configuration file using `selection-utilities.motionUnits`.
     * This is a language-specific configuration option, so you can define a different set
     * of units for each language, if you wish. There are two types of units you can
     * define:
     *
     * ### Single-line units
     *
     * These are the simplest and most common units. They are defined by a single regular
     * expression. They have a "name" and a "regex". For example:
     *
     * ```json
     * {
     *   "selection-utilities.motionUnits": [
     *     {
     *       "name": "word",
     *       "regex": "\\w+"
     *     }
     *   ]
     * }
     * ```
     *
     * This would define a unit called "word" that matches one or more word characters.
     *
     * ### Multi-line units
     *
     * These are units that span multiple lines. They are define by one or more regular
     * expressions. They have a "name" and a "regexs" field. When "regexs" is a single
     * regex string, it will match a serires of lines, all of which must match this regex.
     * For example, to define a unit that matches a contiguous series of lines that
     * have no empty lines in between you could do the following.
     *
     * ```json
     * {
     *   "selection-utilities.motionUnits": [
     *     {
     *       "name": "until",
     *       "regexs": "\\S+"
     *     }
     *   ]
     * }
     * ```
     *
     * Alternatively, you can specify multiple regular expressions, in which case the unit
     * is expected to contain a fixed number of lines, where each line matches one of the
     * listed regexes in sequence. For example, section headers that have one line with
     * at least 10 `/` characters, followed by a line with `// [section name]`,
     * would match the following unit definition:
     *
     * ```json
     * {
     *   "selection-utilities.motionUnits": [
     *     {
     *       "name": "section",
     *       "regexs": ["^/{10,}$", "^// \S+"]
     *     }
     *   ]
     * }
     * ```
     *
     * ## Default Units
     *
     * The default units are defined as follows:
     *
     * ```json
     * {
     *   "selection-utilities.motionUnits": [
     *         {
     *           "name": "BigWord",
     *           "regex": "[^\\s]+"
     *         },
     *         {
     *           "name": "word",
     *           "regex": "(_*[\\p{L}][_\\p{L}0-9]*)|(_+)|([0-9][0-9.]*)|((?<=[\\s\\r\\n])[^\\p{L}^\\s]+(?=[\\s\\r\\n]))"
     *         },
     *         {
     *           "name": "number",
     *           "regex": "[0-9]+"
     *         },
     *         {
     *           "name": "subword",
     *           "regex": "(_*[\\p{L}][0-9\\p{Ll}]+_*)|(_+)|(\\p{Lu}[\\p{Lu}0-9]+_*(?!\\p{Ll}))|(\\p{L})|([^\\p{L}^\\s^0-9])|([0-9][0-9.]*)"
     *         },
     *         {
     *           "name": "subident",
     *           "regex": "(\\p{L}[0-9\\p{Ll}]+)|([0-9][0-9.]*)"
     *         },
     *         {
     *           "name": "paragraph",
     *           "regexs": "\\S+"
     *         },
     *         {
     *           "name": "section",
     *           "regexs": [
     *             ".+",
     *             "^.*========+.*$"
     *           ]
     *         },
     *         {
     *           "name": "subsection",
     *           "regexs": [
     *             ".+",
     *             "^.*(========+|--------+).*$"
     *           ]
     *         }
     *       ]
     *  }
     *  ```
     */
    /* eslint-enable @stylistic/max-len */
    let command = vscode.commands.registerCommand(
        'selection-utilities.moveBy',
        (args_: unknown) => {
            const args = validateInput('selection-utilities.moveBy', args_, moveByArgs);
            if (!args) {
                return;
            }
            const editor = vscode.window.activeTextEditor;
            if (editor) {
                editor.selections = editor.selections.map(moveBy(editor, args));
                updateView(editor);
            }
        },
    );
    context.subscriptions.push(command);

    /**
     * @command narrowTo
     *
     * Selects the next most narrow selection that contains all of a given unit type.
     *
     * For example with text "fooBar" and a selection of "fooBa", `narrowTo` would shrink
     * the selection to "foo" when the `unit` was "subword". This is because the two
     * subwords in this selection are "foo" and "Bar".
     *
     * ## Arguments
     * - `unit`: the name of the unit type to narrow to; see [Motion
     *   Units](/commands/moveBy#defining-units)
     * - `boundary`: the boundaries to narrow to; either `start`, `end`, or `both`.
     */
    command = vscode.commands.registerCommand(
        'selection-utilities.narrowTo',
        (args_: unknown) => {
            const args = validateInput('selection-utilities.narrowTo', args_, narrowToArgs);
            if (!args) {
                return;
            }
            const editor = vscode.window.activeTextEditor;
            if (editor) {
                editor.selections = editor.selections.map(narrowTo(editor, args));
                updateView(editor);
            }
        },
    );
    context.subscriptions.push(command);

    /**
     * @command moveCursorToNextSubword
     *
     * Move cursor to next subword, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToNextSubword
     *
     * Move selection to next subword, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToNextSubword
     *
     * Select to next subword, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveCursorToNextWord
     *
     * Move cursor to next word, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToNextWord
     *
     * Move selection to next word, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToNextWord
     *
     * Select to next word, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveCursorToNextBigWord
     *
     * Move cursor to next non-whitespace characters, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToNextBigWord
     *
     * Move selection to next non-whitespace characters, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToNextBigWord
     *
     * Select to next non-whitespace characters, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveCursorToNextParagraph
     *
     * Move cursor to next paragraph, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToNextParagraph
     *
     * Move selection to next paragraph, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToNextParagraph
     *
     * Select to next paragraph, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveCursorToNextSubsection
     *
     * Move cursor to next subsection, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToNextSubsection
     *
     * Move selection to next subsection, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToNextSubsection
     *
     * Select to next subsection, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveCursorToNextSection
     *
     * Move cursor to next section, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToNextSection
     *
     * Move selection to next section, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToNextSection
     *
     * Select to next section, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveCursorToPreviousSubword
     *
     * Move cursor to previous subword, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToPreviousSubword
     *
     * Move selection to previous subword, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToPreviousSubword
     *
     * Select to subword, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveCursorToPreviousWord
     *
     * Move cursor to previous word, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToPreviousWord
     *
     * Move selection to previous word, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToPreviousWord
     *
     * Select to word, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveCursorToPreviousBigWord
     *
     * Move cursor to previous non-whitespace characters, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToPreviousBigWord
     *
     * Move selection to previous non-whitespace characters, using
     * [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToPreviousBigWord
     *
     * Select to non-whitespace characters, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveCursorToPreviousParagraph
     *
     * Move cursor to previous paragraph, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToPreviousParagraph
     *
     * Move selection to previous paragraph, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToPreviousParagraph
     *
     * Select to paragraph, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveCursorToPreviousSubsection
     *
     * Move cursor to previous subsection, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToPreviousSubsection
     *
     * Move selection to previous subsection, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToPreviousSubsection
     *
     * Select to subsection, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveCursorToPreviousSection
     *
     * Move cursor to previous section, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command moveToPreviousSection
     *
     * Move selection to previous section, using [`moveBy`](/commands/moveBy)
     */

    /**
     * @command selectToPreviousSection
     *
     * Select to section, using [`moveBy`](/commands/moveBy)
     */

    const units = defaultUnits.concat(['WORD']);
    for (const unit of units) {
        for (const dir of ['Next', 'Previous']) {
            for (const selType of ['moveCursorTo', 'moveTo', 'selectTo']) {
                const unitLabel = unit.charAt(0).toUpperCase() + unit.slice(1);
                // console.log("unitLabel: ")
                // console.log(unitLabel)
                let realUnit;
                if (unit === 'WORD') {
                    realUnit = 'BigWord';
                } else {
                    realUnit = unit;
                }
                const args = {
                    unit: realUnit,
                    select: selType !== 'moveCursorTo',
                    selectWhole: selType === 'moveTo',
                    value: dir === 'Next' ? 1 : -1,
                    boundary: 'start' as const,
                };
                const commandName = selType + dir + unitLabel;
                command = vscode.commands.registerCommand(
                    'selection-utilities.' + commandName,
                    (_) => {
                        if (unit === 'WORD') {
                            vscode.window.showWarningMessage(
                                'The `WORD` unit is deprecated. Use `BigWord` instead.',
                            );
                        }
                        const editor = vscode.window.activeTextEditor;
                        if (editor) {
                            editor.selections = editor.selections.map(moveBy(editor, args));
                            updateView(editor);
                        }
                    },
                );
                context.subscriptions.push(command);
            }
        }
    }
}

enum RangePosition {
    First,
    Middle,
    Last,
}

interface Range {
    start?: vscode.Position;
    end?: vscode.Position;
    position?: RangePosition;
}

function* singleLineUnitsForDoc(
    doc: vscode.TextDocument,
    start: vscode.Position,
    unit: RegExp,
    wrapAround: boolean,
    forwards: boolean,
) {
    let offset: number | undefined = start.character;
    for (const [line, i] of linesOf(doc, start, wrapAround || false, forwards)) {
        const matchesItr = regexMatches(unit, line, forwards, offset);
        const matches = forwards ? matchesItr : Array.from(matchesItr).reverse();

        yield* mapIter(matches, ([start, len]) => {
            return {
                start: new vscode.Position(i, start),
                end: new vscode.Position(i, start + len),
            };
        });
        offset = undefined;
    }
}

function* linesOf(
    doc: vscode.TextDocument,
    pos: vscode.Position,
    wrap: boolean,
    forward: boolean,
): Generator<[string, number]> {
    yield [doc.lineAt(pos).text, pos.line];
    let line = pos.line + (forward ? 1 : -1);
    while (forward ? line < doc.lineCount : line >= 0) {
        yield [doc.lineAt(line).text, line];
        line += forward ? 1 : -1;
    }
    if (wrap) {
        line = forward ? 0 : doc.lineCount - 1;
        while (forward ? line < doc.lineCount : line > 0) {
            yield [doc.lineAt(line).text, line];
            line += forward ? 1 : -1;
        }
    }
}

function* regexMatches(
    matcher_: RegExp,
    line: string,
    forward: boolean,
    offset: number | undefined,
): Generator<[number, number]> {
    const matcher = cloneDeep(matcher_);
    matcher.lastIndex = 0;
    let match = matcher.exec(line);
    while (match) {
        if (offset !== undefined && !forward && match.index > offset) {
            return;
        }
        if (offset === undefined || !forward || match.index + match[0].length > offset)
            yield [match.index, match[0].length];
        const newmatch = matcher.exec(line);
        if (newmatch && newmatch.index > match.index) {
            match = newmatch;
        } else {
            match = null;
        }
    }
}

function* mapIter<T, R>(iter: Iterable<T>, fn: (x: T) => R) {
    for (const x of iter) {
        yield fn(x);
    }
}

type Unit = RegExp | MultiLineUnit | string[];
function* unitsForDoc(
    doc: vscode.TextDocument,
    from: vscode.Position,
    unit: Unit,
    forward: boolean,
): Generator<Range> {
    // 'units' to denote the start/end of a document (avoids edge cases downstream)
    const first = new vscode.Position(0, 0);
    const startUnit = {
        start: first,
        end: first,
        position: RangePosition.First,
    };

    const last = lastPosition(doc);
    const endUnit = {
        start: last,
        end: last,
        position: RangePosition.Last,
    };

    if (unit instanceof RegExp) {
        yield* singleLineUnitsForDoc(doc, from, unit, false, forward);
    } else {
        yield* multiLineUnitsForDoc(doc, from, unit as MultiLineUnit, forward);
    }

    yield forward ? endUnit : startUnit;
}

export function popFirst<T>(x: Iterable<T>): T | undefined {
    const itr: Iterator<T> = x[Symbol.iterator]();
    const result: IteratorResult<T, T> = itr.next();
    if (!result.done) {
        return result.value;
    } else {
        return undefined;
    }
}

enum Boundary {
    Start,
    End,
    Both,
}

function* docLines(
    document: vscode.TextDocument,
    from: vscode.Position,
    forward: boolean,
): Generator<[number, string]> {
    yield [from.line, document.lineAt(from).text];
    if (forward) {
        while (from.line + 1 < document.lineCount) {
            from = new vscode.Position(from.line + 1, 0);
            yield [from.line, document.lineAt(from).text];
        }
    } else {
        while (from.line > 0) {
            from = new vscode.Position(from.line - 1, 0);
            yield [from.line, document.lineAt(from).text];
        }
    }
}

function* singleRegexUnitsForDoc(
    document: vscode.TextDocument,
    from: vscode.Position,
    unit: MultiLineUnit,
    forward: boolean,
) {
    let firstMatch: undefined | null | number = undefined;
    function closeMatch(line: number) {
        if (firstMatch !== undefined) {
            const startLine: null | number = forward ? firstMatch : line + 1;
            const endLine: null | number = forward ? line - 1 : firstMatch;
            let endCol: null | number = null;
            if (endLine !== null) {
                endCol = document.lineAt(new vscode.Position(endLine, 0)).range.end.
                    character;
            }
            return {
                start: startLine !== null ? new vscode.Position(startLine, 0) : undefined,
                end:
                    endLine !== null && endCol !== null ?
                            new vscode.Position(endLine, endCol) :
                        undefined,
            };
        }
        return undefined;
    }
    let first = true;
    for (const [line, text] of docLines(document, from, forward)) {
        if (unit.regexs[0].test(text)) {
            if (first) {
                // if the very first line matches, the `from` position could
                // fall in the middle of a sequence of matching lines we
                // represent the fact that we dont' know where this sequence
                // starts using `null`
                firstMatch = null;
            } else if (firstMatch === undefined) {
                firstMatch = line;
            }
        } else {
            const result = closeMatch(line);
            if (result !== undefined) {
                firstMatch = undefined;
                yield result;
            }
        }
        first = false;
    }
    const result = closeMatch(forward ? document.lineCount : -1);
    if (result !== undefined) yield result;
}

function* multiRegexUnitsForDoc(
    document: vscode.TextDocument,
    from: vscode.Position,
    unit: MultiLineUnit,
    forward: boolean,
) {
    const buffer: [number, string][] = [];
    let doesMatch;
    if (forward) {
        doesMatch = (unit: MultiLineUnit, buffer: [number, string][]) => {
            return unit.regexs.every((x, i) => x.test(buffer[i][1]));
        };
    } else {
        doesMatch = (unit: MultiLineUnit, buffer: [number, string][]) => {
            return unit.regexs.every((x, i) => x.test(buffer[buffer.length - (i + 1)][1]));
        };
    }

    const start_from = clampedLineTranslate(from, document, -unit.regexs.length + 1);
    for (const [line, text] of docLines(document, start_from, forward)) {
        buffer.push([line, text]);
        if (buffer.length > unit.regexs.length) {
            buffer.shift();
        }
        if (buffer.length === unit.regexs.length) {
            if (doesMatch(unit, buffer)) {
                const startLine = forward ? buffer[0][0] : buffer[buffer.length - 1][0];
                const endLine = !forward ? buffer[0][0] : buffer[buffer.length - 1][0];
                const endCol = document.lineAt(endLine).range.end.character;
                yield {
                    start: new vscode.Position(startLine, 0),
                    end: new vscode.Position(endLine, endCol),
                };
            }
        }
    }
}

function* multiLineUnitsForDoc(
    doc: vscode.TextDocument,
    from: vscode.Position,
    unit: MultiLineUnit,
    forward: boolean,
): Generator<Range> {
    if (unit.regexs.length > 1) {
        yield* multiRegexUnitsForDoc(doc, from, unit, forward);
    } else {
        yield* singleRegexUnitsForDoc(doc, from, unit, forward);
    }
}

function unitNameToRegex(editor: vscode.TextEditor, name?: string) {
    if (name === undefined) {
        return /\p{L}+/gu;
    }
    const id = editor.document?.languageId || '[GENERIC]';
    if (allUnits[id] === undefined) {
        updateUnits(undefined, id);
    }
    const unit = allUnits[id]?.[name] ?? allUnits['[GENERIC]']?.[name];
    if (unit === undefined) {
        vscode.window.showErrorMessage(
            `No motion unit named "${name}" is defined. ` +
            'Define it in the "selection-utilities.motionUnits" setting.',
        );
    }
    return unit;
}

function toBoundary(args: { boundary?: string }) {
    if (args.boundary === undefined) {
        return Boundary.Start;
    } else if (args.boundary === 'start') {
        return Boundary.Start;
    } else if (args.boundary === 'end') {
        return Boundary.End;
    } else if (args.boundary === 'both') {
        return Boundary.Both;
    } else {
        vscode.window.showErrorMessage(
            'Unexpected value for boundary argument: \'' + args.boundary + '\'.',
        );
        return undefined;
    }
}

function fuseRanges(a: Range, b: Range): Range {
    if (!a?.start) {
        return { start: b?.start, end: a?.end };
    } else if (!a?.end) {
        return { start: a?.start, end: b?.end };
    } else {
        return a;
    }
}

// this handles unit cleanup when looking for two boundaries: when you look for units in one
// direction sometime you miss the start (or end) of a unit you're in the middle of (for
// multi-line units in particular). If we want to resolve the boundaries of a unit, we need
// to look backwards from the starting position.
function* resolveUnitBoundaries(
    resolve: Boundary | undefined,
    units: Generator<Range>,
    document: vscode.TextDocument,
    from: vscode.Position,
    unit: Unit,
    forward: boolean,
): Generator<Range> {
    let backwards: Generator<Range>;
    function* resolveHelper(firstUnit: Range, back: Range): Generator<Range> {
        if (resolve === Boundary.Start) {
            if (forward) {
                if (!firstUnit?.start) {
                    firstUnit = fuseRanges(firstUnit, back);
                    const moreBack = popFirst(backwards);
                    if (moreBack) {
                        back = moreBack;
                    }
                }
                if (back.position !== RangePosition.First) {
                    yield back;
                }
                yield firstUnit;
            } else {
                if (!back?.start) {
                    firstUnit = fuseRanges(firstUnit, back);
                    const moreBack = popFirst(backwards);
                    if (moreBack) {
                        back = moreBack;
                    }
                }
                if (back.position !== RangePosition.First) {
                    yield back;
                }
                yield firstUnit;
            }
        } else if (resolve === Boundary.End) {
            if (!forward) {
                if (!firstUnit?.end) {
                    firstUnit = fuseRanges(firstUnit, back);
                    const moreBack = popFirst(backwards);
                    if (moreBack) {
                        back = moreBack;
                    }
                }
                if (back.position !== RangePosition.Last) {
                    yield back;
                }
                yield firstUnit;
            } else {
                if (!back?.end) {
                    firstUnit = fuseRanges(firstUnit, back);
                    const moreBack = popFirst(backwards);
                    if (moreBack) {
                        back = moreBack;
                    }
                }
                if (back.position !== RangePosition.Last) {
                    yield back;
                }
                yield firstUnit;
            }
        } else if (resolve === Boundary.Both && (!firstUnit?.start || !firstUnit?.end)) {
            yield fuseRanges(firstUnit, back);
        } else {
            yield firstUnit;
        }
    }

    // TODO: this is where I'm currently stumped
    const firstUnit = popFirst(units);
    if (!firstUnit) {
        return;
    } else {
        backwards = unitsForDoc(document, from, unit, !forward);
        let back = popFirst(backwards);
        while (boundsMatch(back, firstUnit)) {
            back = popFirst(backwards);
        }
        if (back) {
            yield* resolveHelper(firstUnit, back);
        }
        yield* units;
    }
}

function lastPosition(document: vscode.TextDocument) {
    const last = document.lineCount - 1;
    const endCol = document.lineAt(last).range.end.character;
    return new vscode.Position(last, endCol);
}

function moveBy(editor: vscode.TextEditor, args: MoveByArgs) {
    const unit = unitNameToRegex(editor, args.unit);
    if (unit === undefined) {
        return (sel: vscode.Selection) => sel;
    }
    const forward = args.value === undefined ? true : args.value > 0;
    const holdSelect = args.select === undefined ? false : args.select;
    const selectWholeUnit = args.selectWhole === undefined ? false : args.selectWhole;
    const selectOneUnit = args.selectOneUnit;

    const boundary = toBoundary(args);
    if (boundary === undefined) {
        return (sel: vscode.Selection) => sel;
    }
    const steps = args.value === undefined ? 1 : Math.abs(args.value);
    if (steps === 0) {
        return (select: vscode.Selection) => select;
    }

    // translate a sequence of units (regex start and stop boundaries)
    // to a sequence of selection points (where we extend the active selection
    // point to a new unit boundary at each step)
    function* selectBoundaries(xs: Generator<Range>, start: vscode.Position | undefined) {
        function withStart(x: vscode.Position) {
            if (start) return new vscode.Selection(start, x);
            else return new vscode.Selection(x, x);
        }
        for (const x of xs) {
            if (boundary === Boundary.Start) {
                if (x.start) yield withStart(x.start);
            } else if (boundary === Boundary.End) {
                if (x.end) yield withStart(x.end);
            } else {
                if (x.start) yield withStart(x.start);
                if (x.end) yield withStart(x.end);
            }
        }
    }

    // translate a sequence of units (regex start and stop boundaries)
    // to a sequence of selections: the selections surround a single
    // unit around from start-to-start, end-to-end or start-to-end
    function* selectUnits(xs: Generator<Range>) {
        if (boundary === Boundary.Both) {
            for (const x of xs) {
                if (x.start && x.end) {
                    if (forward) {
                        yield new vscode.Selection(x.start, x.end);
                    } else {
                        yield new vscode.Selection(x.end, x.start);
                    }
                }
            }
        } else {
            let last: vscode.Position | undefined = undefined;
            let current: vscode.Position | undefined = undefined;
            for (const x of xs) {
                last = current;
                if (boundary === Boundary.Start) {
                    current = x.start;
                } else {
                    current = x.end;
                }
                if (current !== undefined && last !== undefined) {
                    yield new vscode.Selection(last, current);
                }
            }
        }
    }

    // return a function that modifies each selection in turn
    // (it will be applied to all selections)
    return (select: vscode.Selection) => {
        const units = unitsForDoc(editor.document, select.active, unit, forward);
        let selections;
        if (selectWholeUnit) {
            // if we are selecting whole units we need to use `resolveUnitBoundaries`
            // to look possibly backwards from the starting position to resolve
            // the start of a unit
            const resolved = resolveUnitBoundaries(
                boundary,
                units,
                editor.document,
                select.active,
                unit,
                forward,
            );
            selections = selectUnits(resolved);
        } else {
            selections = selectBoundaries(units, holdSelect ? select.anchor : undefined);
        }
        let count = 0; // how many selections have we advanced?
        let lastsel;
        let startSel: vscode.Position | undefined = undefined;
        for (const sel of selections) {
            if (count > 0 || !boundsMatch(sel, select)) {
                if (forward && sel.active.isAfter(select.active)) {
                    count += 1;
                } else if (!forward && sel.active.isBefore(select.active)) {
                    count += 1;
                }
                if (count === 1) {
                    startSel = sel.anchor;
                }
            }
            if (count >= steps) {
                // do we need the selection to start from the first selection region?
                if (!selectOneUnit && startSel && selectWholeUnit) {
                    return new vscode.Selection(startSel, sel.active);
                } else {
                    return sel;
                }
            }
            lastsel = sel;
        }
        if (count > 0 && lastsel) {
            if (!selectOneUnit && startSel) {
                return new vscode.Selection(startSel, lastsel.active);
            } else {
                return lastsel;
            }
        }
        return select;
    };
}

function boundsMatch(x: Range | undefined, y: Range | undefined) {
    let startEqual = false;
    if (x?.start === undefined && y?.start === undefined) {
        startEqual = true;
    } else if (x?.start && y?.start) {
        startEqual = x?.start.isEqual(y.start);
    }

    let endEqual = false;
    if (x?.end === undefined && y?.end === undefined) {
        endEqual = true;
    } else if (x?.end && y?.end) {
        endEqual = x?.end.isEqual(y.end);
    }

    return startEqual && endEqual;
}

function narrowTo(
    editor: vscode.TextEditor,
    args: NarrowByArgs,
): (select: vscode.Selection) => vscode.Selection {
    const unit = unitNameToRegex(editor, args.unit);
    if (unit === undefined) {
        return (sel: vscode.Selection) => sel;
    }

    const boundary = toBoundary(args);
    if (boundary === undefined) {
        return (sel: vscode.Selection) => sel;
    }

    return (select: vscode.Selection) => {
        if (select.anchor.isEqual(select.active)) {
            return select;
        }
        const starts = unitsForDoc(editor.document, select.start, unit, true);
        let start: vscode.Position | undefined;
        for (const s of starts) {
            if (s.start?.isAfterOrEqual(select.end)) break;
            if (s.start?.isAfterOrEqual(select.start)) {
                start = s.start;
                break;
            }
        }
        const stops = unitsForDoc(editor.document, select.end, unit, false);
        let stop: vscode.Position | undefined;
        for (const s of stops) {
            if (s.end?.isBeforeOrEqual(select.start)) break;
            if (s.end?.isBeforeOrEqual(select.end)) {
                stop = s.end;
                break;
            }
        }
        if (!stop || !start) {
            return select;
        }
        if (select.anchor.isBefore(select.active)) {
            return new vscode.Selection(start, stop);
        } else {
            return new vscode.Selection(stop, start);
        }
    };
}
