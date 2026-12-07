import { BadRequestException } from '@nestjs/common';
import { validateAllocations } from './allocations';
import { TaxTag } from './entities/tax-tag.enum';

describe('validateAllocations', () => {
  it('accepts allocations adding up exactly to the amount', () => {
    expect(() =>
      validateAllocations(312500, [
        { taxTag: TaxTag.PILA_SALUD, amount: 125000 },
        { taxTag: TaxTag.PILA_PENSION, amount: 160000.1 },
        { taxTag: TaxTag.PILA_FSP, amount: 27499.9 },
      ]),
    ).not.toThrow();
  });

  it('an empty list clears the tags', () => {
    expect(() => validateAllocations(100, [])).not.toThrow();
  });

  it('rejects a sum off by one cent', () => {
    expect(() =>
      validateAllocations(100, [
        { taxTag: TaxTag.PILA_SALUD, amount: 50 },
        { taxTag: TaxTag.PILA_PENSION, amount: 49.99 },
      ]),
    ).toThrow(BadRequestException);
  });

  it('rejects non-positive amounts and repeated tags', () => {
    expect(() =>
      validateAllocations(100, [
        { taxTag: TaxTag.PILA_SALUD, amount: 150 },
        { taxTag: TaxTag.PILA_PENSION, amount: -50 },
      ]),
    ).toThrow(BadRequestException);
    expect(() =>
      validateAllocations(100, [
        { taxTag: TaxTag.PILA_SALUD, amount: 50 },
        { taxTag: TaxTag.PILA_SALUD, amount: 50 },
      ]),
    ).toThrow(BadRequestException);
  });
});
