import type { ComponentProps } from 'react'

/** next/link without Next: an ordinary link that goes nowhere here. */
export default function Link({ scroll: _scroll, prefetch: _prefetch, replace: _replace, ...props }: ComponentProps<'a'> & { scroll?: boolean; prefetch?: boolean; replace?: boolean }) {
  return <a {...props} onClick={(e) => { props.onClick?.(e); e.preventDefault() }} />
}
