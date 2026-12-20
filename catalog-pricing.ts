export function catalogDopAmount(text: string, kind: 'inscripcion' | 'mensualidad'): number | null {
  const pattern = kind === 'inscripcion'
    ? /inscripci[oó]n\s*(?:de\s*)?[:-]?\s*RD\s*\$?\s*(\d+(?:[.,]\d+)*)/i
    : /mensualidad\s*(?:de\s*)?[:-]?\s*RD\s*\$?\s*(\d+(?:[.,]\d+)*)/i;
  const amount = text.match(pattern)?.[1]?.replace(/[.,](?=\d{3}(?:[.,]|$))/g, '').replace(',', '.');
  if (!amount || !/^\d+(?:\.\d{1,2})?$/.test(amount)) return null;
  const value = Number(amount);
  return value > 0 && value < 1_000_000 ? value : null;
}
