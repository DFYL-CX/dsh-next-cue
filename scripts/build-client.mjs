/**
 * Emit the single browser bundle DSH loads as \`client.js\`.
 *
 * The two client sources are written as ES modules for tooling (tests import
 * them directly), but the harness expects one factory function. This script
 * erases module syntax and nests both sources inside that factory, so tests and
 * the shipped bundle always derive from the same text.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PLUGIN_ID = 'dsh-next-cue'
const SOURCES = [
  'src/client-core.js',
  'src/composer-dom.js',
  'src/config-card.js',
  'src/client-entry.js',
]

/** Drop top-level import/export syntax; the factory body is a flat script. */
function asScript(source) {
  return source
    .replace(/^\s*import\s+\{[\s\S]*?\}\s+from\s+['"][^'"]+['"]\s*;?\s*$/gmu, '')
    .replace(/^\s*export\s+(?:async\s+)?(?:const|function)\s+/gmu, match => match.replace('export ', ''))
    .trim()
}

export function generateClientBundle() {
  const body = SOURCES
    .map(relative => asScript(readFileSync(join(projectRoot, relative), 'utf8')))
    .join('\n\n')

  return [
    '/* Built by scripts/build-client.mjs from ' + SOURCES.join(' and ') + '. Do not edit. */',
    'window.__ModuleLoader__.load({',
    "  id: '" + PLUGIN_ID + "',",
    '  factory(require) {',
    "    const React = require('react');",
    '',
    body,
    '',
    '    return createClientPlugin(React);',
    '  },',
    '});',
    '',
  ].join('\n')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outPath = join(projectRoot, 'client.js')
  writeFileSync(outPath, generateClientBundle(), 'utf8')
  console.log('Wrote ' + outPath)
}
