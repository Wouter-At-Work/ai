declare module 'virtual:styles' {}
declare module 'virtual:project.css' {}
declare module 'virtual:fonts.css' {}
interface Window {
  /** Set by bridge.ts. */
  breakdown?: { onUpdate: (then: () => void) => () => void; onWork: (then: (news: { slug: string; work: import('../manifest').Work }) => void) => () => void }
  /** Set by the live page when the component measures itself, called by the canvas around it. */
  startOver?: () => void
  /** Why the component couldn't be shown. */
  broken?: string
  /** Why the styles of the repo aren't there. */
  unstyled?: string
  onBroken?: () => void
  onUnstyled?: () => void
}
