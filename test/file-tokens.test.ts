import assert from "node:assert/strict";
import test from "node:test";

import { STATE_INTERVAL, tokenizeFile, type Tokenizer } from "../shared/file-tokens.js";
import type { DiffLine, FileDiff } from "../shared/schemas/diff.schema.js";

/** Grammaire réduite : une ligne est `string` entre deux accents graves, `code` ailleurs. */
const tokenize: Tokenizer<string, boolean> = (lines, state) => {
  let inString = state ?? false;
  const tokens = lines.map((line) => {
    const kind = inString ? "string" : "code";
    if (line.includes("`")) inString = !inString;
    return [kind];
  });
  return { tokens, state: inString };
};

const del = (oldNo: number, text: string): DiffLine => ({ type: "del", oldNo, newNo: null, text });
const add = (newNo: number, text: string): DiffLine => ({ type: "add", oldNo: null, newNo, text });

/** Fichier dont la chaîne s'ouvre à la ligne `open` et dont la ligne `changed` est remplacée. */
function replaced(open: number, changed: number, length: number): FileDiff {
  const content = Array.from({ length }, (_, index) => (index + 1 === open ? "html = `" : `line ${index + 1}`));
  content[changed - 1] = "new";
  return {
    path: "a.js",
    newContent: content.join("\n"),
    hunks: [{ header: "", oldStart: changed, oldLines: 1, newStart: changed, newLines: 1, lines: [del(changed, "old"), add(changed, "new")] }],
  };
}

test("a deleted line and a suggestion are coloured like the line they replace, from what precedes them in the file", () => {
  for (const [open, changed] of [
    [1, 3],
    [2, STATE_INTERVAL],
    [2, STATE_INTERVAL + 1],
    [STATE_INTERVAL + 5, 2 * STATE_INTERVAL + 7],
  ]) {
    const file = tokenizeFile(replaced(open, changed, 3 * STATE_INTERVAL), tokenize);
    assert.deepEqual(file.newSide.get(changed), ["string"], `new line ${changed}`);
    assert.deepEqual(file.oldSide.get(changed), ["string"], `deleted line ${changed}`);
    assert.deepEqual(file.suggestion("x\ny", changed), [["string"], ["string"]], `suggestion at ${changed}`);
    assert.deepEqual(file.suggestion("x", open), [["code"]], `suggestion at ${open}`);
  }
});

test("the old side follows its own text once the sides differ", () => {
  const diff: FileDiff = {
    path: "a.js",
    newContent: "start\nhtml = 1\nkept\nnew",
    hunks: [
      { header: "", oldStart: 2, oldLines: 1, newStart: 2, newLines: 1, lines: [del(2, "html = `"), add(2, "html = 1")] },
      { header: "", oldStart: 4, oldLines: 1, newStart: 4, newLines: 1, lines: [del(4, "old"), add(4, "new")] },
    ],
  };
  const file = tokenizeFile(diff, tokenize);
  assert.deepEqual(file.oldSide.get(4), ["string"]);
  assert.deepEqual(file.newSide.get(4), ["code"]);
});

test("without kept content, each hunk is coloured on its own", () => {
  const diff: FileDiff = {
    path: "a.js",
    newContent: null,
    hunks: [{ header: "", oldStart: 1, oldLines: 2, newStart: 0, newLines: 0, lines: [del(1, "html = `"), del(2, "x")] }],
  };
  const file = tokenizeFile(diff, tokenize);
  assert.deepEqual(file.oldSide.get(2), ["string"]);
  assert.equal(file.newSide.size, 0);
});
