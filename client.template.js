window.__ModuleLoader__.load({
  id: 'dsh-composer-snow',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement

    /*__SNOW_ENGINE__*/

    function inSeason(date = new Date()) {
      const year = date.getFullYear()
      const month = date.getMonth()
      const day = date.getDate()
      return (year === 2026 && month === 11) || (year === 2027 && month === 0 && day === 1)
    }

    function SeasonalComposer({ children }) {
      const frameRef = React.useRef(null)
      const snowOverlayRef = React.useRef(null)
      const frostCanvasRef = React.useRef(null)
      const snowCanvasRef = React.useRef(null)
      const [card, setCard] = React.useState(null)
      const [active, setActive] = React.useState(inSeason)

      React.useEffect(() => {
        const updateSeason = () => setActive(inSeason())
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
            body[data-ds-dark-theme] { --dsw-specific-sidebar-fill: #111114 !important; }
            body[data-ds-dark-theme] header[data-window-drag]:has([data-conversation-header-leading]) { background: #111114 !important; }
            body[data-ds-dark-theme] [data-conversation-content], body[data-ds-dark-theme] [data-composer-seat] { background: #070708 !important; }
            body[data-ds-dark-theme] [data-composer-card] { background: #0b0b0e !important; outline: 1px solid rgba(245,250,255,0.55); outline-offset: -1px; }
          `),
        ), card),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.hero.frame', () => ctx.slots.register({
          name: 'conversation.hero.frame',
          id: 'composer-snow',
          order: 50,
        }, SeasonalComposer))
      },
    }
  },
})
