import { normalizeDescription } from './bank-dedupe';
import { TaxTag } from './entities/tax-tag.enum';

export interface RuleLike {
  id: string;
  userId: string | null;
  keyword: string;
  taxTag: TaxTag;
  priority: number;
}

export interface RuleTarget {
  id: string;
  description: string;
  amount: number;
}

export interface PlannedTag {
  transactionId: string;
  taxTag: TaxTag;
  amount: number;
}

function matches(description: string, keyword: string): boolean {
  const normalizedKeyword = normalizeDescription(keyword);
  return (
    normalizedKeyword.length > 0 &&
    ` ${description} `.includes(` ${normalizedKeyword} `)
  );
}

// The winning rule for a description: keywords match as whole words ignoring
// case, accents and punctuation ("RTE.FTE" matches "RTE FTE", "SOI" does not
// match "SOINCO"). Ties are broken deterministically: higher priority, then
// the user's own rule over a global one, then the longer (more specific)
// keyword, then the id.
export function pickRule<R extends RuleLike>(
  description: string,
  rules: R[],
): R | null {
  const normalized = normalizeDescription(description);
  const candidates = rules.filter((rule) => matches(normalized, rule.keyword));
  if (candidates.length === 0) {
    return null;
  }
  return candidates.sort(
    (a, b) =>
      b.priority - a.priority ||
      Number(b.userId !== null) - Number(a.userId !== null) ||
      normalizeDescription(b.keyword).length -
        normalizeDescription(a.keyword).length ||
      a.id.localeCompare(b.id),
  )[0];
}

// One allocation for the full amount per matched movement. Movements with a
// manual tag are never touched: the caller passes their ids in `manual`.
export function planRuleTags(
  targets: RuleTarget[],
  rules: RuleLike[],
  manual: Set<string> = new Set(),
): PlannedTag[] {
  const planned: PlannedTag[] = [];
  for (const target of targets) {
    if (manual.has(target.id)) {
      continue;
    }
    const rule = pickRule(target.description, rules);
    if (rule) {
      planned.push({
        transactionId: target.id,
        taxTag: rule.taxTag,
        amount: target.amount,
      });
    }
  }
  return planned;
}
