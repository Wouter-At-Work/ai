/** The real component, alone in its own page. The canvas scales the frame around it, so it measures itself as usual. */
import 'virtual:fonts.css'
import { Component, useState, type ComponentType, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'

/** Says to the canvas what went wrong, and tries again after every change of the code. */
class Guard extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error, { componentStack }: ErrorInfo) {
    const where = /at ([A-Z]\w*) \(/.exec(componentStack ?? '')?.[1]
    fail(new Error(where ? `${error.message.replace(/\.$/, '')}, in ${where}.` : error.message))
  }
  render() { return this.state.error ? null : this.props.children }
}
const fail = (error: unknown) => { window.broken = (error as Error)?.message ?? String(error); window.onBroken?.() }

// the browser only says that a file didn't load, the server knows why
let why = ''
// (the types of Bun and Vite both describe this, and don't agree)
;(import.meta.hot as any)?.on('vite:error', (news: { err: { message: string } }) => { why = news.err.message.replace(/\x1b\[\d+m/g, '').split('\n').filter((l: string) => l.trim()).slice(0, 3).join(' ') })
const because = (error: unknown) => /dynamically imported/.test(String(error)) && why ? new Error(why) : error

const from = new URLSearchParams(location.search).get('p') ?? ''
// a component without its styles says more than nothing at all
const styled = import('virtual:styles').catch((error) => { console.error(because(error)); window.unstyled = (because(error) as Error).message; window.onUnstyled?.() })
if (/^\/@fs\/.+\/preview\.tsx$/.test(from)) styled.then(() => import(/* @vite-ignore */ from)).then(({ default: Preview }: { default: ComponentType<{ version: number }> }) => {
  function Live() {
    const [version, setVersion] = useState(0)
    if (Preview.length) window.startOver = () => {
      // React's development build keeps a stack trace for every element, which is most of the work here
      const limit = Error.stackTraceLimit
      Error.stackTraceLimit = 0
      flushSync(() => setVersion((v) => v + 1))
      Error.stackTraceLimit = limit
    }
    return <Preview version={version} />
  }
  createRoot(document.getElementById('live')!).render(<Guard><Live /></Guard>)
}, (error) => fail(because(error)))
import.meta.hot?.on('vite:afterUpdate', () => { if (window.broken) location.reload() })
