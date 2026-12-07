import { BadRequestException } from '@nestjs/common';
import { toCents } from './amounts';
import { TaxTag } from './entities/tax-tag.enum';

export interface AllocationLike {
  taxTag: TaxTag;
  amount: number;
}

// Manual allocations must add up EXACTLY (to the cent) to the movement's
// amount, with positive amounts and one allocation per tag. An empty list
// clears the tags.
export function validateAllocations(
  transactionAmount: number,
  allocations: AllocationLike[],
): void {
  if (allocations.length === 0) {
    return;
  }
  const tags = new Set<TaxTag>();
  let total = 0;
  for (const allocation of allocations) {
    if (!(allocation.amount > 0) || !Number.isFinite(allocation.amount)) {
      throw new BadRequestException('Every allocation must be positive');
    }
    if (tags.has(allocation.taxTag)) {
      throw new BadRequestException(
        `Tag ${allocation.taxTag} appears more than once`,
      );
    }
    tags.add(allocation.taxTag);
    total += toCents(allocation.amount);
  }
  if (total !== toCents(transactionAmount)) {
    throw new BadRequestException(
      `Allocations add up to ${total / 100} but the movement is ${transactionAmount}`,
    );
  }
}
