import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import {
  ElectronicInvoicesService,
  issueDateRange,
} from './electronic-invoices.service';
import { ElectronicInvoiceFile } from './entities/electronic-invoice-file.entity';
import {
  ElectronicInvoice,
  PaymentSource,
  TaxClassification,
} from './entities/electronic-invoice.entity';

function setup(found: Partial<ElectronicInvoice> | null) {
  const invoicesRepository = {
    findOne: jest.fn().mockResolvedValue(found),
    update: jest.fn().mockResolvedValue({}),
  };
  const service = new ElectronicInvoicesService(
    invoicesRepository as unknown as Repository<ElectronicInvoice>,
    {} as Repository<ElectronicInvoiceFile>,
  );
  return { service, invoicesRepository };
}

const stored = {
  id: 'ei-1',
  userId: 'user-1',
  isElectronicPayment: null,
  paymentSource: PaymentSource.INVOICE,
  taxClassification: TaxClassification.PERSONAL_1_PERCENT,
};

describe('ElectronicInvoicesService.update', () => {
  it('overriding the payment means sets the source to manual', async () => {
    const ctx = setup(stored);
    await ctx.service.update('user-1', 'ei-1', { isElectronicPayment: true });
    expect(ctx.invoicesRepository.update).toHaveBeenCalledWith(
      { id: 'ei-1', userId: 'user-1' },
      { isElectronicPayment: true, paymentSource: PaymentSource.MANUAL },
    );
  });

  it('an explicit null (unknown) is also a manual decision', async () => {
    const ctx = setup(stored);
    await ctx.service.update('user-1', 'ei-1', { isElectronicPayment: null });
    expect(ctx.invoicesRepository.update).toHaveBeenCalledWith(
      { id: 'ei-1', userId: 'user-1' },
      { isElectronicPayment: null, paymentSource: PaymentSource.MANUAL },
    );
  });

  it('changing only the classification keeps the payment source', async () => {
    const ctx = setup(stored);
    await ctx.service.update('user-1', 'ei-1', {
      taxClassification: TaxClassification.BUSINESS_DEDUCTIBLE,
    });
    expect(ctx.invoicesRepository.update).toHaveBeenCalledWith(
      { id: 'ei-1', userId: 'user-1' },
      { taxClassification: TaxClassification.BUSINESS_DEDUCTIBLE },
    );
  });

  it("another user's invoice is not found", async () => {
    const ctx = setup(null);
    await expect(
      ctx.service.update('user-2', 'ei-1', { isElectronicPayment: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(ctx.invoicesRepository.update).not.toHaveBeenCalled();
  });
});

describe('issueDateRange', () => {
  it('a whole year or one month, end exclusive', () => {
    expect(issueDateRange(2027)).toEqual(['2027-01-01', '2028-01-01']);
    expect(issueDateRange(2027, 2)).toEqual(['2027-02-01', '2027-03-01']);
    expect(issueDateRange(2027, 12)).toEqual(['2027-12-01', '2028-01-01']);
  });

  it('rejects an invalid month', () => {
    expect(() => issueDateRange(2027, 13)).toThrow();
  });
});
