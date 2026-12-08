import z from '@deepseek-ai/schemastery'

const editable = schema => schema.extra('volatile', true)

export const Config = z.object({
  seasonalOnly: editable(z.boolean().loose().extra('default', true)),
  conversationBackground: editable(z.string().loose().extra('default', '#070708')),
  navigationBackground: editable(z.string().loose().extra('default', '#111114')),
}).loose()

/** Host half of the composer snow bundle; the Client module owns the rendering and settings UI. */
export function apply(ctx) {
  ctx.inject(['settings'], scope => {
    scope.effect(() => scope.settings.configure({ auto: false }, ctx.fiber))
  })
}
