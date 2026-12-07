import { normalizeHeader } from './normalize-header';
import { chunkText } from './pdf-text';
import { detectDelimiter } from './spreadsheet-parser.service';

describe('normalizeHeader', () => {
  it('ignores accents, case and punctuation', () => {
    expect(normalizeHeader('Fecha de Operación')).toBe('fecha de operacion');
    expect(normalizeHeader('fecha_de_operacion')).toBe('fecha de operacion');
    expect(normalizeHeader('  Débito ($) ')).toBe('debito');
  });
});

describe('detectDelimiter', () => {
  it('picks the most frequent separator of the first non-empty line', () => {
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',');
    expect(detectDelimiter('\nfecha;valor;saldo\n1;2;3')).toBe(';');
    expect(detectDelimiter('a\tb\tc')).toBe('\t');
  });
});

describe('chunkText', () => {
  it('splits on line breaks and caps the number of chunks', () => {
    const text = ['aaaa', 'bbbb', 'cccc', 'dddd'].join('\n');
    const chunks = chunkText(text, 9, 3);
    expect(chunks).toEqual(['aaaa\nbbbb\n', 'cccc\ndddd\n']);
    expect(chunkText(text, 4, 2)).toHaveLength(2);
  });
});
