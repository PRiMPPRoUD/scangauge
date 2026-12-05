/**
 * Pull a number out of an OCR token. Mirrors the iOS parser: keep digits,
 * dots, and minus signs, then require a finite result.
 */
export function parseNumber(text: string): number | null {
  const cleaned = text.replace(/[^0-9.-]/g, '');
  if (cleaned === '') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}
