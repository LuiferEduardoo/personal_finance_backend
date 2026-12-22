import { z } from 'zod';

// piezas de esquema reutilizadas por varias herramientas

export const id = (what: string) => z.string().min(1).describe(`Id de ${what}`);

export const isoDate = (what: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD')
    .describe(`${what} (YYYY-MM-DD)`);

export const yearMonth = (what: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'Formato YYYY-MM')
    .describe(`${what} (YYYY-MM)`);

export const recurrence = z.enum([
  'ONCE',
  'DAILY',
  'WEEKLY',
  'BIWEEKLY',
  'MONTHLY',
  'BIMONTHLY',
  'QUARTERLY',
  'SEMIANNUAL',
  'ANNUAL',
]);

export const transactionsFilter = {
  accountId: id('la cuenta').optional(),
  categoryId: id('la categoría').optional(),
  from: isoDate('Desde, inclusive').optional(),
  to: isoDate('Hasta, inclusive').optional(),
};

// los argumentos de la herramienta se mandan como `input` de la mutation
export const asInput = (args: Record<string, unknown>) => ({ input: args });

// los argumentos de la herramienta se mandan como `filter` de la query
export const asFilter = (args: Record<string, unknown>) => ({ filter: args });
