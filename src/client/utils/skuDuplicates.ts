// src/client/utils/skuDuplicates.ts
// Lightweight client-side duplicate SKU candidate detector for Walk & Talk Radar Inventory

import type { InventoryItemDto } from '@shared/contracts';

export interface DuplicateSkuPair {
  source: InventoryItemDto;
  target: InventoryItemDto;
  reason: string;
}

function tokenizeSku(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

export function findPotentialDuplicateSkus(items: InventoryItemDto[]): DuplicateSkuPair[] {
  const pairs: DuplicateSkuPair[] = [];
  const usedIds = new Set<string>();

  for (let i = 0; i < items.length; i++) {
    const a = items[i]!;
    if (usedIds.has(a.id)) continue;
    const tokensA = tokenizeSku(a.canonicalName);
    if (tokensA.length === 0) continue;

    for (let j = i + 1; j < items.length; j++) {
      const b = items[j]!;
      if (usedIds.has(b.id)) continue;
      const tokensB = tokenizeSku(b.canonicalName);
      if (tokensB.length === 0) continue;

      const normA = a.normalizedKey.replace(/\s+/g, '');
      const normB = b.normalizedKey.replace(/\s+/g, '');

      const exactPrefix =
        normA.length >= 4 && normB.length >= 4 && (normA.startsWith(normB) || normB.startsWith(normA));
      const sharedTokens = tokensA.filter((t) => tokensB.includes(t));
      const strongOverlap =
        sharedTokens.length >= 1 &&
        sharedTokens.some((t) => t.length >= 4) &&
        (sharedTokens.length / Math.min(tokensA.length, tokensB.length)) >= 0.5;

      if (exactPrefix || strongOverlap) {
        // Prefer keeping the item with higher usageFrequency as target
        const [target, source] =
          a.usageFrequency >= b.usageFrequency ? [a, b] : [b, a];
        pairs.push({
          source,
          target,
          reason: sharedTokens.join(' '),
        });
        usedIds.add(a.id);
        usedIds.add(b.id);
        break;
      }
    }
  }
  return pairs;
}
