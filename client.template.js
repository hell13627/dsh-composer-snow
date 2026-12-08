window.__ModuleLoader__.load({
  id: 'dsh-composer-snow',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement

    /*__SNOW_ENGINE__*/

    const NS = 'composer-snow'
    const PACKAGE_NAME = 'dsh-composer-snow'
    const DEFAULTS = Object.freeze({
      seasonalOnly: true,
      conversationBackground: '#070708',
      navigationBackground: '#111114',
    })
    const EMPTY_SNAPSHOT = Object.freeze({ status: 'loading', value: undefined })
    const EMPTY_FORM = Object.freeze({
      subscribe: () => () => {},
      getSnapshot: () => EMPTY_SNAPSHOT,
    })

    function inSeason(date = new Date()) {
      const year = date.getFullYear()
      const month = date.getMonth()
      const day = date.getDate()
      return (year === 2026 && month === 11) || (year === 2027 && month === 0 && day === 1)
    }

    function safeColor(value, fallback) {
      return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback
    }

    function useConfigSnapshot(configForm) {
      const subscribe = React.useCallback(
        listener => configForm ? configForm.subscribe(listener) : () => {},
        [configForm],
      )
      const getSnapshot = React.useCallback(
        () => configForm ? configForm.getSnapshot() : EMPTY_SNAPSHOT,
        [configForm],
      )
      return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
    }

    function SeasonalComposer({ children, configForm }) {
      const frameRef = React.useRef(null)
      const snowOverlayRef = React.useRef(null)
      const frostCanvasRef = React.useRef(null)
      const snowCanvasRef = React.useRef(null)
      const [card, setCard] = React.useState(null)
      const [seasonActive, setSeasonActive] = React.useState(inSeason)
      const configState = useConfigSnapshot(configForm)
      const config = configState.value && typeof configState.value === 'object' ? configState.value : {}
      const seasonalOnly = config.seasonalOnly !== false
      const active = !seasonalOnly || seasonActive
      const conversationBackground = safeColor(config.conversationBackground, DEFAULTS.conversationBackground)
      const navigationBackground = safeColor(config.navigationBackground, DEFAULTS.navigationBackground)

      React.useEffect(() => {
        const updateSeason = () => setSeasonActive(inSeason())
        updateSeason()
        const timer = window.setInterval(updateSeason, 60 * 60 * 1000)
        return () => window.clearInterval(timer)
      }, [])

      React.useLayoutEffect(() => {
        const frame = frameRef.current
        if (frame === null) return
        let disposed = false
        let activeCard = null
        const updateCard = () => {
          if (disposed || (activeCard !== null && frame.contains(activeCard))) return
          const next = frame.querySelector('[data-composer-card]')
          if (next === activeCard) return
          activeCard = next
          setCard(next)
        }
        updateCard()
        if (typeof MutationObserver === 'undefined') return
        const observer = new MutationObserver(updateCard)
        observer.observe(frame, { childList: true, subtree: true })
        return () => {
          disposed = true
          observer.disconnect()
        }
      }, [])

      React.useEffect(() => {
        if (card === null || !active) return
        const frostCanvas = frostCanvasRef.current
        const snowCanvas = snowCanvasRef.current
        const snowOverlay = snowOverlayRef.current
        if (frostCanvas === null || snowCanvas === null || snowOverlay === null) return

        const previousIsolation = card.style.isolation
        card.style.isolation = 'isolate'

        const getTextLength = () => {
          const editable = card.querySelector('[data-composer-input], [contenteditable="true"]')
          return editable === null ? 0 : (editable.textContent ?? '').length
        }
        const isDark = () => document.body.hasAttribute('data-ds-dark-theme')
        const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')

        const frost = createFrostRenderer({
          canvas: frostCanvas,
          card,
          getTextLength,
          isDark: isDark(),
          reducedMotion: motionQuery.matches,
        })
        const snow = createSnowRenderer({
          canvas: snowCanvas,
          overlay: snowOverlay,
          getTextLength,
          isDark: isDark(),
          reducedMotion: motionQuery.matches,
        })

        let lastLength = getTextLength()
        const onTextChange = () => {
          const nextLength = getTextLength()
          if (nextLength === lastLength) return
          lastLength = nextLength
          frost.refresh()
          snow.refresh()
        }
        const textObserver = new MutationObserver(onTextChange)
        textObserver.observe(card, { childList: true, characterData: true, subtree: true })

        const themeObserver = new MutationObserver(() => {
          frost.setTheme(isDark())
          snow.setTheme(isDark())
        })
        themeObserver.observe(document.body, {
          attributes: true,
          attributeFilter: ['style', 'class', 'data-ds-dark-theme'],
        })
        themeObserver.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ['style', 'class', 'data-ds-theme-source'],
        })

        const onMotionChange = () => {
          frost.setReducedMotion(motionQuery.matches)
          snow.setReducedMotion(motionQuery.matches)
        }
        if (typeof motionQuery.addEventListener === 'function') {
          motionQuery.addEventListener('change', onMotionChange)
        } else {
          motionQuery.addListener(onMotionChange)
        }

        return () => {
          textObserver.disconnect()
          themeObserver.disconnect()
          if (typeof motionQuery.removeEventListener === 'function') {
            motionQuery.removeEventListener('change', onMotionChange)
          } else {
            motionQuery.removeListener(onMotionChange)
          }
          snow.destroy()
          frost.destroy()
          card.style.isolation = previousIsolation
        }
      }, [card, active])

      return h('div', { ref: frameRef, style: { display: 'contents' } }, children,
        card === null || !active ? null : ReactDOM.createPortal(h(React.Fragment, null,
          h('div', {
            'data-composer-frost-overlay': '',
            'aria-hidden': 'true',
            style: {
              position: 'absolute',
              inset: 0,
              zIndex: -1,
              overflow: 'hidden',
              borderRadius: 'inherit',
              pointerEvents: 'none',
            },
          }, h('canvas', {
            ref: frostCanvasRef,
            'aria-hidden': 'true',
            style: { position: 'absolute', left: 0, top: 0, display: 'block', pointerEvents: 'none' },
          })),
          h('div', {
            ref: snowOverlayRef,
            'data-composer-snow-overlay': '',
            style: { position: 'absolute', inset: 0, zIndex: 2, pointerEvents: 'none', contain: 'layout' },
          }, h('canvas', {
            ref: snowCanvasRef,
            'aria-hidden': 'true',
            style: { position: 'absolute', display: 'block', pointerEvents: 'none' },
          })),
          h('style', null, `
            body[data-ds-dark-theme] { --dsw-specific-sidebar-fill: ${navigationBackground} !important; }
            body[data-ds-dark-theme] header[data-window-drag]:has([data-conversation-header-leading]) { background: ${navigationBackground} !important; }
            body[data-ds-dark-theme] [data-conversation-content], body[data-ds-dark-theme] [data-composer-seat] { background: ${conversationBackground} !important; }
            body[data-ds-dark-theme] [data-composer-card] { background: #0b0b0e !important; outline: 1px solid rgba(245,250,255,0.55); outline-offset: -1px; }
          `),
        ), card),
      )
    }

    function ComposerSnowConfig({ view, form, configForm, t }) {
      const activeForm = configForm ?? form
      const injectedState = useConfigSnapshot(configForm)
      const state = configForm ? injectedState : form?.state
      const value = state?.value && typeof state.value === 'object' ? state.value : {}
      const [draft, setDraft] = React.useState(() => ({ ...DEFAULTS, ...value }))
      const [saveFailed, setSaveFailed] = React.useState(false)
      const timers = React.useRef(new Map())
      const mounted = React.useRef(true)

      React.useEffect(() => {
        mounted.current = true
        const pending = timers.current
        return () => {
          mounted.current = false
          for (const timer of pending.values()) window.clearTimeout(timer)
          pending.clear()
        }
      }, [activeForm])

      React.useEffect(() => {
        if (state?.status === 'ready') {
          setDraft({ ...DEFAULTS, ...value })
          setSaveFailed(false)
        }
      }, [state?.status])

      React.useEffect(() => {
        const refreshFromHost = () => {
          if (state?.status === 'ready') setDraft({ ...DEFAULTS, ...value })
        }
        window.addEventListener('focus', refreshFromHost)
        return () => window.removeEventListener('focus', refreshFromHost)
      }, [state?.status, state?.revision])

      if (view !== 'page' || activeForm === undefined || state?.status !== 'ready') return null

      const disabled = !state.writable
      const persist = (field, nextValue) => {
        setSaveFailed(false)
        void activeForm.mutate([{ op: 'set', path: [field], value: nextValue }])
          .then(ok => { if (mounted.current) setSaveFailed(!ok) })
          .catch(() => { if (mounted.current) setSaveFailed(true) })
      }
      const update = (field, nextValue, debounce = false) => {
        setDraft(current => ({ ...current, [field]: nextValue }))
        const pending = timers.current.get(field)
        if (pending !== undefined) window.clearTimeout(pending)
        if (debounce) {
          const timer = window.setTimeout(() => {
            timers.current.delete(field)
            persist(field, nextValue)
          }, 250)
          timers.current.set(field, timer)
        } else {
          timers.current.delete(field)
          persist(field, nextValue)
        }
      }
      const rowStyle = {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 16,
        minHeight: 34,
      }
      const labelStyle = {
        color: 'var(--dsw-alias-label-secondary)',
        fontSize: 13,
        lineHeight: '20px',
      }
      const colorControlStyle = {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
      }
      const colorInputStyle = {
        width: 34,
        height: 26,
        padding: 2,
        border: '1px solid var(--dsw-alias-border-l2)',
        borderRadius: 'var(--dsw-radius-sm)',
        background: 'transparent',
        cursor: disabled ? 'default' : 'pointer',
      }
      const hexStyle = {
        minWidth: 66,
        color: 'var(--dsw-alias-label-tertiary)',
        font: '12px/20px var(--dsw-font-family-mono, monospace)',
        textAlign: 'right',
      }

      return h('div', {
        style: {
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          padding: '8px 0 12px',
        },
      },
        h('label', { style: rowStyle },
          h('span', { style: labelStyle }, t('seasonalOnly')),
          h('input', {
            type: 'checkbox',
            checked: draft.seasonalOnly !== false,
            disabled,
            onChange: event => update('seasonalOnly', event.target.checked),
            style: {
              width: 16,
              height: 16,
              margin: 0,
              accentColor: 'var(--dsw-alias-state-business-primary)',
              cursor: disabled ? 'default' : 'pointer',
            },
          }),
        ),
        h('label', { style: rowStyle },
          h('span', { style: labelStyle }, t('conversationBackground')),
          h('span', { style: colorControlStyle },
            h('input', {
              type: 'color',
              value: safeColor(draft.conversationBackground, DEFAULTS.conversationBackground),
              disabled,
              onChange: event => update('conversationBackground', event.target.value, true),
              style: colorInputStyle,
              'aria-label': t('conversationBackground'),
            }),
            h('span', { style: hexStyle }, safeColor(draft.conversationBackground, DEFAULTS.conversationBackground)),
          ),
        ),
        h('label', { style: rowStyle },
          h('span', { style: labelStyle }, t('navigationBackground')),
          h('span', { style: colorControlStyle },
            h('input', {
              type: 'color',
              value: safeColor(draft.navigationBackground, DEFAULTS.navigationBackground),
              disabled,
              onChange: event => update('navigationBackground', event.target.value, true),
              style: colorInputStyle,
              'aria-label': t('navigationBackground'),
            }),
            h('span', { style: hexStyle }, safeColor(draft.navigationBackground, DEFAULTS.navigationBackground)),
          ),
        ),
        h('div', {
          role: 'status',
          'aria-live': 'polite',
          style: {
            color: saveFailed ? 'var(--dsw-alias-state-error, #de5555)' : 'var(--dsw-alias-label-tertiary)',
            fontSize: 11,
            lineHeight: '16px',
          },
        }, t(saveFailed ? 'saveFailed' : 'autoSave')),
      )
    }

    function ComposerSnowDetailStyle({ subject }) {
      if (subject?.kind !== 'bundle' || subject.pkg.name !== PACKAGE_NAME) return null
      return h('style', null, `[data-plugin-detail=${JSON.stringify(PACKAGE_NAME)}] [data-plugin-rows] { display: none !important; }`)
    }

    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, {
          en: {
            seasonalOnly: 'Seasonal window only',
            settings: 'Settings',
            conversationBackground: 'Conversation background',
            navigationBackground: 'Sidebar and top bar',
            autoSave: 'Changes save automatically',
            saveFailed: 'Could not save. Please try again.',
          },
          zh: {
            seasonalOnly: '仅在季节窗口启用',
            settings: '设置',
            conversationBackground: '对话区域背景',
            navigationBackground: '侧栏与顶栏',
            autoSave: '修改后自动保存',
            saveFailed: '保存失败，请重试。',
          },
        }), 'composer-snow: locale')
        ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
          name: 'plugins.detail.section',
          id: 'composer-snow-detail-style',
          order: 100,
        }, ComposerSnowDetailStyle))
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config',
          key: PACKAGE_NAME,
          locale: NS,
          inject: () => ({ configForm: ctx.configForms.get('composer-snow') }),
        }, ComposerSnowConfig))
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          key: `${PACKAGE_NAME}#composer-snow`,
          locale: NS,
        }, ComposerSnowConfig))
        ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register({
          name: 'conversation.hero.frame',
          id: 'composer-snow',
          order: 50,
          inject: () => ({ configForm: ctx.configForms.get('composer-snow') }),
        }, SeasonalComposer))
      },
    }
  },
})
