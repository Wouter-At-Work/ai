/**
 * What the canvas needs from the development server: the styles of the repo, and a sign when the code changed. The canvas
 * itself is a finished build (see app.js in plugin.ts), because React's development build is too slow to move everything
 * smoothly.
 */
import 'virtual:fonts.css'
import 'virtual:project.css'

window.breakdown = {
  onUpdate: (then) => {
    import.meta.hot?.on('vite:afterUpdate', then)
    return () => import.meta.hot?.off('vite:afterUpdate', then)
  },
  onWork: (then) => {
    const hear = ((news: Parameters<typeof then>[0]) => then(news)) as () => void
    import.meta.hot?.on('breakdown:work', hear)
    return () => import.meta.hot?.off('breakdown:work', hear)
  },
}
const style = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/__breakdown/app.css' })
style.onload = () => void import(/* @vite-ignore */ `${location.origin}/__breakdown/app.js`)
document.head.append(style)
