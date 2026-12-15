import { createHighlighterCore, type GrammarState, type HighlighterCore, type ThemedToken } from 'shiki/core'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'
import { bundledLanguages, bundledLanguagesInfo, type BundledLanguage } from 'shiki/langs'
import type { Tokenizer as LineTokenizer } from '@shared/file-tokens'

export type { ThemedToken }

const THEME = 'github-dark-default'

/** Extensions et noms de fichier absents des identifiants et alias de Shiki. */
const EXTRA_NAMES: Record<string, BundledLanguage> = {
  h: 'c',
  hh: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  htm: 'html',
  svg: 'xml',
  pl: 'perl',
  ex: 'elixir',
  exs: 'elixir',
  makefile: 'make',
  dockerfile: 'dockerfile',
  'blade.php': 'blade',
}

const NAMES = new Map<string, BundledLanguage>()
for (const info of bundledLanguagesInfo) {
  for (const name of [info.id, ...(info.aliases ?? [])]) NAMES.set(name.toLowerCase(), info.id as BundledLanguage)
}
for (const [name, lang] of Object.entries(EXTRA_NAMES)) NAMES.set(name, lang)

/**
 * Langage Shiki d'un fichier, d'après son extension ou son nom ; null quand
 * aucun ne correspond. Une extension composée (`blade.php`) l'emporte sur sa
 * dernière partie (`php`).
 */
export function languageOf(path: string): BundledLanguage | null {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  for (let dot = name.indexOf('.'); dot !== -1; dot = name.indexOf('.', dot + 1)) {
    const lang = NAMES.get(name.slice(dot + 1))
    if (lang) return lang
  }
  return NAMES.get(name) ?? null
}

/** Colore des lignes dans un langage donné, à partir d'un état de sa grammaire. */
export type Tokenizer = LineTokenizer<ThemedToken, GrammarState>

let highlighter: Promise<HighlighterCore> | null = null

function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= createHighlighterCore({
    themes: [import('shiki/themes/github-dark-default.mjs')],
    langs: [],
    engine: createOnigurumaEngine(import('shiki/wasm')),
  })
  return highlighter
}

/** Charge la grammaire de `lang` et renvoie le découpeur en jetons de ce langage. */
export async function loadTokenizer(lang: BundledLanguage): Promise<Tokenizer> {
  const core = await getHighlighter()
  if (!core.getLoadedLanguages().includes(lang)) await core.loadLanguage(bundledLanguages[lang])
  return (lines, state) => {
    if (lines.length === 0) return { tokens: [], state }
    const tokens = core.codeToTokensBase(lines.join('\n'), { lang, theme: THEME, grammarState: state })
    return { tokens, state: core.getLastGrammarState(tokens) }
  }
}
