import { isEligibleFor1Percent } from './eligibility';
import { TaxClassification } from './entities/electronic-invoice.entity';

describe('isEligibleFor1Percent', () => {
  it('electronic payment + personal classification is eligible', () => {
    expect(
      isEligibleFor1Percent({
        isElectronicPayment: true,
        taxClassification: TaxClassification.PERSONAL_1_PERCENT,
      }),
    ).toBe(true);
  });

  it('cash or unknown payment means is not eligible', () => {
    for (const isElectronicPayment of [false, null]) {
      expect(
        isEligibleFor1Percent({
          isElectronicPayment,
          taxClassification: TaxClassification.PERSONAL_1_PERCENT,
        }),
      ).toBe(false);
    }
  });

  it('business or non-deductible invoices are not eligible', () => {
    for (const taxClassification of [
      TaxClassification.BUSINESS_DEDUCTIBLE,
      TaxClassification.NON_DEDUCTIBLE,
    ]) {
      expect(
        isEligibleFor1Percent({ isElectronicPayment: true, taxClassification }),
      ).toBe(false);
    }
  });
});
