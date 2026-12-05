// src/worker/ai/contextBuilder.ts
// Serializes active shop state into <=1,050-token compact pipe-delimited blocks

import { getCurrentIstDate, getIstDayOfWeekShort } from '@shared/istDate';
import type { ShopProfileDto } from '@shared/contracts';
import type { ShopPromptContext } from './interfaces';

interface PartyCtxRow {
  id: string;
  display_name: string;
  disambiguator_tag: string | null;
  receivable_paise: number;
}

interface JobCtxRow {
  id: string;
  job_code: string;
  customer_snapshot_name: string;
  subject_description: string;
  status: string;
  effective_total_paise: number;
  advance_paid_paise: number;
}

interface SkuCtxRow {
  id: string;
  canonical_name: string;
  unit_label: string;
  selling_price_paise: number;
}

interface LastTurnRow {
  id: string;
  detected_intent: string;
  gate_outcome: string;
  pending_draft_json: string | null;
  result_entity_type: string | null;
  result_entity_id: string | null;
  created_at_ms: number;
}

export async function buildCompactShopContext(params: {
  db: D1Database;
  shop: ShopProfileDto;
  focusedPartyId?: string | null;
  focusedJobCardId?: string | null;
  pendingClarificationTurnId?: string | null;
}): Promise<ShopPromptContext> {
  const { db, shop, focusedPartyId = null, focusedJobCardId = null, pendingClarificationTurnId = null } = params;
  const nowMs = Date.now();
  const todayIst = getCurrentIstDate(nowMs);
  const dow = getIstDayOfWeekShort(todayIst);

  const [partiesRes, jobsRes, skusRes, lastTurnRow, pendingStagingRow] = await Promise.all([
    db
      .prepare(
        `SELECT id, display_name, disambiguator_tag, receivable_paise
         FROM parties
         WHERE shop_id = ?1 AND is_archived = 0
         ORDER BY (id = ?2) DESC, last_activity_at_ms DESC
         LIMIT 40`
      )
      .bind(shop.id, focusedPartyId ?? '')
      .all<PartyCtxRow>(),
    db
      .prepare(
        `SELECT id, job_code, customer_snapshot_name, subject_description, status, effective_total_paise, advance_paid_paise
         FROM job_cards
         WHERE shop_id = ?1 AND status IN ('OPEN', 'IN_PROGRESS', 'READY')
         ORDER BY (id = ?2) DESC, updated_at_ms DESC
         LIMIT 15`
      )
      .bind(shop.id, focusedJobCardId ?? '')
      .all<JobCtxRow>(),
    db
      .prepare(
        `SELECT id, canonical_name, unit_label, selling_price_paise
         FROM inventory_items
         WHERE shop_id = ?1 AND is_archived = 0
         ORDER BY usage_frequency DESC
         LIMIT 50`
      )
      .bind(shop.id)
      .all<SkuCtxRow>(),
    pendingClarificationTurnId
      ? db
          .prepare(
            `SELECT id, detected_intent, gate_outcome, pending_draft_json, result_entity_type, result_entity_id, created_at_ms
             FROM voice_turns
             WHERE shop_id = ?1 AND id = ?2
             LIMIT 1`
          )
          .bind(shop.id, pendingClarificationTurnId)
          .first<LastTurnRow>()
      : db
          .prepare(
            `SELECT id, detected_intent, gate_outcome, pending_draft_json, result_entity_type, result_entity_id, created_at_ms
             FROM voice_turns
             WHERE shop_id = ?1
             ORDER BY created_at_ms DESC
             LIMIT 1`
          )
          .bind(shop.id)
          .first<LastTurnRow>(),
    db
      .prepare(
        `SELECT id FROM stock_in_staging
         WHERE shop_id = ?1 AND status = 'PENDING_VERIFY'
         ORDER BY created_at_ms DESC
         LIMIT 1`
      )
      .bind(shop.id)
      .first<{ id: string }>(),
  ]);

  const parties = partiesRes.results ?? [];
  const jobs = jobsRes.results ?? [];
  const skus = skusRes.results ?? [];

  const shopLine = `SHOP:${shop.shopName}|${shop.tradeCategory}|${shop.preferredLocale}|GST:${shop.gstEnabled ? 1 : 0}|NOW:${todayIst} ${dow}`;

  const partyBlock = parties
    .map((p) => {
      const lena = Math.round(p.receivable_paise / 100);
      return `[${p.id}|${p.display_name}|${p.disambiguator_tag ?? ''}|L:${lena}]`;
    })
    .join('');

  const jobBlock = jobs
    .map((j) => {
      const tot = Math.round(j.effective_total_paise / 100);
      const adv = Math.round(j.advance_paid_paise / 100);
      return `[${j.id}|${j.job_code}|${j.customer_snapshot_name}|${j.subject_description}|${j.status}|Tot:${tot}|Adv:${adv}]`;
    })
    .join('');

  const skuBlock = skus
    .map((s) => `[${s.id}|${s.canonical_name}|${s.unit_label}|${Math.round(s.selling_price_paise / 100)}]`)
    .join('');

  let lastTxLine = '';
  let pendingDraft: Record<string, unknown> | null = null;

  if (lastTurnRow) {
    const ageSec = Math.max(0, Math.round((nowMs - lastTurnRow.created_at_ms) / 1000));
    if (ageSec <= 300 && lastTurnRow.result_entity_id) {
      lastTxLine = `LAST_TX:${lastTurnRow.result_entity_id}|${lastTurnRow.result_entity_type ?? 'TX'}|${lastTurnRow.detected_intent}|${ageSec}s_ago`;
    }
    if (lastTurnRow.gate_outcome === 'CLARIFICATION_ASKED' && lastTurnRow.pending_draft_json) {
      try {
        pendingDraft = JSON.parse(lastTurnRow.pending_draft_json) as Record<string, unknown>;
      } catch {
        pendingDraft = null;
      }
    }
  }

  const lines = [
    shopLine,
    `P:${partyBlock || 'NONE'}`,
    `JC:${jobBlock || 'NONE'}`,
    `SKU:${skuBlock || 'NONE'}`,
  ];
  if (lastTxLine) lines.push(lastTxLine);
  if (pendingStagingRow?.id) lines.push(`PENDING_STOCK_IN:${pendingStagingRow.id}`);
  if (focusedPartyId) lines.push(`FOCUSED_PARTY:${focusedPartyId}`);
  if (focusedJobCardId) lines.push(`FOCUSED_JOB:${focusedJobCardId}`);
  if (pendingDraft) {
    lines.push(`PENDING_CLARIFY:${JSON.stringify(pendingDraft).slice(0, 400)}`);
  }

  // Cap total context strictly around ~3,800 chars (~950-1,050 tokens)
  const compactContextBlock = lines.join('\n').slice(0, 3900);

  const keyterms: string[] = [];
  for (const p of parties.slice(0, 25)) {
    keyterms.push(p.display_name);
    if (p.disambiguator_tag) keyterms.push(p.disambiguator_tag);
  }
  for (const s of skus.slice(0, 25)) {
    keyterms.push(s.canonical_name);
  }

  return {
    compactContextBlock,
    keyterms: Array.from(new Set(keyterms)).slice(0, 40),
    focusedPartyId,
    focusedJobCardId,
    lastVoiceTurn: lastTurnRow
      ? {
          id: lastTurnRow.id,
          intent: lastTurnRow.detected_intent,
          resultEntityType: lastTurnRow.result_entity_type,
          resultEntityId: lastTurnRow.result_entity_id,
          createdAtMs: lastTurnRow.created_at_ms,
        }
      : null,
    pendingClarificationDraft: pendingDraft,
    latestPendingStagingId: pendingStagingRow?.id ?? null,
  };
}
