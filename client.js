/**
 * Per-conversation plugin switches — Client half.
 *
 * A button in the conversation header utilities opens a panel (rendered in the
 * frame-wide `shell.overlay` layer, so no header overflow can clip it) that
 * lists every tool provider of this conversation with a switch. Every provider
 * starts enabled; turning one off hides its tools from this conversation's
 * Agent only, through the Host half's `sessionPlugins` remote namespace.
 */
window.__ModuleLoader__.load({
  id: 'dsh-session-plugin-switch',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState, useSyncExternalStore } = React

    const PACKAGE = 'dsh-session-plugin-switch'
    const NAMESPACE = 'sessionPlugins'
    const LOCALE = 'sessionPlugins'
    const STYLE_ID = 'dsh-session-plugin-switch-style'

    const codec = (type, parse) => ({ mode: 'strict', typeSymbol: `${PACKAGE}#${type}`, create: () => ({ parse }) })
    const jsonResult = codec('SessionPluginsState', value => value)
    const jsonPayload = codec('SessionPluginsPayload', value => value)
    const descriptors = ['snapshot', 'setEnabled', 'setAll'].map(method => ({
      id: `${PACKAGE}#${NAMESPACE}/${method}`,
      service: NAMESPACE,
      namespace: NAMESPACE,
      method,
      invocation: { kind: 'direct' },
      result: jsonResult,
      parameters: [{ name: 'payload', wire: 'payload', source: 'json', codec: jsonPayload }],
    }))

    const EN = {
      meta: {
        title: 'Conversation plugins',
        description: 'Turn plugins on or off for one conversation without changing the others.',
      },
      'action.open': 'Conversation plugins',
      'panel.title': 'Conversation plugins',
      'panel.subtitle': 'Every plugin starts enabled in every conversation. A switch only affects this conversation.',
      'panel.close': 'Close',
      'panel.loading': 'Loading plugins…',
      'panel.empty': 'No tool provider is registered right now.',
      'panel.error': 'Could not load the plugin list.',
      'row.tools': 'tools',
      'row.off': 'off in this conversation',
      'row.noAgent': 'This conversation has no live agent yet; the setting applies from its next turn.',
      'footer.note': 'Turning a plugin off hides its tools from this conversation only. Plugins without model tools cannot be switched off here.',
      'footer.enableAll': 'Enable all',
      'footer.busy': 'Applying…',
    }

    const ZH = {
      meta: {
        title: '会话插件开关',
        description: '按对话开关插件，其它对话不受影响。',
      },
      'action.open': '会话插件开关',
      'panel.title': '本对话插件',
      'panel.subtitle': '所有对话默认全部开启。这里的开关只影响当前这个对话。',
      'panel.close': '关闭',
      'panel.loading': '正在读取插件…',
      'panel.empty': '当前没有可开关的工具来源。',
      'panel.error': '读取插件列表失败。',
      'row.tools': '个工具',
      'row.off': '本对话已关闭',
      'row.noAgent': '本对话还没有活动中的代理，设置将在下一轮生效。',
      'footer.note': '关闭插件只会让本对话看不到它的工具；不提供模型工具的插件在这里无法关闭。',
      'footer.enableAll': '全部开启',
      'footer.busy': '正在应用…',
    }

    const CSS = `
.dsh-sp-trigger{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;height:26px;width:26px;padding:0;border:0.5px solid transparent;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;}
.dsh-sp-trigger:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}
.dsh-sp-trigger[data-active='true']{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-border-l2);}
.dsh-sp-trigger:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#247bbf));outline-offset:1px;}
.dsh-sp-backdrop{position:fixed;inset:0;z-index:70;display:grid;place-items:center;padding:16px;background:var(--dsw-alias-bg-mask-1,#0000003d);pointer-events:auto;}
.dsh-sp-panel{box-sizing:border-box;width:min(620px,100%);max-height:min(72vh,660px);display:flex;flex-direction:column;overflow:hidden;border:0.5px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-1,#fff);box-shadow:var(--dsw-elevation-prominent,0 16px 48px #0003);color:var(--dsw-alias-label-primary);font:var(--dsw-font-xs-13,13px/1.5 system-ui);}
.dsh-sp-head{display:flex;align-items:flex-start;gap:12px;padding:16px 16px 12px;border-bottom:0.5px solid var(--dsw-alias-border-l3);}
.dsh-sp-titles{flex:1;min-width:0;}
.dsh-sp-title{margin:0;font-size:15px;font-weight:600;line-height:1.4;}
.dsh-sp-subtitle{margin:4px 0 0;color:var(--dsw-alias-label-tertiary);}
.dsh-sp-close{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font:inherit;}
.dsh-sp-close:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}
.dsh-sp-body{flex:1;min-height:0;overflow-y:auto;padding:6px 8px;}
.dsh-sp-row{display:flex;align-items:center;gap:12px;padding:8px;border-radius:var(--dsw-radius-md,8px);}
.dsh-sp-row:hover{background:var(--dsw-alias-interactive-bg-hover);}
.dsh-sp-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}
.dsh-sp-label{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.dsh-sp-row[data-off='true'] .dsh-sp-label{color:var(--dsw-alias-label-tertiary);}
.dsh-sp-hint{color:var(--dsw-alias-label-tertiary);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.dsh-sp-switch{position:relative;flex:none;width:36px;height:20px;padding:0;border-radius:999px;border:0.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);cursor:pointer;transition:background .15s ease,border-color .15s ease;}
.dsh-sp-switch[data-on='true']{background:var(--dsw-alias-state-business-primary,#247bbf);border-color:var(--dsw-alias-state-business-primary,#247bbf);}
.dsh-sp-switch:disabled{opacity:.5;cursor:default;}
.dsh-sp-knob{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#fff;box-shadow:0 1px 2px #0003;transition:transform .15s ease;}
.dsh-sp-switch[data-on='true'] .dsh-sp-knob{transform:translateX(16px);}
.dsh-sp-foot{display:flex;align-items:center;gap:10px;padding:10px 16px;border-top:0.5px solid var(--dsw-alias-border-l3);}
.dsh-sp-note{flex:1;min-width:0;color:var(--dsw-alias-label-tertiary);font-size:12px;}
.dsh-sp-button{height:26px;padding:0 10px;border-radius:var(--dsw-radius-sm,6px);border:0.5px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;font:inherit;}
.dsh-sp-button:hover{background:var(--dsw-alias-interactive-bg-hover);}
.dsh-sp-button:disabled{opacity:.5;cursor:default;}
.dsh-sp-message{padding:16px;color:var(--dsw-alias-label-tertiary);}
.dsh-sp-error{padding:0 16px 12px;color:var(--dsw-alias-state-error-primary,#d33);font-size:12px;}
`

    // ---------------------------------------------------------------- ui store

    let ui = { open: false, sessionId: null }
    const listeners = new Set()
    const cache = new Map()

    function subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }

    function getUi() {
      return ui
    }

    function update(patch) {
      ui = { ...ui, ...patch }
      for (const listener of [...listeners]) listener()
    }

    function useUi() {
      return useSyncExternalStore(subscribe, getUi, getUi)
    }

    // ------------------------------------------------------------ remote bridge

    let mounted = null
    let mountError = null

    function api() {
      if (mounted !== null) return mounted
      throw new Error(mountError ?? 'remote namespace is not mounted')
    }

    function messageOf(error) {
      return error instanceof Error ? error.message : String(error)
    }

    /**
     * Call one Host method. The Gateway answers `{ ok: true, value }` on success
     * and `{ ok: false, error }` on failure instead of rejecting, so a failure
     * has to be turned back into a thrown error or it would render as "empty".
     */
    async function invoke(method, payload) {
      const answer = await api()[method](payload)
      if (answer !== null && typeof answer === 'object' && !Array.isArray(answer)) {
        if (answer.ok === false) {
          const failure = answer.error ?? {}
          const code = typeof failure.code === 'string' ? failure.code : 'remote-error'
          const detail = typeof failure.message === 'string' && failure.message.length > 0 ? `: ${failure.message}` : ''
          throw new Error(`${code}${detail}`)
        }
        if ('value' in answer) return answer.value
      }
      return answer
    }

    // ------------------------------------------------------------------- styles

    function ensureStyles() {
      if (document.getElementById(STYLE_ID) !== null) return
      const element = document.createElement('style')
      element.id = STYLE_ID
      element.textContent = CSS
      document.head.appendChild(element)
    }

    function releaseStyles() {
      document.getElementById(STYLE_ID)?.remove()
    }

    // --------------------------------------------------------------- components

    function SlidersIcon() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', 'aria-hidden': true,
      },
        h('line', { x1: 2.5, y1: 5, x2: 13.5, y2: 5 }),
        h('circle', { cx: 6, cy: 5, r: 1.9, fill: 'var(--dsw-alias-bg-layer-1,#fff)' }),
        h('line', { x1: 2.5, y1: 11, x2: 13.5, y2: 11 }),
        h('circle', { cx: 10.5, cy: 11, r: 1.9, fill: 'var(--dsw-alias-bg-layer-1,#fff)' }),
      )
    }

    let translateFn = null

    function translate(props) {
      if (translateFn !== null) return translateFn
      if (typeof props?.t === 'function') return key => props.t(key)
      const chinese = typeof navigator === 'object' && /^zh/i.test(navigator.language ?? '')
      const dictionary = chinese ? ZH : EN
      return key => dictionary[key] ?? key
    }

    function HeaderAction(props) {
      const state = useUi()
      const openState = typeof props?.useSession === 'function'
        ? props.useSession(snapshot => snapshot.openState)
        : 'open'
      const sessionId = typeof props?.sessionId === 'string' ? props.sessionId : null

      // Switching conversations closes the panel instead of editing the old one.
      useEffect(() => {
        if (ui.open && sessionId !== null && ui.sessionId !== sessionId) update({ open: false, sessionId: null })
      }, [sessionId])

      // Leaving the conversation page (the button unmounts) closes the panel too.
      useEffect(() => () => {
        if (ui.open) update({ open: false, sessionId: null })
      }, [])

      if (openState !== 'open' || sessionId === null) return null
      const active = state.open && state.sessionId === sessionId
      const t = translate(props)
      return h('button', {
        type: 'button',
        className: 'dsh-sp-trigger',
        'data-active': active ? 'true' : 'false',
        'aria-haspopup': 'dialog',
        'aria-expanded': active ? 'true' : 'false',
        'aria-label': t('action.open'),
        title: t('action.open'),
        onClick: () => update({ open: !active, sessionId }),
      }, h(SlidersIcon))
    }

    function Switch(props) {
      return h('button', {
        type: 'button',
        role: 'switch',
        className: 'dsh-sp-switch',
        'data-on': props.checked ? 'true' : 'false',
        'aria-checked': props.checked ? 'true' : 'false',
        'aria-label': props.label,
        disabled: props.disabled === true,
        onClick: () => props.onChange(!props.checked),
      }, h('span', { className: 'dsh-sp-knob' }))
    }

    function Panel(props) {
      const t = translate(props)
      const sessionId = props.sessionId
      const cached = cache.get(sessionId) ?? null
      const [data, setData] = useState(cached)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(cached === null ? null : null)
      const [loading, setLoading] = useState(cached === null)
      const alive = useRef(true)

      useEffect(() => {
        alive.current = true
        let active = true
        ;(async () => {
          try {
            const next = await invoke('snapshot', { sessionId })
            if (!active) return
            cache.set(sessionId, next)
            setData(next)
            setError(null)
          } catch (failure) {
            if (active) setError(messageOf(failure))
          } finally {
            if (active) setLoading(false)
          }
        })()
        return () => {
          active = false
          alive.current = false
        }
      }, [sessionId])

      useEffect(() => {
        const onKeyDown = event => {
          if (event.key === 'Escape') update({ open: false })
        }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
      }, [])

      const providers = Array.isArray(data?.providers) ? data.providers : []
      const disabled = new Set(Array.isArray(data?.disabled) ? data.disabled : [])
      const restrictions = Array.isArray(data?.restrictionErrors) ? data.restrictionErrors : []
      const diagnostics = Array.isArray(data?.diagnostics) ? data.diagnostics : []

      const toggle = async (provider, enabled) => {
        setBusy(true)
        try {
          const next = await invoke('setEnabled', { sessionId, providerId: provider.id, enabled })
          cache.set(sessionId, next)
          setData(next)
          setError(null)
        } catch (failure) {
          setError(messageOf(failure))
        } finally {
          setBusy(false)
        }
      }

      const enableAll = async () => {
        setBusy(true)
        try {
          const next = await invoke('setAll', { sessionId, enabled: true })
          cache.set(sessionId, next)
          setData(next)
          setError(null)
        } catch (failure) {
          setError(messageOf(failure))
        } finally {
          setBusy(false)
        }
      }

      const close = () => update({ open: false })

      return h('div', {
        className: 'dsh-sp-backdrop',
        onMouseDown: event => {
          if (event.target === event.currentTarget) close()
        },
      }, h('div', { className: 'dsh-sp-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('panel.title') },
        h('div', { className: 'dsh-sp-head' },
          h('div', { className: 'dsh-sp-titles' },
            h('h2', { className: 'dsh-sp-title' }, t('panel.title')),
            h('p', { className: 'dsh-sp-subtitle' }, t('panel.subtitle')),
          ),
          h('button', {
            type: 'button', className: 'dsh-sp-close', 'aria-label': t('panel.close'), title: t('panel.close'), onClick: close,
          }, '✕'),
        ),
        h('div', { className: 'dsh-sp-body' },
          error === null ? null : h('div', { className: 'dsh-sp-error' }, `${t('panel.error')} ${error}`),
          loading && data === null
            ? h('div', { className: 'dsh-sp-message' }, t('panel.loading'))
            : providers.length === 0
              ? (error === null ? h('div', { className: 'dsh-sp-message' }, t('panel.empty')) : null)
              : providers.map(provider => {
                const on = !disabled.has(provider.id)
                const tools = Array.isArray(provider.tools) ? provider.tools : []
                return h('div', { className: 'dsh-sp-row', key: provider.id, 'data-off': on ? 'false' : 'true' },
                  h('div', { className: 'dsh-sp-main' },
                    h('span', { className: 'dsh-sp-label' }, provider.label ?? provider.id),
                    h('span', { className: 'dsh-sp-hint', title: tools.slice(0, 40).join('\n') },
                      `${provider.hint ?? ''}${provider.hint ? ' · ' : ''}${tools.length} ${t('row.tools')}${on ? '' : ` · ${t('row.off')}`}`,
                    ),
                  ),
                  h(Switch, {
                    checked: on,
                    disabled: busy,
                    label: provider.label ?? provider.id,
                    onChange: next => void toggle(provider, next),
                  }),
                )
              }),
        ),
        restrictions.length === 0 ? null : h('div', { className: 'dsh-sp-error' }, restrictions.join(' · ')),
        diagnostics.length === 0 ? null : h('div', { className: 'dsh-sp-error' }, diagnostics.join(' · ')),
        data !== null && data.liveAgents === 0 ? h('div', { className: 'dsh-sp-message', style: { paddingTop: 0 } }, t('row.noAgent')) : null,
        h('div', { className: 'dsh-sp-foot' },
          h('span', { className: 'dsh-sp-note' }, busy ? t('footer.busy') : t('footer.note')),
          h('button', {
            type: 'button', className: 'dsh-sp-button', disabled: busy || disabled.size === 0, onClick: () => void enableAll(),
          }, t('footer.enableAll')),
        ),
      ))
    }

    function OverlayPanel(props) {
      const state = useUi()
      if (!state.open || typeof state.sessionId !== 'string') return null
      return h(Panel, { key: state.sessionId, sessionId: state.sessionId, t: props?.t })
    }

    // -------------------------------------------------------------------- apply

    return {
      name: 'dsh-session-plugin-switch',
      inject: ['slots', 'locale', 'remote'],

      async apply(ctx) {
        ctx.effect(() => {
          ensureStyles()
          return releaseStyles
        }, 'session-plugin-switch: styles')

        ctx.effect(() => {
          const disposers = []
          try {
            disposers.push(ctx.locale.register(LOCALE, 'en', EN))
            disposers.push(ctx.locale.register(LOCALE, 'zh', ZH))
            translateFn = ctx.locale.bind(LOCALE)
          } catch {
            translateFn = null
          }
          return () => {
            translateFn = null
            for (const dispose of disposers) {
              try {
                dispose()
              } catch {}
            }
          }
        }, 'session-plugin-switch: locale')

        try {
          await ctx.get('remote').$mount({ package: PACKAGE, descriptors })
        } catch (failure) {
          mountError = messageOf(failure)
        }
        // A namespace read is a traced lookup: isolate it so a lookup quirk is
        // reported as "not mounted" instead of a failed mount.
        for (const key of ['remote.sessionPlugins']) {
          if (mounted !== null) break
          try {
            mounted = ctx.get(key) ?? null
          } catch {}
        }
        if (mounted === null) mountError = mountError ?? 'remote namespace is not mounted'

        ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
          name: 'conversation.session.header.utilities',
          id: 'plugin-switch',
          order: -3,
          locale: LOCALE,
        }, HeaderAction))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'plugin-switch-panel',
          order: 40,
          locale: LOCALE,
        }, OverlayPanel))
      },
    }
  },
})
