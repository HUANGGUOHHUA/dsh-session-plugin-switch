import assert from 'node:assert/strict'
import { test } from 'node:test'

import { deriveProviders, pickOwner, singular, toAttributionRow, tokensOf } from '../src/attribution.js'

// Build rows the way the Host half does: through the inventory normalizer, so
// the client-UI exclusion is part of every test.
const row = (moduleName, entryId = `include:${moduleName}`, label = moduleName) => toAttributionRow({
  moduleName,
  entryId,
  enabled: true,
  meta: { title: label },
})

test('singular folds only ordinary plural s', () => {
  assert.equal(singular('questions'), 'question')
  assert.equal(singular('ops'), 'ops')
  assert.equal(singular('boss'), 'boss')
  assert.equal(singular('bus'), 'bus')
  assert.equal(singular('analysis'), 'analysis')
})

test('tokens drop packaging words and keep both spellings', () => {
  const tokens = tokensOf('@deepseek-ai/dsh-tool-user-questions')
  assert.ok(tokens.has('user'))
  assert.ok(tokens.has('question'))
  assert.ok(tokens.has('questions'))
  assert.ok(!tokens.has('tool'))
  assert.ok(!tokens.has('dsh'))
})

test('an MCP server becomes exactly one provider', () => {
  const providers = deriveProviders({
    names: ['mcp__memory__memory_info', 'mcp__memory__memory_save', 'mcp__rea__analyze'],
    rows: [],
  })
  assert.deepEqual(providers.map(provider => provider.id), ['mcp:memory', 'mcp:rea'])
  assert.deepEqual(providers[0].tools, ['mcp__memory__memory_info', 'mcp__memory__memory_save'])
  assert.equal(providers[0].kind, 'mcp')
})

test('a tool is attributed to the row that starts its name', () => {
  const rows = [row('dsh-ops'), row('@deepseek-ai/dsh-tool-result-pruner')]
  assert.equal(pickOwner('ops_bash', rows)?.id, 'row:include:dsh-ops')
  // `ops_result` shares `result` with the pruner, but `ops` starts the name.
  assert.equal(pickOwner('ops_result', rows)?.id, 'row:include:dsh-ops')
})

test('plural in the row name still matches the tool', () => {
  const rows = [row('@deepseek-ai/dsh-tool-user-questions')]
  assert.equal(pickOwner('ask_user_question', rows)?.id, 'row:include:@deepseek-ai/dsh-tool-user-questions')
})

test('client UI packages never claim tools', () => {
  assert.equal(toAttributionRow({ entryId: 'include:ui-schedule', moduleName: '@deepseek-ai/dsh-client-ui-schedule', enabled: true }), null)
  // Same capability, host package: kept.
  assert.notEqual(toAttributionRow({ entryId: 'include:schedule', moduleName: '@deepseek-ai/dsh-schedule', enabled: true }), null)
})

test('a host package wins over an equally named client package', () => {
  const providers = deriveProviders({
    names: ['schedule_create', 'schedule_list'],
    rows: [
      row('@deepseek-ai/dsh-client-ui-schedule', 'include:ui-schedule'),
      row('@deepseek-ai/dsh-schedule', 'include:schedule'),
    ],
  })
  const owners = providers.filter(provider => provider.kind === 'plugin')
  assert.equal(owners.length, 1)
  assert.equal(owners[0].hint, '@deepseek-ai/dsh-schedule')
})

test('disabled rows and rows without identity are skipped', () => {
  assert.equal(toAttributionRow({ entryId: 'include:x', moduleName: 'x', enabled: false }), null)
  assert.equal(toAttributionRow({}), null)
  assert.equal(toAttributionRow(null), null)
})

test('unmatched tools still land in the catch-all', () => {
  const providers = deriveProviders({ names: ['read', 'write', 'glob'], rows: [row('dsh-ops')] })
  assert.equal(providers.length, 1)
  assert.equal(providers[0].id, 'other')
  assert.equal(providers[0].kind, 'other')
  assert.deepEqual(providers[0].tools, ['read', 'write', 'glob'])
})

test('provider ids stay stable while tools come and go', () => {
  const rows = [row('dsh-ops')]
  const before = deriveProviders({ names: ['ops_bash', 'ops_grep'], rows })
  const after = deriveProviders({ names: ['ops_bash'], rows })
  assert.equal(before[0].id, after[0].id)
  assert.deepEqual(after[0].tools, ['ops_bash'])
})

test('an empty universe derives no providers', () => {
  assert.deepEqual(deriveProviders({ names: [], rows: [row('dsh-ops')] }), [])
})
