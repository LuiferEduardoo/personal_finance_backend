import { isElectronicPaymentCode } from './payment-means';

describe('isElectronicPaymentCode', () => {
  it('cash (10) and cheque (20) are not electronic', () => {
    expect(isElectronicPaymentCode('10')).toBe(false);
    expect(isElectronicPaymentCode('20')).toBe(false);
  });

  it.each(['2', '3', '30', '31', '42', '45', '46', '47', '48', '49'])(
    'code %s is electronic',
    (code) => {
      expect(isElectronicPaymentCode(code)).toBe(true);
    },
  );

  it('tolerates spaces and leading zeros', () => {
    expect(isElectronicPaymentCode(' 49 ')).toBe(true);
    expect(isElectronicPaymentCode('010')).toBe(false);
  });

  it.each([null, undefined, '', '1', 'ZZZ', '99'])(
    'missing or unknown code %p is null',
    (code) => {
      expect(isElectronicPaymentCode(code)).toBeNull();
    },
  );
});
