import { ApiScope } from '../../common/enums/api-scope.enum';
import { asInput, id, isoDate } from './common-schemas';
import { defineTools } from './tool-definition';

const INSTALLMENT_FIELDS = `
  id sequenceNumber dueDate amount principalAmount interestAmount
  chargesAmount status paidOn expenseId
`;

export const LOAN_TOOLS = defineTools([
  {
    name: 'list_loans',
    description:
      'Lista los créditos con su saldo de capital, intereses totales y la próxima cuota pendiente (la única que se puede pagar).',
    inputSchema: {},
    scopes: [ApiScope.LOANS_READ],
    document: `query {
      loans {
        id name lender currency principalAmount rate rateType monthlyRate
        installmentCount disbursedOn status outstandingPrincipal
        totalInterest totalCharges paymentAccountId
        nextInstallment { ${INSTALLMENT_FIELDS} }
      }
    }`,
    resultField: 'loans',
    readOnly: true,
  },
  {
    name: 'pay_loan_installment',
    description:
      'Paga una cuota de un crédito (solo la pendiente más antigua). Registra el gasto "<nombre> (n/N)" en la cuenta indicada o en la del crédito.',
    inputSchema: {
      installmentId: id('la cuota (nextInstallment.id de list_loans)'),
      accountId: id('la cuenta de la que sale el pago').optional(),
      paidOn: isoDate('Fecha del pago; por defecto hoy').optional(),
    },
    scopes: [ApiScope.LOANS_WRITE],
    document: `mutation ($input: PayLoanInstallmentInput!) {
      payLoanInstallment(input: $input) { ${INSTALLMENT_FIELDS} }
    }`,
    variables: asInput,
    resultField: 'payLoanInstallment',
    readOnly: false,
  },
]);
