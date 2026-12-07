import { BadRequestException, Injectable } from '@nestjs/common';
import { parse } from 'csv-parse/sync';
// namespace import, NOT default: exceljs is CommonJS and the repo has
// allowSyntheticDefaultImports without esModuleInterop, so a default import
// compiles but is undefined at runtime.
import * as ExcelJS from 'exceljs';
import { toDateString } from '../date';

export interface SheetTable {
  headers: string[];
  rows: Record<string, string>[];
  /** sheet name in an XLSX, null in a CSV */
  sheetName: string | null;
}

// Reads CSV and XLSX into a table of strings. Deliberately interprets NOTHING:
// types, dates and decimals belong to the caller's profile, because every
// source writes the same things differently.
@Injectable()
export class SpreadsheetParserService {
  async parse(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
  ): Promise<SheetTable> {
    const isExcel =
      /\.xlsx?$/i.test(fileName) ||
      mimeType.includes('spreadsheetml') ||
      mimeType.includes('ms-excel');
    return isExcel ? this.parseExcel(buffer) : this.parseCsv(buffer);
  }

  private parseCsv(buffer: Buffer): SheetTable {
    const text = buffer.toString('utf8');
    // European exports use semicolons; detecting it avoids the whole file
    // landing in a single column
    const delimiter = detectDelimiter(text);
    let records: Record<string, string>[];
    try {
      records = parse(text, {
        columns: true,
        bom: true,
        delimiter,
        skip_empty_lines: true,
        relax_column_count: true,
        trim: true,
      }) as Record<string, string>[];
    } catch (error) {
      throw new BadRequestException(
        `No se pudo leer el CSV: ${(error as Error).message}`,
      );
    }
    if (records.length === 0) {
      throw new BadRequestException('El archivo no tiene filas de datos');
    }
    return {
      headers: Object.keys(records[0]),
      rows: records,
      sheetName: null,
    };
  }

  private async parseExcel(buffer: Buffer): Promise<SheetTable> {
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    } catch (error) {
      throw new BadRequestException(
        `No se pudo leer el XLSX: ${(error as Error).message}`,
      );
    }

    // the sheet with most rows wins: statements often carry several and the
    // first one is frequently a cover page
    const sheet = workbook.worksheets
      .slice()
      .sort((a, b) => b.rowCount - a.rowCount)[0];
    if (!sheet || sheet.rowCount < 2) {
      throw new BadRequestException('El archivo no tiene filas de datos');
    }

    const headerRow = findHeaderRow(sheet);
    const headers: string[] = [];
    sheet.getRow(headerRow).eachCell({ includeEmpty: false }, (cell, col) => {
      headers[col - 1] = String(cell.value ?? '').trim();
    });

    const rows: Record<string, string>[] = [];
    for (let i = headerRow + 1; i <= sheet.rowCount; i += 1) {
      const row = sheet.getRow(i);
      const record: Record<string, string> = {};
      let hasValue = false;
      headers.forEach((header, index) => {
        if (!header) {
          return;
        }
        const value = row.getCell(index + 1).value;
        const text = cellToString(value);
        record[header] = text;
        if (text) {
          hasValue = true;
        }
      });
      if (hasValue) {
        rows.push(record);
      }
    }

    if (rows.length === 0) {
      throw new BadRequestException('El archivo no tiene filas de datos');
    }
    return {
      headers: headers.filter(Boolean),
      rows,
      sheetName: sheet.name,
    };
  }
}

// The most frequent of comma, semicolon and tab in the first non-empty line.
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim()) ?? '';
  const counts: Record<string, number> = {
    ',': (firstLine.match(/,/g) ?? []).length,
    ';': (firstLine.match(/;/g) ?? []).length,
    '\t': (firstLine.match(/\t/g) ?? []).length,
  };
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
}

// Statements usually carry a couple of title rows before the real header; the
// first row (within the first 15) with three or more text cells wins.
export function findHeaderRow(sheet: ExcelJS.Worksheet): number {
  for (let i = 1; i <= Math.min(sheet.rowCount, 15); i += 1) {
    let filled = 0;
    sheet.getRow(i).eachCell({ includeEmpty: false }, (cell) => {
      if (String(cell.value ?? '').trim()) {
        filled += 1;
      }
    });
    if (filled >= 3) {
      return i;
    }
  }
  return 1;
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (value instanceof Date) {
    return toDateString(value) ?? '';
  }
  if (typeof value === 'object') {
    const rich = value as {
      text?: string;
      result?: unknown;
      formula?: string;
    };
    if (typeof rich.text === 'string') {
      return rich.text.trim();
    }
    if (rich.result !== undefined && rich.result !== null) {
      return String(rich.result).trim();
    }
    return '';
  }
  return String(value).trim();
}
