import {
  buildBankRow,
  detectBankMapping,
  parseBankAmount,
  parseBankDate,
  typeFromSignedAmount,
} from './bank-statement-parsing';
import { BankProductType } from './entities/bank-statement.entity';
import { BankTransactionType } from './entities/bank-transaction.entity';

describe('parseBankAmount', () => {
  it('reads Colombian and American thousands/decimals', () => {
    expect(parseBankAmount('1.234.567,89')).toBe(1234567.89);
    expect(parseBankAmount('1,234,567.89')).toBe(1234567.89);
    expect(parseBankAmount('$ 1.500,00')).toBe(1500);
    expect(parseBankAmount('1234.5')).toBe(1234.5);
    expect(parseBankAmount('0,50')).toBe(0.5);
  });

  it('treats a lone separator followed by three digits as thousands (COP)', () => {
    expect(parseBankAmount('50.000')).toBe(50000);
    expect(parseBankAmount('50,000')).toBe(50000);
    expect(parseBankAmount('1.234.567')).toBe(1234567);
    expect(parseBankAmount('1,234,567')).toBe(1234567);
  });

  it('reads negatives: leading minus, trailing minus and parentheses', () => {
    expect(parseBankAmount('-12.345,60')).toBe(-12345.6);
    expect(parseBankAmount('12.345-')).toBe(-12345);
    expect(parseBankAmount('(1.000)')).toBe(-1000);
  });

  it('returns null for empty or non-numeric text', () => {
    expect(parseBankAmount('')).toBeNull();
    expect(parseBankAmount(undefined)).toBeNull();
    expect(parseBankAmount('N/A')).toBeNull();
    expect(parseBankAmount('-')).toBeNull();
  });
});

describe('parseBankDate', () => {
  it('reads day-first dates', () => {
    expect(parseBankDate('05/01/2027')).toBe('2027-01-05');
    expect(parseBankDate('5-1-27')).toBe('2027-01-05');
  });

  it('reads ISO and year-first slashed dates', () => {
    expect(parseBankDate('2027-01-05')).toBe('2027-01-05');
    expect(parseBankDate('2027/01/05')).toBe('2027-01-05');
  });

  it('reads Spanish and English month abbreviations', () => {
    expect(parseBankDate('15 ENE 2027')).toBe('2027-01-15');
    expect(parseBankDate('15-Dic-27')).toBe('2027-12-15');
    expect(parseBankDate('03 Aug 2027')).toBe('2027-08-03');
  });

  it('rejects text and impossible dates', () => {
    expect(parseBankDate('Saldo anterior')).toBeNull();
    expect(parseBankDate('15 XYZ 2027')).toBeNull();
    expect(parseBankDate('2027/13/01')).toBeNull();
    expect(parseBankDate('')).toBeNull();
  });
});

describe('detectBankMapping', () => {
  it('maps Spanish headers with debit/credit columns', () => {
    const { mapping, confidence } = detectBankMapping([
      'Fecha',
      'Descripción',
      'Valor Débito',
      'Valor Crédito',
      'Saldo',
    ]);
    expect(mapping).toEqual({
      date: 'Fecha',
      description: 'Descripción',
      debit: 'Valor Débito',
      credit: 'Valor Crédito',
      balance: 'Saldo',
    });
    expect(confidence).toBe(1);
  });

  it('maps English headers with a signed amount', () => {
    const { mapping } = detectBankMapping([
      'Transaction Date',
      'Details',
      'Amount',
      'Running Balance',
    ]);
    expect(mapping).toEqual({
      date: 'Transaction Date',
      description: 'Details',
      amount: 'Amount',
      balance: 'Running Balance',
    });
  });

  it('falls back to headers containing a known name', () => {
    const { mapping } = detectBankMapping([
      'Fecha de corte',
      'Concepto del movimiento',
      'Valor en pesos',
    ]);
    expect(mapping.date).toBe('Fecha de corte');
    expect(mapping.description).toBe('Concepto del movimiento');
    expect(mapping.amount).toBe('Valor en pesos');
  });

  it('reports low confidence when the amount is missing', () => {
    expect(detectBankMapping(['Fecha', 'Concepto']).confidence).toBeCloseTo(
      2 / 3,
    );
  });
});

describe('sign convention', () => {
  it('savings/checking/wallet: negative is money out', () => {
    for (const product of [
      BankProductType.SAVINGS,
      BankProductType.CHECKING,
      BankProductType.WALLET,
    ]) {
      expect(typeFromSignedAmount(-10, product)).toBe(
        BankTransactionType.DEBIT,
      );
      expect(typeFromSignedAmount(10, product)).toBe(
        BankTransactionType.CREDIT,
      );
    }
  });

  it('credit card: positive is a charge, negative a payment', () => {
    expect(typeFromSignedAmount(10, BankProductType.CREDIT_CARD)).toBe(
      BankTransactionType.DEBIT,
    );
    expect(typeFromSignedAmount(-10, BankProductType.CREDIT_CARD)).toBe(
      BankTransactionType.CREDIT,
    );
  });
});

describe('buildBankRow', () => {
  const signed = { date: 'Fecha', description: 'Detalle', amount: 'Valor' };

  it('builds a debit from a negative amount in a savings account', () => {
    const row = buildBankRow(
      { Fecha: '05/01/2027', Detalle: '  COMPRA   EXITO ', Valor: '-50.000' },
      1,
      signed,
      BankProductType.SAVINGS,
    );
    expect(row).toMatchObject({
      transactionDate: '2027-01-05',
      description: 'COMPRA EXITO',
      amount: 50000,
      type: BankTransactionType.DEBIT,
      errors: [],
    });
  });

  it('uses the debit/credit columns regardless of the product', () => {
    const mapping = {
      date: 'Fecha',
      description: 'Detalle',
      debit: 'Debito',
      credit: 'Credito',
    };
    const row = buildBankRow(
      {
        Fecha: '05/01/2027',
        Detalle: 'PAGO',
        Debito: '',
        Credito: '1.200.000,00',
      },
      1,
      mapping,
      BankProductType.CREDIT_CARD,
    );
    expect(row.type).toBe(BankTransactionType.CREDIT);
    expect(row.amount).toBe(1200000);
  });

  it('flags rows with both debit and credit, or no amount', () => {
    const mapping = {
      date: 'Fecha',
      description: 'Detalle',
      debit: 'Debito',
      credit: 'Credito',
    };
    expect(
      buildBankRow(
        { Fecha: '05/01/2027', Detalle: 'X', Debito: '1', Credito: '2' },
        1,
        mapping,
        BankProductType.SAVINGS,
      ).errors,
    ).toHaveLength(1);
    expect(
      buildBankRow(
        { Fecha: '05/01/2027', Detalle: 'SALDO', Debito: '0', Credito: '' },
        2,
        mapping,
        BankProductType.SAVINGS,
      ).errors,
    ).toEqual(['Could not read a non-zero amount']);
  });
});
