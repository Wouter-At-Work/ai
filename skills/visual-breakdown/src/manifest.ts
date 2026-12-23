/** What the server and the canvas tell each other about a component. All of it is worked out from the code and the page. */

export type Kind =
  | 'corners' | 'space' | 'space-x' | 'space-y' | 'space-left' | 'space-right' | 'space-top' | 'space-bottom' | 'gap' | 'height' | 'width'
  | 'text' | 'fill' | 'ink' | 'line' | 'shadow' | 'stiffness' | 'damping' | 'time' | 'dot' | 'pitch' | 'number'
/** These are never tokens, only numbers in the code. */
const NUMBERS: Kind[] = ['stiffness', 'damping', 'time', 'dot', 'pitch', 'number']

/** Where a value is in the bar, when a part has too many to show at once. */
export const TABS = ['Layout', 'Look', 'Text', 'Motion', 'Numbers'] as const
export type Tab = (typeof TABS)[number]
export const tabOf = (kind: Kind): Tab =>
  /^(space|gap|height|width)/.test(kind) ? 'Layout' : /^(corners|fill|line|shadow)$/.test(kind) ? 'Look' : /^(text|ink)$/.test(kind) ? 'Text' : /^(stiffness|damping|time)$/.test(kind) ? 'Motion' : 'Numbers'

/** The kinds of design tokens. */
export type Group = 'space' | 'radius' | 'text' | 'color' | 'shadow'
export type Token = {
  name: string
  /** What it stands for, ready to use in a style. */
  value: string
  /** Only for sizes. */
  px?: number
  /** The line height that comes with a text size. */
  leading?: string
  /** Set by the project itself, not one of Tailwind's. */
  own: boolean
}
export type Tokens = Record<Group, Token[]>

/** What a value is set to: a plain number, or a text: the name of a token, a colour such as `#ff0000`, or nothing for none. */
export type Setting = number | string
export type Values = Record<string, Setting>

/** Something in the code that can be changed: one Tailwind class, or one number. */
export type Value = {
  id: string; kind: Kind; label: string; min: number; max: number; step: number
  file: string; line: number
  /** The elements in the code that have it. */
  on: string[]
  /** A class without its value, such as `rounded` or `pl`. Left out for a number. */
  utility?: string
  /** `lg:` for a class that only counts on a large screen. */
  variant?: string
  /** The class isn't there yet and can be added. */
  optional?: true
}

/** One element in the code. However often it is on the page, it is one part. */
export type Element = {
  id: string; file: string; line: number
  /** The component it is written in. */
  component: string
  /** Nothing is around it in that component. */
  top: boolean
  tag: string
  /** What the code calls it, when it calls it something. */
  name?: string
  values: string[]
}

export type Part = {
  /** The element it is, by its `data-bd`. */
  id: string
  name: string
  file: string
  /** Shown above the card. */
  tag: { text: string; tone?: 'plain' | 'blue' | 'orange' }
  values: string[]
  /** Draw the parts below it as dashed outlines in this card, so only this part itself shows. */
  outlines?: boolean
  /** Leave this part out of such a card, because it takes no room there. */
  hideAbove?: boolean
  /** A dashed line around the part itself, for one without a look of its own. */
  edge?: boolean
  /** Show a tiny part larger, or a huge one smaller. */
  zoom?: number
  /** Show only the middle of it, this large. */
  crop?: { w: number; h: number }
  /** Closed in the page, such as a list. The card shows it open. */
  open?: boolean
  /** So many parts below it aren't shown yet. */
  more?: number
  parts?: Part[]
}

export type Manifest = { values: Record<string, Value>; root: Part }

/** What the server knows about the component that is open. */
export type Disk = {
  elements: Record<string, Element>
  defs: Record<string, Value>
  values: Values
  tokens: Tokens
  /** The text of every file, in short. Saving is refused when it became another. */
  stamps: Record<string, string>
  /** After saving: what was written. */
  files?: string[]
  work: Work
}
export type Listed = { slug: string; name: string; file: string }

export const flat = (part: Part): Part[] => [part, ...(part.parts ?? []).flatMap(flat)]
export const round = (n: number) => Math.round(n * 100) / 100
export const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

export const groupOf = (kind: Kind): Group | null =>
  kind === 'corners' ? 'radius' : kind === 'text' ? 'text' : kind === 'fill' || kind === 'ink' || kind === 'line' ? 'color' : kind === 'shadow' ? 'shadow' : NUMBERS.includes(kind) ? null : 'space'

/** The size of a setting in pixels. `h-13` works in Tailwind without being on any list. */
export function pixels(setting: Setting | undefined, group: Group | null, tokens: Tokens): number {
  if (typeof setting === 'number') return setting
  if (!setting || !group) return 0
  const token = tokens[group].find((t) => t.name === setting)
  return token?.px ?? (group === 'space' ? Number(setting) * unit(tokens) : 0)
}
/** Tailwind's step: `gap-1` is this many pixels. */
export const unit = (tokens: Tokens) => tokens.space.find((t) => t.name === '1')?.px ?? 4

/** The class for a setting: `lg:h-[400px]`, `rounded-md`, `bg-[#ff0000]`. */
export const classOf = ({ utility, variant = '' }: Value, to: Setting) => `${variant}${utility}-${typeof to === 'number' ? `[${round(to)}px]` : HEX.test(to) ? `[${to}]` : to}`

/** Where a comment is: on which element, and where on that. The element is described, because its id changes with the code. */
export type Spot = { file: string; line: number; component: string; tag: string; name: string; nth: number; x: number; y: number }
export type Note = {
  id: string; at: number; spot: Spot | null
  /** First the comment, then what was said about it. */
  said: { by: 'you' | 'agent'; text: string; /** What came with this answer. */ version?: number }[]
  state: 'waiting' | 'working' | 'asks' | 'done' | 'stuck'
  /** What the agent is busy with right now. */
  doing?: string
  /** The versions it led to. */
  versions: number[]
}
export type Version = { n: number; title: string; by: 'you' | 'agent' | 'code'; at: number; note?: string }
/** Comments and versions of one component. */
export type Work = { notes: Note[]; versions: Version[]; /** The one on the canvas. */ shown: number; /** The one that is in the code. */ kept: number; agent: boolean }
