import z from '@deepseek-ai/schemastery'

export const Config = z.object({
  seasonalOnly: z.boolean().loose().extra('default', true),
  conversationBackground: z.string().loose().extra('default', '#070708'),
  navigationBackground: z.string().loose().extra('default', '#111114'),
}).loose()

/** Host half of the composer snow bundle; the Client module owns the rendering and settings UI. */
export function apply() {}
