import { BadRequestException } from '@nestjs/common';
import { PasswordException, PDFParse } from 'pdf-parse';

// Below this the PDF has no text layer: it is a scan.
const MIN_TEXT_LENGTH = 40;

// The PDF password is missing or wrong: the file is fine, what needs fixing is
// the configuration.
export class PdfPasswordException extends BadRequestException {}

export interface PdfTextOptions {
  password?: string;
  /** message for a PDF without a text layer (scanned) */
  scannedMessage?: string;
}

const DEFAULT_SCANNED_MESSAGE =
  'El PDF no tiene texto extraíble (parece escaneado). ' +
  'Exporta el extracto en CSV o XLSX.';

// Extracts the text layer of a PDF. A scanned PDF is REJECTED instead of
// attempting OCR: guessing figures from a scan is worse than asking for a CSV.
//
// pdf-parse v2 exposes a class, not v1's default function. The parser must
// always be destroyed: it leaves a pdfjs worker alive.
export async function extractPdfText(
  buffer: Buffer,
  options: PdfTextOptions = {},
): Promise<{ text: string; pages: number }> {
  const { password } = options;
  const parser = new PDFParse({
    data: new Uint8Array(buffer),
    ...(password ? { password } : {}),
  });
  let raw = '';
  let pages = 0;
  try {
    const result = await parser.getText();
    raw = result.text ?? '';
    pages = result.pages?.length ?? 0;
  } catch (error) {
    if (error instanceof PasswordException) {
      throw new PdfPasswordException(
        password
          ? 'La contraseña configurada no abre el PDF: es incorrecta'
          : 'El PDF está protegido con contraseña y no se indicó ninguna',
      );
    }
    const reason = (error as Error).message;
    // the password never reaches a message, even if the reader echoed it
    throw new BadRequestException(
      `No se pudo leer el PDF: ${password ? reason.split(password).join('***') : reason}`,
    );
  } finally {
    await parser.destroy().catch(() => undefined);
  }

  // pdf-parse inserts "-- 1 of 12 --" separators between pages; they get in
  // the model's way and add nothing
  const text = raw.replace(/^--\s*\d+\s+of\s+\d+\s*--$/gm, '').trim();

  if (text.length < MIN_TEXT_LENGTH) {
    throw new BadRequestException(
      options.scannedMessage ?? DEFAULT_SCANNED_MESSAGE,
    );
  }
  return { text, pages };
}

// Splits on line breaks so a movement is never cut in half.
export function chunkText(
  text: string,
  charsPerChunk: number,
  maxChunks: number,
): string[] {
  const lines = text.split('\n');
  const chunks: string[] = [];
  let current = '';
  for (const line of lines) {
    if (current.length + line.length > charsPerChunk && current) {
      chunks.push(current);
      current = '';
    }
    current += `${line}\n`;
  }
  if (current.trim()) {
    chunks.push(current);
  }
  return chunks.slice(0, maxChunks);
}
