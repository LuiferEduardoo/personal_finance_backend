// Normalizes a column header for comparison: lowercase, no accents, no
// punctuation. "Fecha de operación" and "fecha_de_operacion" are the same.
export function normalizeHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
