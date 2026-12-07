// Names that come from mail attachments or uploads: keep them header- and
// path-safe (no separators, quotes or control characters).
export function safeFilename(name: string, fallback = 'file'): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '_')
    .replace(/^[._]+/, '')
    .slice(0, 120);
  return cleaned || fallback;
}

/**
 * Returns `path` or, if already taken, `name_2.ext`, `name_3.ext`...
 * Registers the returned path in `taken`.
 */
export function uniquePath(path: string, taken: Set<string>): string {
  let candidate = path;
  const dot = path.lastIndexOf('.');
  const slash = path.lastIndexOf('/');
  const hasExt = dot > slash + 1;
  const base = hasExt ? path.slice(0, dot) : path;
  const ext = hasExt ? path.slice(dot) : '';
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
    candidate = `${base}_${n}${ext}`;
  }
  taken.add(candidate.toLowerCase());
  return candidate;
}

export function attachmentDisposition(filename: string): string {
  return `attachment; filename="${safeFilename(filename)}"`;
}
