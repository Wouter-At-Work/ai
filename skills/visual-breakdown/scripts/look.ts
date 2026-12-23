#!/usr/bin/env bun
/**
 * Takes a picture of the component that BREAKDOWN_PAGE points to, for an agent that wants to see what it made.
 *   look.ts [picture.png] [click:<selector>] [hover:<selector>] [key:<name>] [wait:<ms>] [dark] [wide:<px>] [film]
 * The steps are done in order, before the picture is taken. With film the picture is a strip
 * of what moves in the first second after the last step. Also prints what the page complained about.
 */
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const url = process.env.BREAKDOWN_PAGE
const apps = ['Google Chrome', 'Chromium', 'Brave Browser', 'Microsoft Edge'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`)
const browser = process.env.CHROME_PATH ?? ['chromium', 'chromium-browser', 'google-chrome-stable', 'google-chrome', 'chrome', 'brave', 'brave-browser', 'microsoft-edge'].map((n) => Bun.which(n)).find(Boolean) ?? apps.find((path) => existsSync(path))
if (!url || !browser) { console.error(url ? 'There is no Chrome or Chromium here. Set CHROME_PATH to one' : 'BREAKDOWN_PAGE is not set'); process.exit(1) }
const args = process.argv.slice(2)
const out = resolve(args.find((a) => a.endsWith('.png')) ?? 'look.png')
const wide = Number(args.find((a) => a.startsWith('wide:'))?.slice(5) ?? 1280)

const home = mkdtempSync(join(tmpdir(), 'breakdown-look-'))
const run = Bun.spawn([browser, '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${home}`, '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${wide},800`, 'about:blank'], { stdout: 'ignore', stderr: 'pipe' })
const stop = (code: number): never => { run.kill(); try { rmSync(home, { recursive: true, force: true }) } catch {} process.exit(code) }
setTimeout(() => { console.error('It took too long'); stop(1) }, 30_000)

let said = '', port = ''
for await (const part of run.stderr as unknown as AsyncIterable<Uint8Array>) { said += new TextDecoder().decode(part); port = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(said)?.[1] ?? ''; if (port) break }
const [tab] = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((t: any) => t.type === 'page')
const socket = new WebSocket(tab.webSocketDebuggerUrl)
await new Promise((then) => (socket.onopen = then))
let id = 0
const frames: { at: number; data: string }[] = []
const waiting = new Map<number, (value: any) => void>(), complaints = new Set<string>()
socket.onmessage = ({ data }) => {
  const m = JSON.parse(String(data))
  waiting.get(m.id)?.(m.result ?? m)
  if (m.method === 'Page.screencastFrame') {
    frames.push({ at: m.params.metadata.timestamp * 1000, data: m.params.data })
    void send('Page.screencastFrameAck', { sessionId: m.params.sessionId })
  }
  if (m.method === 'Runtime.exceptionThrown') complaints.add(m.params.exceptionDetails.exception?.description?.split('\n')[0] ?? m.params.exceptionDetails.text)
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
    const said = m.params.args.map((a: any) => String(a.value ?? a.description ?? ''))
    let text = said.shift() ?? ''
    text = text.replace(/%[a-zA-Z]/g, (mark: string) => (said.length ? (mark === '%c' ? (said.shift(), '') : said.shift()) : mark))
    complaints.add([text, ...said].join(' ').replace(/\s+/g, ' ').trim().slice(0, 300))
  }
}
const send = (method: string, params = {}) => new Promise<any>((then) => { waiting.set(++id, then); socket.send(JSON.stringify({ id, method, params })) })
const ask = async (expression: string) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value
const pause = (ms: number) => new Promise((then) => setTimeout(then, ms))

await send('Runtime.enable')
await send('Page.enable')
const complained = () => { if (complaints.size) console.log(`The page complained:\n${[...complaints].slice(0, 5).join('\n')}`) }
for (const last of [false, true]) {
  complaints.clear()
  await send('Page.navigate', { url })
  for (let i = 0; i < 100 && !(await ask(`Boolean(window.broken || [...document.querySelectorAll('#live *')].some((e) => e.getClientRects().length))`)); i++) await pause(100)
  if (!(await ask('window.broken'))) break
  // a package that is used for the first time can break the page once, while it is being prepared
  if (last) { console.error(`The component can't be shown, so there is no picture: ${await ask('window.broken')}`); complained(); stop(1) }
  await pause(700)
}
await ask('document.fonts.ready.then(() => 1)')
await pause(500)
const film = args.includes('film'), steps = args.filter((a) => /^(wait|dark|key|click|hover)\b/.test(a))
if (film && !steps.length) await send('Page.startScreencast', { format: 'png', everyNthFrame: 1 })
for (const [i, step] of steps.entries()) {
  if (film && i === steps.length - 1) { await send('Page.startScreencast', { format: 'png', everyNthFrame: 1 }); await pause(150) }
  const [, what = '', to = ''] = /^(\w+):?(.*)$/.exec(step) ?? []
  if (what === 'wait') await pause(Number(to))
  if (what === 'dark') await ask(`document.documentElement.dataset.theme = 'dark', document.documentElement.classList.add('dark')`)
  if (what === 'key') for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: to, code: to, ...(to.length === 1 && type === 'keyDown' ? { text: to } : {}) })
  if (what === 'click' || what === 'hover') {
    const at = await ask(`(() => { const b = document.querySelector(${JSON.stringify(to)})?.getBoundingClientRect(); return b && { x: b.x + b.width / 2, y: b.y + b.height / 2 } })()`)
    if (!at) { console.error(`Nothing matches ${to}`); continue }
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at })
    if (what === 'click') for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 })
  }
  if (['key', 'click', 'hover', 'dark'].includes(what)) await pause(500)
}
// the component with some room around it, instead of an almost empty page
const box = await ask(`(() => { let l = 1e9, t = 1e9, r = 0, b = 0; for (const e of document.querySelectorAll('[data-bd]')) { const c = e.getBoundingClientRect(); if (!c.width || !c.height) continue; l = Math.min(l, c.left); t = Math.min(t, c.top); r = Math.max(r, c.right); b = Math.max(b, c.bottom) } return { x: Math.max(0, l - 24), y: Math.max(0, t - 24), width: Math.min(innerWidth, r + 24) - Math.max(0, l - 24), height: Math.min(innerHeight, b + 24) - Math.max(0, t - 24), scale: 1 } })()`)
if (film) {
  await pause(700)
  await send('Page.stopScreencast')
  // only what differs from the one before, and the moment it starts from
  const moves = frames.filter((f, i) => !i || f.data !== frames[i - 1]!.data)
  const most = 12, some = moves.length <= most ? moves : Array.from({ length: most }, (_, i) => moves[Math.round((i * (moves.length - 1)) / (most - 1))]!)
  if (some.length < 2) console.log('Nothing moved')
  const wide = await ask('innerWidth'), z = Math.min(2, 620 / box.width)
  await send('Page.navigate', { url: 'about:blank' })
  await pause(100)
  const cells = some.map((f) => `<figure style="margin:0"><div style="position:relative;overflow:hidden;width:${box.width * z}px;height:${box.height * z}px"><img src="data:image/png;base64,${f.data}" style="position:absolute;width:${wide * z}px;left:${-box.x * z}px;top:${-box.y * z}px"></div>${Math.round(f.at - some[Math.min(1, some.length - 1)]!.at)} ms</figure>`)
  await ask(`document.body.innerHTML = ${JSON.stringify(`<div style="display:grid;grid-template-columns:repeat(2,max-content);gap:12px;width:max-content;font:12px sans-serif">${cells.join('')}</div>`)}, Promise.all([...document.images].map((i) => i.decode())).then(() => 1)`)
  const strip = await ask(`(() => { const b = document.body.firstChild.getBoundingClientRect(); return { x: 0, y: 0, width: b.right + 8, height: b.bottom + 8, scale: 0.6 } })()`)
  await Bun.write(out, Buffer.from((await send('Page.captureScreenshot', { format: 'png', clip: strip, captureBeyondViewport: true })).data, 'base64'))
  console.log(`Film strip: ${out}, ${moves.length} different frames, the times count from the first change`)
  complained()
  stop(0)
}
const picture = await send('Page.captureScreenshot', { format: 'png', ...(box?.width > 0 && box.height > 0 && { clip: box }) })
await Bun.write(out, Buffer.from(picture.data, 'base64'))
console.log(`Picture: ${out}`)
complained()
stop(0)
