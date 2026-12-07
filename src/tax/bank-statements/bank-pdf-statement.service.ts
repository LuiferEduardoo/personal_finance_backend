import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import {
  chunkText,
  extractPdfText,
} from '../../common/tabular-import/pdf-text';
import {
  BANK_PDF_RESPONSE_SCHEMA,
  BANK_PDF_SYSTEM_PROMPT,
  BankPdfExtractedTransaction,
} from './bank-pdf-prompt';
import { BankTransactionDraft } from './dto/bank-statement-draft.dto';
import { BankProductType } from './entities/bank-statement.entity';
import { BankTransactionType } from './entities/bank-transaction.entity';

const CHARS_PER_CHUNK = 12_000;
const MAX_CHUNKS = 20;

// Bank statement PDFs: text layer (pdf-parse) + GPT-4o with structured
// outputs, the same pattern as the investments PdfStatementService. A scanned
// PDF is rejected instead of attempting OCR.
@Injectable()
export class BankPdfStatementService {
  private readonly logger = new Logger(BankPdfStatementService.name);
  private client: OpenAI | null = null;
  private readonly model: string;

  constructor(private readonly configService: ConfigService) {
    this.model = this.configService.get<string>('OPENAI_MODEL') ?? 'gpt-4o';
  }

  private getClient(): OpenAI {
    if (!this.client) {
      const apiKey = this.configService.get<string>('OPENAI_API_KEY');
      if (!apiKey) {
        throw new ServiceUnavailableException(
          'PDF analysis is not configured (missing OPENAI_API_KEY)',
        );
      }
      this.client = new OpenAI({ apiKey });
    }
    return this.client;
  }

  async extractTransactions(
    buffer: Buffer,
    productType: BankProductType,
  ): Promise<{ rows: BankTransactionDraft[]; institution: string | null }> {
    const { text } = await extractPdfText(buffer, {
      scannedMessage:
        'The PDF has no extractable text (it looks scanned). ' +
        'Download the statement as CSV or XLSX from your bank.',
    });
    const extracted: BankPdfExtractedTransaction[] = [];
    for (const piece of chunkText(text, CHARS_PER_CHUNK, MAX_CHUNKS)) {
      extracted.push(...(await this.askModel(piece, productType)));
    }
    return {
      rows: extracted.map((row, index) => toBankDraft(row, index + 1)),
      institution:
        extracted.find((row) => row.institution)?.institution ?? null,
    };
  }

  private async askModel(
    text: string,
    productType: BankProductType,
  ): Promise<BankPdfExtractedTransaction[]> {
    const client = this.getClient();
    let raw: string | null | undefined;
    try {
      const completion = await client.chat.completions.create({
        model: this.model,
        temperature: 0,
        messages: [
          { role: 'system', content: BANK_PDF_SYSTEM_PROMPT },
          {
            role: 'user',
            content: `Product type: ${productType}\n\n${text}`,
          },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'bank_transactions',
            strict: true,
            schema: BANK_PDF_RESPONSE_SCHEMA as unknown as Record<
              string,
              unknown
            >,
          },
        },
      });
      raw = completion.choices[0]?.message?.content;
    } catch (error) {
      this.logger.error('OpenAI call failed', error as Error);
      throw new BadGatewayException(
        'The PDF could not be analysed by the AI service',
      );
    }
    if (!raw) {
      throw new BadGatewayException('The AI service returned no result');
    }
    try {
      const parsed = JSON.parse(raw) as {
        transactions?: BankPdfExtractedTransaction[];
      };
      return parsed.transactions ?? [];
    } catch {
      throw new BadGatewayException(
        'The AI service returned a malformed result',
      );
    }
  }
}

// The model's rows enter the SAME draft as CSV/XLSX rows, with the same
// validation: there is no parallel path with its own rules.
export function toBankDraft(
  row: BankPdfExtractedTransaction,
  rowNumber: number,
): BankTransactionDraft {
  const errors: string[] = [];
  const date =
    row.date && /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : null;
  if (!date) {
    errors.push('Could not read the date');
  }
  const description = (row.description ?? '').replace(/\s+/g, ' ').trim();
  if (!description) {
    errors.push('Missing description');
  }
  // the model may return a sign despite the instruction
  const amount =
    row.amount === null ? null : Math.round(Math.abs(row.amount) * 100) / 100;
  if (!amount) {
    errors.push('Could not read a non-zero amount');
  }
  const type =
    row.direction === 'debit'
      ? BankTransactionType.DEBIT
      : row.direction === 'credit'
        ? BankTransactionType.CREDIT
        : null;
  if (!type) {
    errors.push('Could not tell whether it is a debit or a credit');
  }
  return {
    rowNumber,
    transactionDate: date,
    description: description || null,
    amount: amount || null,
    type,
    balanceAfter: row.balance,
    occurrenceIndex: 0,
    isDuplicate: false,
    errors,
    raw: { source: 'pdf', ...row },
  };
}
