import { Repository } from 'typeorm';
import { TaxYearConfig } from './entities/tax-year-config.entity';
import {
  fiscalFloor,
  parseUvtEnv,
  TaxYearConfigService,
} from './tax-year-config.service';

describe('parseUvtEnv', () => {
  it('reads every TAX_UVT_<YEAR> and skips invalid values', () => {
    expect(
      parseUvtEnv({
        TAX_UVT_2028: '55000.5',
        TAX_UVT_2027: ' 52000 ',
        TAX_UVT_2029: '',
        TAX_UVT_2030: 'abc',
        TAX_UVT_2031: '-1',
        TAX_UVT_27: '1',
        OTHER: '1',
      }),
    ).toEqual({
      settings: [
        { fiscalYear: 2027, uvt: 52000 },
        { fiscalYear: 2028, uvt: 55000.5 },
      ],
      invalid: ['TAX_UVT_2030', 'TAX_UVT_2031'],
    });
  });

  it('nothing configured -> nothing to apply', () => {
    expect(parseUvtEnv({})).toEqual({ settings: [], invalid: [] });
  });
});

describe('TaxYearConfigService', () => {
  function setup(min: unknown = null) {
    const builder = {
      insert: () => builder,
      into: () => builder,
      values: jest.fn(() => builder),
      orUpdate: jest.fn(() => builder),
      execute: jest.fn().mockResolvedValue({}),
      select: () => builder,
      getRawOne: jest.fn().mockResolvedValue({ min }),
    };
    const repository = { createQueryBuilder: () => builder };
    const service = new TaxYearConfigService(
      repository as unknown as Repository<TaxYearConfig>,
    );
    return { service, builder };
  }

  it('upserts only the uvt column of each configured year', async () => {
    const { service, builder } = setup();
    await service.applyUvtFromEnv({ TAX_UVT_2027: '52000' });
    expect(builder.values).toHaveBeenCalledWith({
      fiscalYear: 2027,
      uvt: 52000,
    });
    expect(builder.orUpdate).toHaveBeenCalledWith(['uvt'], ['fiscal_year']);
  });

  it('earliest fiscal year comes from the table', async () => {
    expect(await setup('2027').service.earliestFiscalYear()).toBe(2027);
    expect(await setup(null).service.earliestFiscalYear()).toBeNull();
  });

  it('the fiscal floor is Jan 1', () => {
    expect(fiscalFloor(2027)).toBe('2027-01-01');
  });
});
