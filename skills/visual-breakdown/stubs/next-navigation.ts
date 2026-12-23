const none = () => {}
const router = { push: none, replace: none, refresh: none, back: none, forward: none, prefetch: none }
const search = new URLSearchParams()
export const useRouter = () => router
export const usePathname = () => '/'
export const useSearchParams = () => search
export const useParams = () => ({})
export const useSelectedLayoutSegment = () => null
export const useSelectedLayoutSegments = () => []
export const redirect = none
export const notFound = none
