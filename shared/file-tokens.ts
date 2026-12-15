import type { FileDiff } from "./schemas/diff.schema.js";
import { splitLines } from "./text.js";
import { wholeFileDiff } from "./whole-file-diff.js";

/**
 * Colore des lignes consécutives en repartant de `state`, l'état de la grammaire
 * à la fin des lignes qui les précèdent (undefined en début de fichier). Renvoie
 * les jetons de chaque ligne et l'état après la dernière.
 */
export type Tokenizer<Token, State> = (lines: string[], state: State | undefined) => { tokens: Token[][]; state: State | undefined };

/** Jetons colorés des lignes d'un fichier du diff. */
export interface FileTokens<Token> {
  /** Lignes du côté « nouveau », par `newNo`. */
  newSide: Map<number, Token[]>;
  /** Lignes supprimées, par `oldNo`. */
  oldSide: Map<number, Token[]>;
  /** Lignes d'un correctif qui prend place à la ligne `startLine` du côté « nouveau ». */
  suggestion: (text: string, startLine: number) => Token[][];
}

/** Nombre de lignes entre deux états de grammaire conservés. */
export const STATE_INTERVAL = 100;

/**
 * Colore les lignes du diff d'un fichier. Quand le snapshot conserve le contenu
 * du fichier, chaque ligne est colorée selon tout ce qui la précède de son côté :
 * le côté « ancien » est reconstitué à partir du contenu et des blocs du diff, et
 * un correctif est coloré à la place qu'il occupe. Sans contenu conservé, chaque
 * bloc est coloré isolément.
 */
export function tokenizeFile<Token, State>(fileDiff: FileDiff, tokenize: Tokenizer<Token, State>): FileTokens<Token> {
  const newSide = new Map<number, Token[]>();
  const oldSide = new Map<number, Token[]>();
  const whole = wholeFileDiff(fileDiff);

  if (whole === null || fileDiff.newContent === null) {
    for (const hunk of fileDiff.hunks) {
      const newLines = hunk.lines.filter((line) => line.type !== "del");
      const oldLines = hunk.lines.filter((line) => line.type !== "add");
      tokenize(newLines.map((line) => line.text), undefined).tokens.forEach((tokens, index) => newSide.set(newLines[index].newNo!, tokens));
      tokenize(oldLines.map((line) => line.text), undefined).tokens.forEach((tokens, index) => oldSide.set(oldLines[index].oldNo!, tokens));
    }
    return { newSide, oldSide, suggestion: (text) => tokenize(splitLines(text), undefined).tokens };
  }

  const content = splitLines(fileDiff.newContent);
  const lastShown = Math.max(0, ...fileDiff.hunks.map((hunk) => hunk.newStart + hunk.newLines - 1));
  // États de la grammaire avant les lignes 1, 1 + STATE_INTERVAL, 1 + 2 × STATE_INTERVAL…
  const states: (State | undefined)[] = [undefined];
  for (let start = 0; start < lastShown; start += STATE_INTERVAL) {
    const result = tokenize(content.slice(start, Math.min(start + STATE_INTERVAL, lastShown)), states[states.length - 1]);
    result.tokens.forEach((tokens, index) => newSide.set(start + index + 1, tokens));
    states.push(result.state);
  }
  /** Dernier état conservé au plus tard avant la ligne `line`, et première ligne qui le suit. */
  const stateBefore = (line: number) => {
    const index = Math.min(Math.floor((line - 1) / STATE_INTERVAL), Math.max(0, Math.ceil(lastShown / STATE_INTERVAL) - 1));
    return { state: states[index], from: index * STATE_INTERVAL + 1 };
  };

  // Les deux côtés sont identiques jusqu'à la première modification : le côté « ancien » repart de l'état qui la précède.
  const lines = whole.hunks[0].lines;
  const firstChange = lines.findIndex((line) => line.type !== "context");
  const lastDeleted = lines.findLastIndex((line) => line.type === "del");
  if (lastDeleted !== -1) {
    const { state, from } = stateBefore(firstChange + 1);
    const oldLines = lines.slice(from - 1, lastDeleted + 1).filter((line) => line.type !== "add");
    const { tokens } = tokenize(oldLines.map((line) => line.text), state);
    oldLines.forEach((line, index) => line.type === "del" && oldSide.set(line.oldNo!, tokens[index]));
  }

  const suggestion = (text: string, startLine: number) => {
    const { state, from } = stateBefore(startLine);
    const before = content.slice(from - 1, startLine - 1);
    return tokenize([...before, ...splitLines(text)], state).tokens.slice(before.length);
  };
  return { newSide, oldSide, suggestion };
}
