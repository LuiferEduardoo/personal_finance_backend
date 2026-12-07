import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { TaxTag } from './entities/tax-tag.enum';
import { TaxTagRule } from './entities/tax-tag-rule.entity';
import { TaxTagRulesService } from './tax-tag-rules.service';

function setup(found: Partial<TaxTagRule> | null) {
  const repository = {
    findOne: jest.fn().mockResolvedValue(found),
    save: jest.fn((rule: unknown) => Promise.resolve(rule)),
    delete: jest.fn().mockResolvedValue({}),
    create: jest.fn((rule: unknown) => rule),
  };
  const service = new TaxTagRulesService(
    repository as unknown as Repository<TaxTagRule>,
  );
  return { service, repository };
}

describe('TaxTagRulesService', () => {
  it('global rules are read-only', async () => {
    const ctx = setup({ id: 'g1', userId: null });
    await expect(
      ctx.service.update('u1', 'g1', { priority: 5 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(ctx.service.remove('u1', 'g1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(ctx.repository.save).not.toHaveBeenCalled();
    expect(ctx.repository.delete).not.toHaveBeenCalled();
  });

  it("another user's rule is not found", async () => {
    const ctx = setup(null);
    await expect(ctx.service.remove('u1', 'x')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('updates an own rule', async () => {
    const ctx = setup({ id: 'r1', userId: 'u1', keyword: 'A', priority: 0 });
    const rule = await ctx.service.update('u1', 'r1', {
      keyword: ' Pago SOI ',
      priority: 10,
    });
    expect(rule).toMatchObject({ keyword: 'Pago SOI', priority: 10 });
  });

  it('rejects an empty keyword or an out-of-range priority', async () => {
    const ctx = setup(null);
    expect(() =>
      ctx.service.create('u1', { keyword: ' .. ', taxTag: TaxTag.AFC_AVC }),
    ).toThrow();
    expect(() =>
      ctx.service.create('u1', {
        keyword: 'AFC',
        taxTag: TaxTag.AFC_AVC,
        priority: 1.5,
      }),
    ).toThrow();
  });
});
