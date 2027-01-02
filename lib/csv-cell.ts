// CSV quotes protect delimiters, not spreadsheet formula interpretation.
export function csvCell(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  const text = String(value ?? '')
  const cell = /^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]/u.test(text) ? "'" + text : text
  return /[,;"\r\n\t]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell
}
