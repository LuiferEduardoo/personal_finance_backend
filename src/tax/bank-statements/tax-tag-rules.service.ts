import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { normalizeDescription } from './bank-dedupe';
import {
  CreateTaxTagRuleInput,
  UpdateTaxTagRuleInput,
} from './dto/tax-tag-rule.input';
import { TaxTagRule } from './entities/tax-tag-rule.entity';

const MAX_KEYWORD = 100;
const MAX_PRIORITY = 1000;

// CRUD of the keyword rules. Users see their own rules and the global
// defaults, but can only change their own: globals are read-only (a user rule
// with a higher priority overrides one).
@Injectable()
export class TaxTagRulesService {
  constructor(
    @InjectRepository(TaxTagRule)
    private readonly rulesRepository: Repository<TaxTagRule>,
  ) {}

  findAll(userId: string): Promise<TaxTagRule[]> {
    return this.rulesRepository.find({
      where: [{ userId }, { userId: IsNull() }],
      order: { priority: 'DESC', keyword: 'ASC' },
    });
  }

  create(userId: string, input: CreateTaxTagRuleInput): Promise<TaxTagRule> {
    return this.rulesRepository.save(
      this.rulesRepository.create({
        userId,
        keyword: validKeyword(input.keyword),
        taxTag: input.taxTag,
        priority: validPriority(input.priority ?? 0),
      }),
    );
  }

  async update(
    userId: string,
    id: string,
    input: UpdateTaxTagRuleInput,
  ): Promise<TaxTagRule> {
    const rule = await this.findOwn(userId, id);
    if (input.keyword != null) {
      rule.keyword = validKeyword(input.keyword);
    }
    if (input.taxTag != null) {
      rule.taxTag = input.taxTag;
    }
    if (input.priority != null) {
      rule.priority = validPriority(input.priority);
    }
    return this.rulesRepository.save(rule);
  }

  async remove(userId: string, id: string): Promise<boolean> {
    const rule = await this.findOwn(userId, id);
    await this.rulesRepository.delete({ id: rule.id, userId });
    return true;
  }

  private async findOwn(userId: string, id: string): Promise<TaxTagRule> {
    const rule = await this.rulesRepository.findOne({
      where: [
        { id, userId },
        { id, userId: IsNull() },
      ],
    });
    if (!rule) {
      throw new NotFoundException(`Tax tag rule ${id} not found`);
    }
    if (rule.userId === null) {
      throw new ForbiddenException('Global tax tag rules are read-only');
    }
    return rule;
  }
}

function validKeyword(keyword: string): string {
  const trimmed = (keyword ?? '').trim();
  if (!normalizeDescription(trimmed) || trimmed.length > MAX_KEYWORD) {
    throw new BadRequestException(
      `The keyword needs letters or digits and at most ${MAX_KEYWORD} characters`,
    );
  }
  return trimmed;
}

function validPriority(priority: number): number {
  if (!Number.isInteger(priority) || Math.abs(priority) > MAX_PRIORITY) {
    throw new BadRequestException(
      `priority must be an integer between -${MAX_PRIORITY} and ${MAX_PRIORITY}`,
    );
  }
  return priority;
}
