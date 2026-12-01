import type { HighlighterCore, ThemedToken } from 'shiki/types';

const grammars = {
  bash: () => import('shiki/langs/bash.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  dockerfile: () => import('shiki/langs/dockerfile.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  ini: () => import('shiki/langs/ini.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  'objective-c': () => import('shiki/langs/objective-c.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
};
type Language = keyof typeof grammars;
const aliases: Record<string, Language> = {
  'c++': 'cpp', 'c#': 'csharp', cs: 'csharp', js: 'javascript', py: 'python', rs: 'rust', sh: 'bash', shell: 'bash',
  ts: 'typescript', yml: 'yaml', md: 'markdown', rb: 'ruby', kt: 'kotlin', htm: 'html',
  h: 'c', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', hxx: 'cpp', m: 'objective-c', mjs: 'javascript', cjs: 'javascript',
};
const resolveLanguage = (name: string): Language | undefined =>
  Object.hasOwn(grammars, name) ? name as Language : Object.hasOwn(aliases, name) ? aliases[name] : undefined;

export function codeLanguage(language = '', path = '') {
  const file = path.split('/').at(-1)?.toLowerCase() ?? '';
  return resolveLanguage(language.trim().toLowerCase()) ?? (file === 'dockerfile' ? 'dockerfile' : resolveLanguage(file.includes('.') ? file.split('.').at(-1)! : ''));
}

const themes = {
  dark: () => import('shiki/themes/github-dark.mjs'),
  light: () => import('shiki/themes/github-light.mjs'),
};
let highlighter: Promise<HighlighterCore> | undefined;
function engine() {
  highlighter ??= Promise.all([import('shiki/core'), import('shiki/engine/oniguruma')])
    .then(([{ createHighlighterCore }, { createOnigurumaEngine }]) =>
      createHighlighterCore({ themes: [], langs: [], engine: createOnigurumaEngine(import('shiki/wasm')) }))
    .catch(error => { highlighter = undefined; throw error; });
  return highlighter;
}
export async function highlightCode(text: string, language: Language, theme: 'dark' | 'light'): Promise<ThemedToken[][]> {
  const core = await engine(), themeName = `github-${theme}`;
  await Promise.all([
    !core.getLoadedLanguages().includes(language) && core.loadLanguage(grammars[language]()),
    !core.getLoadedThemes().includes(themeName) && core.loadTheme(themes[theme]()),
  ]);
  return core.codeToTokensBase(text, { lang: language, theme: themeName });
}
