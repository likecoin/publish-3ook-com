import '@likecoin/docx-to-epub/idml'

// Until the package that tells these is taken in.
declare module '@likecoin/docx-to-epub/idml' {
  interface IdmlBook {
    contentsLevel?: 1 | 2 | 3 | 4 | null
    named?: { title?: string, author?: string }
  }
  interface IdmlOptions { navLevel?: 1 | 2 | 3 | 4 }
}
