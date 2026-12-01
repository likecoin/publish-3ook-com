import { UPLOADABLE_FILE_TYPE_BY_EXTENSION, UPLOADABLE_FILE_TYPES } from '~/constant'

// The browser takes `file.type` from the system's extension registry, which other
// software can clear or overwrite, so an unusable type falls back to the extension.
// The File itself is retyped, so every later reader of its type agrees.
export function normalizeUploadFileType(file: File): File {
  if (UPLOADABLE_FILE_TYPES.includes(file.type)) { return file }
  const extension = file.name.match(/\.([^.]+)$/)?.[1]?.toLowerCase() ?? ''
  const type = UPLOADABLE_FILE_TYPE_BY_EXTENSION.get(extension)
  return type ? new File([file], file.name, { type, lastModified: file.lastModified }) : file
}
