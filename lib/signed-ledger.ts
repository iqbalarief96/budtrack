/**
 * Personal ledger format:
 *
 *   Gaji Bulanan +
 *   5.123.456
 *
 *   CC -
 *   432.100
 *
 * `+` is income, `-` is expense. The sign owns the transaction type; category
 * is chosen later from the user's existing categories.
 */

export type SignedLedgerEntry = {
  description: string
  amount: number
  type?: 'INCOME' | 'EXPENSE'
  /** Raw date phrase after the sign, e.g. `1/1/27`. Absent means today. */
  dateText?: string
}

const SIGN_LINE = /^(.+?)\s*([+-])(?:\s+(.+))?$/
const DATED_LINE = /^(.+?)\s+(\d{1,2}[/\-.]\d{1,2}(?:[/\-.]\d{2,4})?)$/
const AMOUNT_LINE = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,2})?$/

export function parseSignedAmount(raw: string): number | null {
  const text = raw.trim().replace(/^rp\.?\s*/i, '').replace(/\s/g, '')
  if (!AMOUNT_LINE.test(text)) return null
  const [whole, fraction = ''] = text.split(',')
  const value = Number(whole.replace(/\./g, '') + (fraction ? '.' + fraction : ''))
  if (!Number.isFinite(value) || value <= 0) return null
  return value
}

/**
 * A ledger is only a ledger when every non-empty line is either a signed or dated
 * description or an amount that follows one. Anything else returns null so
 * the older one-line parsers keep ownership of that text.
 */
export function parseSignedLedger(input: string): SignedLedgerEntry[] | null {
  const lines = (input || '')
    .replace(/\u2212/g, '-')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length < 2) return null

  const entries: SignedLedgerEntry[] = []
  let pending: Pick<SignedLedgerEntry, 'description' | 'type' | 'dateText'> | null = null

  for (const line of lines) {
    const signed = line.match(SIGN_LINE)
    const dateText = signed?.[3]?.trim()
    if (signed && signed[1].trim() && !/^\d/.test(signed[1].trim())) {
      if (pending) return null
      pending = {
        description: signed[1].trim(),
        type: signed[2] === '+' ? 'INCOME' : 'EXPENSE',
        ...(dateText ? { dateText } : {}),
      }
      continue
    }

    const dated = line.match(DATED_LINE)
    if (dated && dated[1].trim() && !/^\d/.test(dated[1].trim())) {
      if (pending) return null
      pending = { description: dated[1].trim(), dateText: dated[2] }
      continue
    }

    const amount = parseSignedAmount(line)
    if (pending && amount !== null) {
      entries.push({
        description: pending.description,
        amount,
        ...(pending.type ? { type: pending.type } : {}),
        ...(pending.dateText ? { dateText: pending.dateText } : {}),
      })
      pending = null
      continue
    }
    return null
  }

  return pending || entries.length === 0 || !entries.some((entry) => entry.type || entry.dateText)
    ? null
    : entries
}
