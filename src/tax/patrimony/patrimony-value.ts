// Kept free of imports: the item entity uses it.
export interface ValuedItem {
  kind?: string;
  autoValue: number | null;
  declaredValue: number | null;
}

// the user's declared figure wins over the computed one
export function effectiveValue(item: ValuedItem): number {
  return item.declaredValue ?? item.autoValue ?? 0;
}
