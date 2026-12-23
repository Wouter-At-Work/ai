/** Stands in for what only works on a server: it can be called, asked for anything, and does nothing. */
export const nothing: any = new Proxy(() => nothing, {
  get: (_, key) => (key === Symbol.toPrimitive ? () => '' : key === Symbol.iterator ? () => [][Symbol.iterator]() : key === 'then' || key === '$$typeof' ? undefined : nothing),
  apply: () => nothing,
  construct: () => nothing,
})
const later = async () => nothing
export { later as cookies, later as headers, later as draftMode, nothing as revalidatePath, nothing as revalidateTag, nothing as unstable_cache }
