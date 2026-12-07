// DIAN payment means codes (Anexo técnico Factura Electrónica de Venta 1.9,
// table 13.3.4.2, a subset of UN/ECE 4461) mapped to "paid through an
// electronic means", which the 1% deduction requires.

// 10 = Efectivo, 20 = Cheque: paper/cash, never electronic.
const NON_ELECTRONIC = new Set(['10', '20']);

const ELECTRONIC = new Set([
  '2', // Crédito ACH
  '3', // Débito ACH
  '30', // Transferencia crédito
  '31', // Transferencia débito
  '42', // Consignación bancaria (pago en cuenta bancaria)
  '45', // Transferencia crédito bancario
  '46', // Transferencia débito interbancario
  '47', // Transferencia débito bancaria
  '48', // Tarjeta crédito
  '49', // Tarjeta débito
]);

/**
 * true = electronic, false = cash/cheque, null = missing or a code whose
 * nature is not clear (e.g. 1 "instrumento no definido", ZZZ "acuerdo mutuo"),
 * left for the user or a bank statement match to decide.
 */
export function isElectronicPaymentCode(
  code: string | null | undefined,
): boolean | null {
  const normalized = code
    ?.trim()
    .toUpperCase()
    .replace(/^0+(?=\d)/, '');
  if (!normalized) {
    return null;
  }
  if (NON_ELECTRONIC.has(normalized)) {
    return false;
  }
  if (ELECTRONIC.has(normalized)) {
    return true;
  }
  return null;
}
