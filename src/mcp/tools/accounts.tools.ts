import { z } from 'zod';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { asInput, id, isoDate } from './common-schemas';
import { defineTools } from './tool-definition';

const TRANSFER_FIELDS = `
  id amount occurredOn note fromAccountId toAccountId
  fromAccount { id name }
  toAccount { id name }
`;

export const ACCOUNT_TOOLS = defineTools([
  {
    name: 'list_accounts',
    description:
      'Lista las cuentas (efectivo, banco, tarjetas...) con su saldo. En crédito, saldo negativo = deuda y availableCredit = cupo disponible.',
    inputSchema: {
      includeInactive: z.boolean().optional().describe('Por defecto false'),
    },
    scopes: [ApiScope.ACCOUNTS_READ],
    document: `query ($includeInactive: Boolean) {
      accounts(includeInactive: $includeInactive) {
        id name type currency balance openingBalance creditLimit
        availableCredit issuer lastFour statementDay dueDay isActive
      }
    }`,
    resultField: 'accounts',
    readOnly: true,
  },
  {
    name: 'list_account_transfers',
    description:
      'Lista las transferencias entre cuentas, opcionalmente de una sola cuenta.',
    inputSchema: { accountId: id('la cuenta').optional() },
    scopes: [ApiScope.ACCOUNTS_READ],
    document: `query ($accountId: ID) {
      accountTransfers(accountId: $accountId) { ${TRANSFER_FIELDS} }
    }`,
    resultField: 'accountTransfers',
    readOnly: true,
  },
  {
    name: 'transfer_between_accounts',
    description:
      'Transfiere dinero entre dos cuentas propias. Transferir a una tarjeta de crédito la paga.',
    inputSchema: {
      fromAccountId: id('la cuenta origen'),
      toAccountId: id('la cuenta destino'),
      amount: z.number().positive(),
      occurredOn: isoDate('Fecha; por defecto hoy').optional(),
      note: z.string().optional(),
    },
    scopes: [ApiScope.ACCOUNTS_WRITE],
    document: `mutation ($input: TransferInput!) {
      transferBetweenAccounts(input: $input) { ${TRANSFER_FIELDS} }
    }`,
    variables: asInput,
    resultField: 'transferBetweenAccounts',
    readOnly: false,
  },
]);
