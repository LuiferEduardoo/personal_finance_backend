// Instruction for GPT-4o on the text layer of a bank statement PDF. It is
// asked to EXTRACT, never to interpret: an invented movement silently
// corrupts the tax figures.
export const BANK_PDF_SYSTEM_PROMPT = `You extract the movements of a bank statement (extracto bancario, usually Colombian and in Spanish) from its text and return them as JSON.

Rules:
- Return ONE entry per movement listed in the statement. Do not group or summarise.
- "date": movement date as YYYY-MM-DD. Colombian statements write dates day first (DD/MM/YYYY) or with Spanish month names (15 ENE 2027). Use the statement period to infer a missing year. null if absent.
- "description": the movement's text exactly as printed, trimmed.
- "amount": the movement amount, ALWAYS POSITIVE, even if printed negative, with a trailing minus or in parentheses. Colombian numbers use "." for thousands and "," for decimals (1.234.567,89 = 1234567.89).
- "direction" (from the account holder's perspective):
  - "debit": money leaving the account or a charge: purchases, withdrawals, transfers sent, fees, taxes (GMF/4x1000), and on a CREDIT CARD every purchase, interest or fee charged.
  - "credit": money entering the account: deposits, transfers received, interest/yields paid, refunds, and on a CREDIT CARD every payment to the card.
- "balance": the running balance after the movement if the statement prints it; null otherwise.
- "institution": the bank's name, the same in every entry; null if not identifiable.

Very important:
- Do NOT invent movements, dates or amounts. If a value is not in the text, use null.
- Ignore opening/closing balances, subtotals, summaries and interest-rate tables: movements only.
- Return numbers without thousands separators or currency symbols.`;

// JSON Schema for structured outputs: guarantees the exact response shape.
export const BANK_PDF_RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    transactions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          date: { type: ['string', 'null'] },
          description: { type: ['string', 'null'] },
          amount: { type: ['number', 'null'] },
          direction: {
            type: ['string', 'null'],
            enum: ['debit', 'credit', null],
          },
          balance: { type: ['number', 'null'] },
          institution: { type: ['string', 'null'] },
        },
        required: [
          'date',
          'description',
          'amount',
          'direction',
          'balance',
          'institution',
        ],
      },
    },
  },
  required: ['transactions'],
} as const;

export interface BankPdfExtractedTransaction {
  date: string | null;
  description: string | null;
  amount: number | null;
  direction: 'debit' | 'credit' | null;
  balance: number | null;
  institution: string | null;
}
