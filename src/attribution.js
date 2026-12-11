/**
 * Tool → provider attribution.
 *
 * DSH's tool registry does not record which plugin registered which tool, so
 * providers are derived from the live tool list:
 *
 *   1. `mcp__<server>__*` groups become one provider per MCP server (exact).
 *   2. Every other tool is matched against enabled plugin rows by shared name
 *      segments (module name, entry id, localized title).
 *   3. Tools that match no row stay together in one "other" provider, so every
 *      tool a model can see is controllable.
 *
 * Everything here is pure: no Harness APIs, no I/O. `index.js` feeds it the
 * live tool names and plugin rows; `test/attribution.test.js` pins the rules.
 */

/** Tokens that describe packaging, never a capability. */
const STOPWORDS = new Set([
  'ai', 'api', 'base', 'client', 'core', 'dsh', 'extension', 'host', 'local',
  'node', 'plugin', 'plugins', 'provider', 'server', 'src', 'tool', 'tools', 'ui',
])

/**
 * Common plural/singular spelling in both directions, so a row named
 * `user-questions` still matches the tool `ask_user_question`.
 */
export function singular(token) {
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss') && !token.endsWith('us') && !token.endsWith('is')) {
    return token.slice(0, -1)
  }
  return token
}

/** Every word-ish token of the given strings, plus its singular form. */
export function tokensOf(...values) {
  const tokens = new Set()
  for (const value of values) {
    if (typeof value !== 'string') continue
    for (const raw of value.toLowerCase().split(/[^a-z0-9]+/)) {
      if (raw.length < 2 || STOPWORDS.has(raw)) continue
      tokens.add(raw)
      tokens.add(singular(raw))
    }
  }
  return tokens
}

/** Localized plugin title, tolerant of the shapes the inventory may hand back. */
export function titleOf(meta, fallback) {
  if (typeof meta === 'string' && meta.length > 0) return meta
  if (meta !== null && typeof meta === 'object') {
    for (const key of ['title', 'name', 'label']) {
      const value = meta[key]
      if (typeof value === 'string' && value.length > 0) return value
      if (value !== null && typeof value === 'object') {
        for (const nested of Object.values(value)) {
          if (typeof nested === 'string' && nested.length > 0) return nested
        }
      }
    }
  }
  return fallback
}

/**
 * Normalize one `pluginManager.listPlugins()` entry for attribution, or return
 * `null` when it can never own a model tool.
 *
 * Client UI packages are skipped on purpose: they render other plugins' tools
 * and would otherwise steal the match on name segments like `schedule`.
 */
export function toAttributionRow(row) {
  if (row === null || typeof row !== 'object') return null
  if (row.enabled === false) return null
  const moduleName = typeof row.moduleName === 'string' ? row.moduleName : undefined
  const entryId = typeof row.entryId === 'string' ? row.entryId : undefined
  if (moduleName === undefined && entryId === undefined) return null
  if (moduleName !== undefined && /^@deepseek-ai\/dsh-client-/.test(moduleName)) return null
  if (entryId !== undefined && entryId.startsWith('include:ui-')) return null
  const label = titleOf(row.meta, moduleName ?? entryId)
  return {
    id: `row:${entryId ?? moduleName ?? label}`,
    moduleName: moduleName ?? entryId ?? label,
    entryId: entryId ?? null,
    label,
  }
}

/**
 * Best matching row for a tool name, or `undefined` when no row shares a name
 * segment. Scoring, in order:
 *
 *   - more matching segments wins;
 *   - a longer shared spelling wins;
 *   - a row whose name *starts* the tool name wins over an interior coincidence;
 *   - then the more focused row (fewer tokens);
 *   - then module name, purely for determinism.
 */
export function pickOwner(toolName, rows) {
  const prepared = rows.map(row => (row.tokens instanceof Set
    ? row
    : { ...row, tokens: tokensOf(row.moduleName, row.entryId, row.label) }))
  const segments = [...new Set(toolName.toLowerCase().split('_').map(singular))].filter(segment => segment.length > 0)
  const head = segments[0]
  let best
  for (const row of prepared) {
    let matched = 0
    let weight = 0
    for (const segment of segments) {
      if (!row.tokens.has(segment)) continue
      matched += 1
      weight += segment.length
    }
    if (matched === 0) continue
    const score = matched * 100 + weight + (head !== undefined && row.tokens.has(head) ? 50 : 0)
    if (best === undefined
      || score > best.score
      || (score === best.score && row.tokens.size < best.breadth)
      || (score === best.score && row.tokens.size === best.breadth && row.moduleName.localeCompare(best.row.moduleName) < 0)) {
      best = { row, score, breadth: row.tokens.size }
    }
  }
  return best?.row
}

/**
 * Build the provider list for one tool-name universe.
 *
 * @param {object} input
 * @param {Iterable<string>} input.names live tool names (global ∪ agent view ∪ remembered)
 * @param {Array<{id: string, moduleName: string, entryId?: string|null, label: string}>} input.rows
 * @param {string} [input.otherLabel] label of the catch-all provider
 * @returns {Array<{id: string, kind: 'mcp'|'plugin'|'other', label: string, hint: string, tools: string[]}>}
 */
export function deriveProviders({ names, rows, otherLabel = '其它工具' }) {
  const prepared = rows
    .filter(row => row !== null && typeof row === 'object')
    .map(row => ({
      ...row,
      tokens: row.tokens instanceof Set ? row.tokens : tokensOf(row.moduleName, row.entryId, row.label),
    }))

  const mcp = new Map()
  const rest = []
  for (const name of names) {
    const match = /^mcp__([^_]{1,64})__(.+)$/.exec(name)
    if (match === null) {
      rest.push(name)
      continue
    }
    const list = mcp.get(match[1]) ?? []
    list.push(name)
    mcp.set(match[1], list)
  }

  const providers = []
  for (const [server, tools] of [...mcp].sort((left, right) => left[0].localeCompare(right[0]))) {
    providers.push({ id: `mcp:${server}`, kind: 'mcp', label: server, hint: 'MCP', tools })
  }

  const owned = new Map(prepared.map(row => [row.id, []]))
  const other = []
  for (const name of rest) {
    const owner = pickOwner(name, prepared)
    if (owner === undefined) {
      other.push(name)
      continue
    }
    owned.get(owner.id).push(name)
  }
  for (const row of prepared) {
    const tools = owned.get(row.id)
    if (tools.length === 0) continue
    providers.push({ id: row.id, kind: 'plugin', label: row.label, hint: row.moduleName, tools })
  }
  if (other.length > 0) {
    providers.push({ id: 'other', kind: 'other', label: otherLabel, hint: '未归属到具体插件', tools: other })
  }
  return providers
}
