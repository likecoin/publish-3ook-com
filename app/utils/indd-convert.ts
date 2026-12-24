const INDD_EXTENSION = /\.ind[dt]$/i
export const INDD_ACCEPT_ATTRIBUTE = '.indd,.indt'

export function isInddFileName(name: string): boolean {
  return INDD_EXTENSION.test(name)
}

export function toIdmlFileName(name: string): string {
  return name.replace(INDD_EXTENSION, '.idml')
}

export function dedupeFileNames(names: string[]): string[] {
  const used = new Set<string>()
  return names.map((name) => {
    const dot = name.lastIndexOf('.')
    const stem = dot > 0 ? name.slice(0, dot) : name
    const extension = dot > 0 ? name.slice(dot) : ''
    let candidate = name
    for (let n = 2; used.has(candidate); n += 1) {
      candidate = `${stem} (${n})${extension}`
    }
    used.add(candidate)
    return candidate
  })
}
