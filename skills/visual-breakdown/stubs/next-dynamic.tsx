import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'

export default function dynamic<P extends object>(load: () => Promise<ComponentType<P> | { default: ComponentType<P> }>, options?: { loading?: () => ReactNode }) {
  const Later = lazy(async () => { const m = await load(); return 'default' in m ? m : { default: m } })
  return (props: P) => <Suspense fallback={options?.loading?.() ?? null}><Later {...(props as any)} /></Suspense>
}
