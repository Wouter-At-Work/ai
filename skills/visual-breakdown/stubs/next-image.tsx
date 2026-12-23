import type { ComponentProps } from 'react'

type Props = Omit<ComponentProps<'img'>, 'src'> & { src: string | { src: string }; fill?: boolean; priority?: boolean; quality?: number; unoptimized?: boolean; placeholder?: string; blurDataURL?: string; loader?: unknown }
/** next/image without Next: an ordinary image. */
export default function Image({ src, fill, priority: _a, quality: _b, unoptimized: _c, placeholder: _d, blurDataURL: _e, loader: _f, style, ...props }: Props) {
  return <img {...props} src={typeof src === 'string' ? src : src?.src} style={fill ? { position: 'absolute', inset: 0, width: '100%', height: '100%', ...style } : style} />
}
