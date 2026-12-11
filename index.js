/**
 * Per-conversation plugin switches — Host half.
 *
 * Every conversation (Session) starts with every plugin enabled. The switches
 * panel stores, per Session, the set of tool providers the user turned off and
 * enforces it for that conversation's Agent only: the provider's tools are
 * removed from that agent's visible tool set, so the model cannot see or call
 * them. Other conversations are untouched.
 *
 * Only the per-agent view (`tools.definitions(agent)`) contains conditionally
 * published tools such as the `ops_*` family, so providers are derived from the
 * viewing Agent; the unscoped global view is the fallback for a conversation
 * that has no live agent yet.
 *
 * Attribution: DSH's tool registry does not record which plugin registered a
 * tool, so providers come from the live tool list:
 *   1. `mcp__<server>__*` groups become one provider per MCP server (exact).
 *   2. Every other tool is matched against enabled plugin rows by shared name
 *      segments (module name, entry id and localized title).
 *   3. Tools that match no row stay together in one "other" provider, so every
 *      tool a model can call is controllable.
 *
 * The Client half reaches this service through a runtime typert contribution
 * registered below; see `client.js` for the matching descriptors.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

import { deriveProviders, toAttributionRow } from './src/attribution.js'

const PACKAGE = 'dsh-session-plugin-switch'
const SERVICE = 'sessionPlugins'
const NAMESPACE = 'sessionPlugins'
const STATE_VERSION = 1

export const name = 'dsh-session-plugin-switch'
export const inject = ['tools', 'typert']

/** Wire codec: the runtime descriptors are JSON-only, so parse is the identity. */
function codec(type, parse) {
  return { mode: 'strict', typeSymbol: `${PACKAGE}#${type}`, create: () => ({ parse }) }
}

const jsonResult = codec('SessionPluginsState', value => value)
const jsonPayload = codec('SessionPluginsPayload', value => value)

function descriptor(method) {
  return {
    id: `${PACKAGE}#${SERVICE}/${method}`,
    service: SERVICE,
    namespace: NAMESPACE,
    method,
    invocation: { kind: 'direct' },
    result: jsonResult,
    parameters: [{ name: 'payload', wire: 'payload', source: 'json', codec: jsonPayload }],
  }
}

const DESCRIPTORS = [
  descriptor('snapshot'),
  descriptor('setEnabled'),
  descriptor('setAll'),
]

function message(error) {
  return error instanceof Error ? error.message : String(error)
}

function stateFile() {
  const home = process.env.DSH_HOME?.trim() || path.join(homedir(), '.dsh')
  return path.join(home, 'session-plugin-switch', 'state.json')
}

class SessionPluginSwitches {
  #ctx
  #file
  #sessions = new Map()
  #agents = new Map()
  #diagnostics = new Map()
  #rows = []
  #rowsAt = 0
  #remembered = new Map()
  #pluginManager = null

  constructor(ctx) {
    this.#ctx = ctx
    this.#file = stateFile()
    this.#load()
    // The Gateway refuses `gateway/binding-invalid` without this binding: it is
    // what generated `@Remote` services carry via the Typert base class.
    this.typertRemote = Object.freeze({ service: this, serviceKey: SERVICE, namespace: NAMESPACE })
  }

  // ---------------------------------------------------------------- state file

  #load() {
    try {
      const parsed = JSON.parse(readFileSync(this.#file, 'utf8'))
      const sessions = parsed === null || typeof parsed !== 'object' ? undefined : parsed.sessions
      if (sessions === null || typeof sessions !== 'object') return
      for (const [id, list] of Object.entries(sessions)) {
        if (!Array.isArray(list)) continue
        const ids = list.filter(entry => typeof entry === 'string')
        if (ids.length > 0) this.#sessions.set(id, new Set(ids))
      }
    } catch (error) {
      if (error?.code !== 'ENOENT') this.#diagnostics.set('state', `读取状态文件失败：${message(error)}`)
    }
  }

  #save() {
    const sessions = {}
    for (const [id, set] of this.#sessions) {
      if (set.size > 0) sessions[id] = [...set].sort()
    }
    try {
      mkdirSync(path.dirname(this.#file), { recursive: true })
      const temporary = `${this.#file}.${process.pid}.tmp`
      writeFileSync(temporary, `${JSON.stringify({ version: STATE_VERSION, updatedAt: new Date().toISOString(), sessions }, null, 2)}\n`)
      renameSync(temporary, this.#file)
      this.#diagnostics.delete('state')
    } catch (error) {
      this.#diagnostics.set('state', `写入状态文件失败：${message(error)}`)
    }
  }

  /** The plugin inventory arrives through a nested injection so a lagging service cannot block us. */
  bindPluginManager(root) {
    try {
      root.inject(['pluginManager'], scope => {
        this.#pluginManager = scope.pluginManager
      })
    } catch {}
    if (this.#pluginManager === null) {
      try {
        this.#pluginManager = root.get('pluginManager')
      } catch {}
    }
  }

  // ------------------------------------------------------------------ providers

  /**
   * Universe of tool names for one conversation. The global view holds
   * unconditional and MCP tools; the per-agent view adds conditionally
   * published tools (`ops_*`). Because a restriction removes names from the
   * per-agent view, names seen earlier in the session are remembered so a
   * switched-off provider stays listed and can be switched back on.
   */
  #toolNames(agent, sessionId) {
    const names = new Set()
    try {
      for (const definition of this.#ctx.tools.definitions()) {
        if (typeof definition?.name === 'string') names.add(definition.name)
      }
    } catch (error) {
      this.#diagnostics.set('tools', `读取工具清单失败：${message(error)}`)
    }
    if (agent !== undefined) {
      try {
        for (const definition of this.#ctx.tools.definitions(agent)) {
          if (typeof definition?.name === 'string') names.add(definition.name)
        }
      } catch (error) {
        this.#diagnostics.set('tools', `读取本对话工具清单失败：${message(error)}`)
      }
    }
    if (sessionId !== undefined) {
      const remembered = this.#remembered.get(sessionId) ?? new Set()
      for (const name of names) remembered.add(name)
      for (const name of remembered) names.add(name)
      this.#remembered.set(sessionId, remembered)
    }
    return [...names].sort()
  }

  #globalNames() {
    const names = []
    try {
      for (const definition of this.#ctx.tools.definitions()) {
        if (typeof definition?.name === 'string') names.push(definition.name)
      }
    } catch {}
    return names
  }

  /** Names the agent currently resolves, used to sanitize a stale deny list. */
  #visibleNames(agent) {
    const names = new Set()
    try {
      for (const definition of this.#ctx.tools.definitions(agent)) {
        if (typeof definition?.name === 'string') names.add(definition.name)
      }
    } catch {}
    return names
  }

  async #pluginRows() {
    const now = Date.now()
    if (this.#rows.length > 0 && now - this.#rowsAt < 4000) return this.#rows
    let rows = []
    try {
      const listed = await this.#pluginManager?.listPlugins()
      const raw = Array.isArray(listed) ? listed : Array.isArray(listed?.value) ? listed.value : []
      for (const candidate of raw) {
        const row = toAttributionRow(candidate)
        if (row !== null) rows.push(row)
      }
      this.#diagnostics.delete('rows')
    } catch (error) {
      this.#diagnostics.set('rows', `读取插件清单失败：${message(error)}`)
    }
    this.#rows = rows
    this.#rowsAt = now
    return rows
  }

  async #providers(agent, sessionId) {
    const names = this.#toolNames(agent, sessionId)
    const rows = await this.#pluginRows()
    return deriveProviders({ names, rows })
  }

  // ------------------------------------------------------------------ decisions

  #disabledOf(sessionId) {
    return this.#sessions.get(sessionId) ?? new Set()
  }

  #denyFor(providers, disabled) {
    if (disabled.size === 0) return []
    const deny = new Set()
    for (const provider of providers) {
      if (!disabled.has(provider.id)) continue
      for (const name of provider.tools) deny.add(name)
    }
    return [...deny].sort()
  }

  // ------------------------------------------------------------- agent binding

  /** Recompute and apply the restriction of every live agent bound to one session. */
  async #refresh(sessionId) {
    const entries = this.#agents.get(sessionId)
    if (entries === undefined || entries.size === 0) return 0
    const disabled = this.#disabledOf(sessionId)
    let applied = 0
    for (const entry of entries) {
      entry.epoch += 1
      const epoch = entry.epoch
      try {
        entry.dispose?.()
      } catch {}
      entry.dispose = undefined
      entry.error = undefined
      if (disabled.size === 0) continue
      let deny = []
      try {
        deny = this.#denyFor(await this.#providers(entry.agent, sessionId), disabled)
      } catch (error) {
        entry.error = message(error)
        continue
      }
      if (deny.length === 0) continue
      // A remembered name may be gone (uninstalled plugin, disconnected MCP
      // server) and restrict rejects unknown names, so keep only names the
      // agent can resolve right now.
      const valid = new Set(this.#globalNames())
      for (const name of this.#visibleNames(entry.agent)) valid.add(name)
      deny = deny.filter(name => valid.has(name))
      if (deny.length === 0) continue
      try {
        entry.agent.ctx.inject(['tools'], scope => {
          if (entry.epoch !== epoch) return
          try {
            entry.dispose = scope.tools.restrict({ deny })
            applied += 1
          } catch (error) {
            entry.error = message(error)
          }
        })
      } catch (error) {
        entry.error = message(error)
      }
    }
    return applied
  }

  attach(agent) {
    const sessionId = typeof agent?.id === 'string' ? agent.id : undefined
    if (sessionId === undefined || agent?.ctx === undefined) return () => {}
    let entries = this.#agents.get(sessionId)
    if (entries === undefined) {
      entries = new Set()
      this.#agents.set(sessionId, entries)
    }
    const entry = { agent, epoch: 0, dispose: undefined, error: undefined }
    entries.add(entry)
    void this.#refresh(sessionId)
    return () => {
      entries.delete(entry)
      entry.epoch += 1
      try {
        entry.dispose?.()
      } catch {}
    }
  }

  /** Attach to agents that already existed when this plugin (re)loaded. */
  attachExisting(root) {
    let registry = null
    try {
      root.inject(['agents'], scope => {
        registry = scope.agents
      })
    } catch {}
    if (registry === null) {
      try {
        registry = root.get('agents')
      } catch {}
    }
    if (registry === null) return
    let live = []
    try {
      live = registry.list() ?? []
    } catch {}
    for (const agent of live) this.attach(agent)
  }

  /** Re-derive every live agent's restriction after the tool registry changed. */
  async refreshAll() {
    for (const sessionId of [...this.#agents.keys()]) await this.#refresh(sessionId)
  }

  detachAll() {
    for (const entries of this.#agents.values()) {
      for (const entry of entries) {
        entry.epoch += 1
        try {
          entry.dispose?.()
        } catch {}
        entry.dispose = undefined
      }
    }
    this.#agents.clear()
  }

  #agentOf(sessionId) {
    const entries = this.#agents.get(sessionId)
    if (entries === undefined || entries.size === 0) return undefined
    return [...entries][0].agent
  }

  // -------------------------------------------------------------------- service

  async snapshot(payload) {
    const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : ''
    const agent = this.#agentOf(sessionId)
    const providers = await this.#providers(agent, sessionId)
    const disabled = [...this.#disabledOf(sessionId)].sort()
    const entries = this.#agents.get(sessionId)
    const errors = entries === undefined
      ? []
      : [...entries].map(entry => entry.error).filter(error => typeof error === 'string')
    return {
      sessionId,
      providers: providers.map(provider => ({
        id: provider.id,
        kind: provider.kind,
        label: provider.label,
        hint: provider.hint,
        tools: provider.tools,
        toolCount: provider.tools.length,
      })),
      disabled,
      hasAgent: agent !== undefined,
      liveAgents: entries === undefined ? 0 : entries.size,
      restrictionErrors: [...new Set(errors)],
      diagnostics: [...this.#diagnostics.values()],
      stateFile: this.#file,
    }
  }

  async setEnabled(payload) {
    const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : ''
    if (sessionId.length === 0) throw new Error('缺少 sessionId')
    const providerId = typeof payload?.providerId === 'string' ? payload.providerId : ''
    if (providerId.length === 0) throw new Error('缺少 providerId')
    const enabled = payload?.enabled !== false
    const disabled = new Set(this.#disabledOf(sessionId))
    if (enabled) disabled.delete(providerId)
    else disabled.add(providerId)
    if (disabled.size === 0) this.#sessions.delete(sessionId)
    else this.#sessions.set(sessionId, disabled)
    this.#save()
    await this.#refresh(sessionId)
    return this.snapshot({ sessionId })
  }

  async setAll(payload) {
    const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId : ''
    if (sessionId.length === 0) throw new Error('缺少 sessionId')
    if (payload?.enabled === false) {
      const providers = await this.#providers(this.#agentOf(sessionId), sessionId)
      this.#sessions.set(sessionId, new Set(providers.map(provider => provider.id)))
    } else {
      this.#sessions.delete(sessionId)
    }
    this.#save()
    await this.#refresh(sessionId)
    return this.snapshot({ sessionId })
  }
}

export function apply(ctx) {
  const service = new SessionPluginSwitches(ctx)
  service.bindPluginManager(ctx)

  // Provide on the plugin's own context: the Gateway resolves invocation
  // `service` names from the root context, so a service provided inside an
  // injection child is invisible to every Remote call.
  ctx.provide(SERVICE, service)

  ctx.inject(['typert'], scope => {
    scope.typert.register({
      package: PACKAGE,
      face: 'host',
      schemas: [],
      model: { services: [], events: [], objects: [] },
      invocations: DESCRIPTORS,
    })
  })

  ctx.effect(() => {
    const off = ctx.on('agent/created', payload => {
      service.attach(payload?.agent)
    })
    service.attachExisting(ctx)
    return () => {
      off()
      service.detachAll()
    }
  }, 'session-plugin-switch: per-conversation tool restrictions')

  // A newly connected MCP server (or any reload) changes the tool list; the
  // stored decision still applies, so re-derive the restrictions.
  ctx.effect(() => {
    let timer
    const onChange = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        void service.refreshAll().catch(error => {
          ctx.logger?.warn?.(`session-plugin-switch: refresh failed: ${message(error)}`)
        })
      }, 150)
    }
    const off = ctx.on('tools/change', onChange)
    return () => {
      clearTimeout(timer)
      off()
    }
  }, 'session-plugin-switch: tool registry refresh')
}
