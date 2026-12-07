import { TaxTag } from './entities/tax-tag.enum';
import { RuleLike, pickRule, planRuleTags } from './tax-tag-rules';

const globals: RuleLike[] = [
  {
    id: 'g1',
    userId: null,
    keyword: 'GMF',
    taxTag: TaxTag.GMF_4X1000,
    priority: 100,
  },
  {
    id: 'g2',
    userId: null,
    keyword: 'RTE FTE',
    taxTag: TaxTag.RETENCION_FUENTE,
    priority: 90,
  },
  {
    id: 'g3',
    userId: null,
    keyword: 'RENDIMIENTOS',
    taxTag: TaxTag.RENDIMIENTOS_FINANCIEROS,
    priority: 80,
  },
  {
    id: 'g4',
    userId: null,
    keyword: 'SOI',
    taxTag: TaxTag.PILA_SALUD,
    priority: 70,
  },
  {
    id: 'g5',
    userId: null,
    keyword: 'APORTES EN LINEA',
    taxTag: TaxTag.PILA_SALUD,
    priority: 70,
  },
];

describe('pickRule', () => {
  it('matches whole words ignoring case, accents and punctuation', () => {
    expect(pickRule('Cobro gmf 4x1000', globals)?.id).toBe('g1');
    expect(pickRule('RTE.FTE. RENDIMIENTOS', globals)?.id).toBe('g2');
    expect(pickRule('PAGO APORTES EN LÍNEA', globals)?.id).toBe('g5');
    expect(pickRule('COMPRA SOINCO', globals)).toBeNull();
  });

  it('the highest priority wins', () => {
    // both RTE FTE (90) and RENDIMIENTOS (80) match
    expect(pickRule('RENDIMIENTOS RTE FTE', globals)?.taxTag).toBe(
      TaxTag.RETENCION_FUENTE,
    );
  });

  it('on equal priority the user rule beats the global one', () => {
    const own: RuleLike = {
      id: 'u1',
      userId: 'user-1',
      keyword: 'SOI',
      taxTag: TaxTag.PILA_PENSION,
      priority: 70,
    };
    expect(pickRule('PAGO SOI', [...globals, own])?.id).toBe('u1');
  });

  it('a higher-priority user rule overrides a global', () => {
    const own: RuleLike = {
      id: 'u2',
      userId: 'user-1',
      keyword: 'RENDIMIENTOS',
      taxTag: TaxTag.AFC_AVC,
      priority: 200,
    };
    expect(pickRule('RENDIMIENTOS RTE FTE', [...globals, own])?.id).toBe('u2');
  });

  it('is independent of the input order', () => {
    const reversed = [...globals].reverse();
    expect(pickRule('RENDIMIENTOS RTE FTE', reversed)?.id).toBe('g2');
  });
});

describe('planRuleTags', () => {
  const targets = [
    { id: 't1', description: 'GMF 4X1000', amount: 400 },
    { id: 't2', description: 'COMPRA EXITO', amount: 50000 },
    { id: 't3', description: 'PAGO PILA SOI', amount: 300000 },
  ];

  it('tags the full amount with one allocation per matched movement', () => {
    expect(planRuleTags(targets, globals)).toEqual([
      { transactionId: 't1', taxTag: TaxTag.GMF_4X1000, amount: 400 },
      { transactionId: 't3', taxTag: TaxTag.PILA_SALUD, amount: 300000 },
    ]);
  });

  it('never touches movements with manual tags', () => {
    const planned = planRuleTags(targets, globals, new Set(['t3']));
    expect(planned.map((tag) => tag.transactionId)).toEqual(['t1']);
  });
});
