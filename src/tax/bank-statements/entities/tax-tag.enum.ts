import { registerEnumType } from '@nestjs/graphql';

// Fiscal meaning of (part of) a bank movement for the income tax return.
export enum TaxTag {
  GMF_4X1000 = 'gmf_4x1000',
  PILA_SALUD = 'pila_salud',
  PILA_PENSION = 'pila_pension',
  PILA_FSP = 'pila_fsp',
  PENSION_VOLUNTARIA = 'pension_voluntaria',
  AFC_AVC = 'afc_avc',
  INTERESES_VIVIENDA = 'intereses_vivienda',
  MEDICINA_PREPAGADA = 'medicina_prepagada',
  INTERESES_ICETEX = 'intereses_icetex',
  DONACIONES = 'donaciones',
  RENDIMIENTOS_FINANCIEROS = 'rendimientos_financieros',
  RETENCION_FUENTE = 'retencion_fuente',
}

export enum TaxTagSource {
  RULE = 'rule',
  MANUAL = 'manual',
}

registerEnumType(TaxTag, { name: 'TaxTag' });
registerEnumType(TaxTagSource, { name: 'TaxTagSource' });
