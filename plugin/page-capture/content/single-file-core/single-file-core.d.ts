// The engine has no types of its own: what this folder uses of it, said once.

declare module 'single-file-core/single-file.js' {
  export function init(initOptions?: Record<string, unknown>): void
  export function getPageData(
    options?: Record<string, unknown>,
    initOptions?: Record<string, unknown>,
    doc?: Document,
    win?: Window
  ): Promise<Record<string, unknown>>
}

declare module 'single-file-core/single-file-frames.js'
declare module 'single-file-core/single-file-hooks-frames.js'
