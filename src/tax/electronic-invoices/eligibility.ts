// Kept free of entity imports so the entity getter and the tests share it.

export interface EligibilityInput {
  isElectronicPayment: boolean | null;
  taxClassification: string;
}

// value of TaxClassification.PERSONAL_1_PERCENT (string to avoid an import
// cycle with the entity)
const PERSONAL_1_PERCENT = 'personal_1_percent';

/**
 * An electronic invoice counts for the 1% deduction (Art. 336 num. 5 E.T.)
 * only when it was paid through an electronic means AND the user classified it
 * as a personal purchase. An unknown payment means (null) is NOT eligible until
 * the user confirms it.
 */
export function isEligibleFor1Percent(invoice: EligibilityInput): boolean {
  return (
    invoice.isElectronicPayment === true &&
    invoice.taxClassification === PERSONAL_1_PERCENT
  );
}
