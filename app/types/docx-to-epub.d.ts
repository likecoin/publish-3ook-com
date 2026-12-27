import '@likecoin/docx-to-epub/idml'

// Of the package's next version.
declare module '@likecoin/docx-to-epub/idml' {
  interface IdmlBook {
    /** The title and the author in the imprint. */
    named?: { title?: string, author?: string }
  }
}
