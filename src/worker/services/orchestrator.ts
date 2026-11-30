import { getIstDayName, getTodayIstIso } from '../../shared/date';
import { getLocaleConfig, normalizeLocale } from '../../shared/languages';
import type {
  AiMode,
  ClarificationDTO,
  CustomerDTO,
  GeminiExtractedTurn,
  ShopDTO,
  SupportedLocale,
  TransactionDTO,
  TransactionType,
  VoiceTurnResponse,
} from '../../shared/types';
import {
  buildFallbackBillMessage,
  formatInr,
  hasValidWhatsAppPhone,
} from '../../shared/whatsapp';
import { getLedgerRepository, type LedgerRepository } from '../db';
import type { TransactionRow } from '../db/repository';
import { type Env, isLiveGeminiEnabled } from '../env';
import { matchCustomer, normalizeIndianName } from '../utils/fuzzy';
import { extractVoiceTurn, type GeminiTurnInput } from './gemini';
import { synthesizeSpeech } from './tts';

export interface OrchestrateTurnParams {
  shopId: string;
  input: GeminiTurnInput;
  pendingTurnId?: string | null;
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
}

async function attachSnapshotIfMemory(
  repo: LedgerRepository,
  shopId: string,
  response: VoiceTurnResponse,
): Promise<VoiceTurnResponse> {
  if (repo.storageMode === 'memory' && repo.exportSnapshot) {
    response.memorySnapshot = await repo.exportSnapshot(shopId);
  }
  return response;
}

async function resolveOrCreateCustomer(
  repo: LedgerRepository,
  shopId: string,
  extracted: GeminiExtractedTurn,
  customers: CustomerDTO[],
  allowCreate: boolean,
  hasPendingParent: boolean,
  nowMs: number,
): Promise<{
  customer: CustomerDTO | null;
  ambiguousCandidates: CustomerDTO[];
}> {
  if (extracted.customer_id) {
    const direct = customers.find((c) => c.id === extracted.customer_id);
    if (direct) {
      return { customer: direct, ambiguousCandidates: [] };
    }
  }

  const spokenName = extracted.customer_name?.trim() || '';
  if (!spokenName || spokenName.toLowerCase() === 'walk-in customer') {
    return { customer: null, ambiguousCandidates: [] };
  }

  const matched = matchCustomer(spokenName, customers);
  if (matched.exactMatch) {
    return { customer: matched.exactMatch, ambiguousCandidates: [] };
  }

  if (matched.ambiguousCandidates.length > 1) {
    if (hasPendingParent) {
      return {
        customer: matched.ambiguousCandidates[0],
        ambiguousCandidates: [],
      };
    }
    return {
      customer: null,
      ambiguousCandidates: matched.ambiguousCandidates,
    };
  }

  if (!allowCreate) {
    return { customer: null, ambiguousCandidates: [] };
  }

  const created = await repo.createCustomer({
    id: makeId('cust'),
    shopId,
    displayName: spokenName,
    normalizedName: normalizeIndianName(spokenName) || spokenName.toLowerCase(),
    aliases: [],
    phone: null,
    preferredLanguage: extracted.detected_language,
    createdAt: nowMs,
  });

  return { customer: created, ambiguousCandidates: [] };
}

function buildClarificationPrompt(
  extracted: GeminiExtractedTurn,
  ambiguousCandidates: CustomerDTO[],
): { question: string; options: Array<{ label: string; value: string }> } {
  if (ambiguousCandidates.length > 1) {
    const names = ambiguousCandidates.map((c) => c.displayName);
    const question =
      extracted.spoken_reply ||
      `Kaunse customer ka hisaab likhna hai — ${names.join(' ya ')}?`;
    return {
      question,
      options: names.map((name) => ({ label: name, value: name })),
    };
  }

  let options = extracted.clarification_options.map((opt) => ({
    label: opt,
    value: opt,
  }));

  if (options.length === 0) {
    if (!extracted.transaction_type && extracted.total_amount_inr) {
      options = [
        { label: 'Cash mila', value: 'Cash mila' },
        { label: 'UPI aaya', value: 'UPI aaya' },
        { label: 'Udhaar likho', value: 'Udhaar likho' },
      ];
    } else if (!extracted.total_amount_inr) {
      options = [
        { label: '₹100', value: '100 rupaye' },
        { label: '₹250', value: '250 rupaye' },
        { label: '₹500', value: '500 rupaye' },
      ];
    } else {
      options = [
        { label: 'Cash mila', value: 'Cash mila' },
        { label: 'Udhaar likho', value: 'Udhaar likho' },
      ];
    }
  }

  const question =
    extracted.spoken_reply ||
    (extracted.total_amount_inr && !extracted.transaction_type
      ? `${formatInr(extracted.total_amount_inr)} cash mila, UPI aaya, ya udhaar likhna hai?`
      : 'Amount aur cash ya udhaar clearly bataiye?');

  return { question, options };
}

async function buildClarificationTurnResponse(params: {
  env: Env;
  repo: LedgerRepository;
  shop: ShopDTO;
  turnId: string;
  parentTurnId: string | null;
  extracted: GeminiExtractedTurn;
  ambiguousCandidates: CustomerDTO[];
  todayIst: string;
  geminiMs: number;
  aiProvider: AiMode;
  demoNote: string | null;
  startedAt: number;
}): Promise<VoiceTurnResponse> {
  const {
    env,
    repo,
    shop,
    turnId,
    parentTurnId,
    extracted,
    ambiguousCandidates,
    todayIst,
    geminiMs,
    aiProvider,
    demoNote,
    startedAt,
  } = params;

  const { question, options } = buildClarificationPrompt(
    extracted,
    ambiguousCandidates,
  );
  const tts = await synthesizeSpeech(env, question, extracted.detected_language);
  const totalMs = Date.now() - startedAt;

  await repo.insertVoiceTurn({
    id: turnId,
    shop_id: shop.id,
    parent_turn_id: parentTurnId,
    transcript: extracted.transcript,
    detected_language: extracted.detected_language,
    intent: 'CLARIFY_NEEDED',
    confidence: extracted.confidence,
    noise_flag: 0,
    extracted_json: JSON.stringify(extracted),
    spoken_reply: question,
    state: 'AWAITING_CLARIFICATION',
    linked_tx_id: null,
    latency_ms: totalMs,
    created_at: Date.now(),
  });

  const clarification: ClarificationDTO = {
    pendingTurnId: turnId,
    question,
    quickChips: options,
  };

  const [updatedStats, reminders] = await Promise.all([
    repo.getShopStats(shop.id, todayIst),
    repo.getDueReminders(shop.id, shop, todayIst),
  ]);

  return attachSnapshotIfMemory(repo, shop.id, {
    turnId,
    state: 'AWAITING_CLARIFICATION',
    intent: 'CLARIFY_NEEDED',
    transcript: extracted.transcript,
    detectedLanguage: extracted.detected_language,
    confidence: extracted.confidence,
    spokenReply: question,
    ttsAudioBase64: tts.audioBase64,
    ttsMimeType: tts.mimeType,
    ttsProvider: tts.provider,
    aiProvider,
    demoNote,
    undoExpiresAt: null,
    affectedTransaction: null,
    clarification,
    reminders,
    updatedStats,
    openReminderSheet: false,
    debug: { geminiMs, ttsMs: tts.ttsMs, totalMs },
  });
}

export async function createNoiseRetryResponse(
  env: Env,
  shopId: string,
  localeInput: SupportedLocale = 'hi-IN',
  transcript = '',
  customReply?: string,
): Promise<VoiceTurnResponse> {
  const startedAt = Date.now();
  const repo = getLedgerRepository(env);
  await repo.ensureDemoShopSeeded(shopId);
  const shop = await repo.getShopById(shopId);
  if (!shop) {
    throw new Error(`Shop not found: ${shopId}`);
  }

  const locale = normalizeLocale(localeInput || shop.defaultLanguage);
  const spokenReply = customReply || getLocaleConfig(locale).noiseRetryText;
  const todayIst = getTodayIstIso();
  const turnId = makeId('turn');

  const tts = await synthesizeSpeech(env, spokenReply, locale);
  const totalMs = Date.now() - startedAt;

  await repo.insertVoiceTurn({
    id: turnId,
    shop_id: shop.id,
    parent_turn_id: null,
    transcript,
    detected_language: locale,
    intent: 'NOISE_RETRY',
    confidence: 0,
    noise_flag: 1,
    extracted_json: JSON.stringify({ is_too_noisy: true }),
    spoken_reply: spokenReply,
    state: 'NOISE_RETRY',
    linked_tx_id: null,
    latency_ms: totalMs,
    created_at: Date.now(),
  });

  const [updatedStats, reminders] = await Promise.all([
    repo.getShopStats(shop.id, todayIst),
    repo.getDueReminders(shop.id, shop, todayIst),
  ]);

  const aiProvider: AiMode = isLiveGeminiEnabled(env)
    ? 'gemini_live'
    : 'prototype_demo';

  return attachSnapshotIfMemory(repo, shop.id, {
    turnId,
    state: 'NOISE_RETRY',
    intent: 'NOISE_RETRY',
    transcript,
    detectedLanguage: locale,
    confidence: 0,
    spokenReply,
    ttsAudioBase64: tts.audioBase64,
    ttsMimeType: tts.mimeType,
    ttsProvider: tts.provider,
    aiProvider,
    demoNote:
      aiProvider === 'prototype_demo'
        ? 'Local Prototype Demo AI active (GEMINI_API_KEY not set)'
        : null,
    undoExpiresAt: null,
    affectedTransaction: null,
    clarification: null,
    reminders,
    updatedStats,
    openReminderSheet: false,
    debug: { geminiMs: 0, ttsMs: tts.ttsMs, totalMs },
  });
}

export async function orchestrateVoiceTurn(
  env: Env,
  params: OrchestrateTurnParams,
): Promise<VoiceTurnResponse> {
  const startedAt = Date.now();
  const nowMs = Date.now();
  const todayIst = getTodayIstIso(nowMs);
  const dayNameIst = getIstDayName(nowMs);
  const repo = getLedgerRepository(env);

  await repo.ensureDemoShopSeeded(params.shopId);
  const shop = await repo.getShopById(params.shopId);
  if (!shop) {
    throw new Error(`Shop not found: ${params.shopId}`);
  }

  const [stats, customers, dueReminders, lastActiveTx, pendingTurn] =
    await Promise.all([
      repo.getShopStats(shop.id, todayIst),
      repo.getCustomersWithPending(shop.id, 25),
      repo.getDueReminders(shop.id, shop, todayIst),
      repo.getLatestEditableTransaction(shop.id, nowMs, 15),
      params.pendingTurnId
        ? repo.getPendingVoiceTurn(shop.id, params.pendingTurnId)
        : Promise.resolve(null),
    ]);

  const { extracted, geminiMs, aiProvider, demoNote } = await extractVoiceTurn(
    env,
    {
      shop,
      todayIst,
      dayNameIst,
      stats,
      customers,
      dueReminders,
      lastActiveTx,
      pendingTurn,
    },
    params.input,
  );

  const turnId = makeId('turn');
  const parentTurnId = pendingTurn?.id ?? null;

  // 1. Noise gate
  if (extracted.is_too_noisy || extracted.intent === 'NOISE_RETRY') {
    const reply =
      extracted.spoken_reply ||
      getLocaleConfig(extracted.detected_language).noiseRetryText;
    const tts = await synthesizeSpeech(
      env,
      reply,
      extracted.detected_language,
    );
    const totalMs = Date.now() - startedAt;

    await repo.insertVoiceTurn({
      id: turnId,
      shop_id: shop.id,
      parent_turn_id: parentTurnId,
      transcript: extracted.transcript,
      detected_language: extracted.detected_language,
      intent: 'NOISE_RETRY',
      confidence: extracted.confidence,
      noise_flag: 1,
      extracted_json: JSON.stringify(extracted),
      spoken_reply: reply,
      state: 'NOISE_RETRY',
      linked_tx_id: null,
      latency_ms: totalMs,
      created_at: Date.now(),
    });

    return attachSnapshotIfMemory(repo, shop.id, {
      turnId,
      state: 'NOISE_RETRY',
      intent: 'NOISE_RETRY',
      transcript: extracted.transcript,
      detectedLanguage: extracted.detected_language,
      confidence: extracted.confidence,
      spokenReply: reply,
      ttsAudioBase64: tts.audioBase64,
      ttsMimeType: tts.mimeType,
      ttsProvider: tts.provider,
      aiProvider,
      demoNote,
      undoExpiresAt: null,
      affectedTransaction: null,
      clarification: null,
      reminders: dueReminders,
      updatedStats: stats,
      openReminderSheet: false,
      debug: { geminiMs, ttsMs: tts.ttsMs, totalMs },
    });
  }

  // 2. Confidence & completeness guardrail override for transactions
  const needsTransactionClarification =
    extracted.intent === 'CLARIFY_NEEDED' ||
    (extracted.intent === 'LOG_TRANSACTION' &&
      (!extracted.total_amount_inr ||
        extracted.total_amount_inr <= 0 ||
        !extracted.transaction_type ||
        extracted.confidence < 0.78));

  if (needsTransactionClarification) {
    return buildClarificationTurnResponse({
      env,
      repo,
      shop,
      turnId,
      parentTurnId,
      extracted,
      ambiguousCandidates: [],
      todayIst,
      geminiMs,
      aiProvider,
      demoNote,
      startedAt,
    });
  }

  // 3. Handle SETTLE_UDHAAR
  if (
    extracted.intent === 'SETTLE_UDHAAR' ||
    (extracted.intent === 'LOG_TRANSACTION' &&
      extracted.transaction_type === 'UDHAAR_SETTLED')
  ) {
    return handleSettleUdhaar({
      env,
      repo,
      shop,
      turnId,
      parentTurnId,
      extracted,
      customers,
      todayIst,
      geminiMs,
      aiProvider,
      demoNote,
      startedAt,
    });
  }

  // 4. LOG_TRANSACTION
  if (extracted.intent === 'LOG_TRANSACTION') {
    return handleLogTransaction({
      env,
      repo,
      shop,
      turnId,
      parentTurnId,
      extracted,
      customers,
      todayIst,
      geminiMs,
      aiProvider,
      demoNote,
      startedAt,
    });
  }

  // 5. CORRECT_LAST
  if (extracted.intent === 'CORRECT_LAST') {
    return handleCorrectLast({
      env,
      repo,
      shop,
      turnId,
      parentTurnId,
      extracted,
      customers,
      lastActiveTx,
      todayIst,
      geminiMs,
      aiProvider,
      demoNote,
      startedAt,
    });
  }

  // 6. UNDO_LAST
  if (extracted.intent === 'UNDO_LAST') {
    return handleUndoLast({
      env,
      repo,
      shop,
      turnId,
      parentTurnId,
      extracted,
      todayIst,
      geminiMs,
      aiProvider,
      demoNote,
      startedAt,
    });
  }

  // 7. LIST_DUE_REMINDERS
  if (extracted.intent === 'LIST_DUE_REMINDERS') {
    const reply =
      extracted.spoken_reply ||
      (dueReminders.length > 0
        ? `Aaj ${dueReminders.length} customer ka udhaar pending hai, list khol di hai.`
        : 'Abhi kisi ka udhaar due nahi hai.');
    const tts = await synthesizeSpeech(
      env,
      reply,
      extracted.detected_language,
    );
    const totalMs = Date.now() - startedAt;

    await repo.insertVoiceTurn({
      id: turnId,
      shop_id: shop.id,
      parent_turn_id: parentTurnId,
      transcript: extracted.transcript,
      detected_language: extracted.detected_language,
      intent: 'LIST_DUE_REMINDERS',
      confidence: extracted.confidence,
      noise_flag: 0,
      extracted_json: JSON.stringify(extracted),
      spoken_reply: reply,
      state: 'INFO_ONLY',
      linked_tx_id: null,
      latency_ms: totalMs,
      created_at: Date.now(),
    });

    return attachSnapshotIfMemory(repo, shop.id, {
      turnId,
      state: 'INFO_ONLY',
      intent: 'LIST_DUE_REMINDERS',
      transcript: extracted.transcript,
      detectedLanguage: extracted.detected_language,
      confidence: extracted.confidence,
      spokenReply: reply,
      ttsAudioBase64: tts.audioBase64,
      ttsMimeType: tts.mimeType,
      ttsProvider: tts.provider,
      aiProvider,
      demoNote,
      undoExpiresAt: null,
      affectedTransaction: null,
      clarification: null,
      reminders: dueReminders,
      updatedStats: stats,
      openReminderSheet: true,
      debug: { geminiMs, ttsMs: tts.ttsMs, totalMs },
    });
  }

  // 8. QUERY_SUMMARY
  const freshStats = await repo.getShopStats(shop.id, todayIst);
  const summaryFallback = `Aaj ${formatInr(freshStats.todayCash)} cash, ${formatInr(freshStats.todayUpi)} UPI aur ${formatInr(freshStats.todayNewUdhaar)} naya udhaar hai. Kul baaki ${formatInr(freshStats.totalPendingUdhaar)}.`;
  const reply = extracted.spoken_reply || summaryFallback;

  const tts = await synthesizeSpeech(env, reply, extracted.detected_language);
  const totalMs = Date.now() - startedAt;

  await repo.insertVoiceTurn({
    id: turnId,
    shop_id: shop.id,
    parent_turn_id: parentTurnId,
    transcript: extracted.transcript,
    detected_language: extracted.detected_language,
    intent: 'QUERY_SUMMARY',
    confidence: extracted.confidence,
    noise_flag: 0,
    extracted_json: JSON.stringify(extracted),
    spoken_reply: reply,
    state: 'INFO_ONLY',
    linked_tx_id: null,
    latency_ms: totalMs,
    created_at: Date.now(),
  });

  return attachSnapshotIfMemory(repo, shop.id, {
    turnId,
    state: 'INFO_ONLY',
    intent: 'QUERY_SUMMARY',
    transcript: extracted.transcript,
    detectedLanguage: extracted.detected_language,
    confidence: extracted.confidence,
    spokenReply: reply,
    ttsAudioBase64: tts.audioBase64,
    ttsMimeType: tts.mimeType,
    ttsProvider: tts.provider,
    aiProvider,
    demoNote,
    undoExpiresAt: null,
    affectedTransaction: null,
    clarification: null,
    reminders: dueReminders,
    updatedStats: freshStats,
    openReminderSheet: false,
    debug: { geminiMs, ttsMs: tts.ttsMs, totalMs },
  });
}

async function handleLogTransaction(params: {
  env: Env;
  repo: LedgerRepository;
  shop: ShopDTO;
  turnId: string;
  parentTurnId: string | null;
  extracted: GeminiExtractedTurn;
  customers: CustomerDTO[];
  todayIst: string;
  geminiMs: number;
  aiProvider: AiMode;
  demoNote: string | null;
  startedAt: number;
}): Promise<VoiceTurnResponse> {
  const {
    env,
    repo,
    shop,
    turnId,
    parentTurnId,
    extracted,
    customers,
    todayIst,
    geminiMs,
    aiProvider,
    demoNote,
    startedAt,
  } = params;

  const writeNow = Date.now();
  const { customer, ambiguousCandidates } = await resolveOrCreateCustomer(
    repo,
    shop.id,
    extracted,
    customers,
    true,
    Boolean(parentTurnId),
    writeNow,
  );

  if (ambiguousCandidates.length > 1) {
    return buildClarificationTurnResponse({
      env,
      repo,
      shop,
      turnId,
      parentTurnId,
      extracted,
      ambiguousCandidates,
      todayIst,
      geminiMs,
      aiProvider,
      demoNote,
      startedAt,
    });
  }

  const txType: TransactionType = extracted.transaction_type ?? 'SALE_CASH';
  const amount = Math.max(1, Math.round(extracted.total_amount_inr ?? 0));
  const customerName =
    customer?.displayName ?? extracted.customer_name ?? 'Walk-in Customer';
  const dueDate = txType === 'UDHAAR_GIVEN' ? extracted.due_date_iso : null;

  const hasCustomerPhone = hasValidWhatsAppPhone(customer?.phone);
  const whatsappText = hasCustomerPhone
    ? extracted.whatsapp_message && extracted.whatsapp_message.length > 10
      ? extracted.whatsapp_message
      : buildFallbackBillMessage({
          shopName: shop.name,
          upiId: shop.upiId,
          customerName,
          type: txType,
          totalAmount: amount,
          items: extracted.items,
          dueDate,
          locale: extracted.detected_language,
        })
    : '';

  const txId = makeId('tx');
  await repo.insertTransaction({
    id: txId,
    shop_id: shop.id,
    customer_id: customer?.id ?? null,
    customer_name_snapshot: customerName,
    type: txType,
    items_json: JSON.stringify(extracted.items),
    total_amount: amount,
    status: 'ACTIVE',
    due_date: dueDate,
    business_date: todayIst,
    detected_language: extracted.detected_language,
    whatsapp_text: whatsappText,
    source_turn_id: turnId,
    settled_by_tx_id: null,
    created_at: writeNow,
    updated_at: writeNow,
  });

  if (parentTurnId) {
    await repo.markVoiceTurnResolved(shop.id, parentTurnId);
  }

  const spokenReply =
    extracted.spoken_reply ||
    `${customerName} ka ${formatInr(amount)} likh diya hai.`;
  const tts = await synthesizeSpeech(
    env,
    spokenReply,
    extracted.detected_language,
  );
  const totalMs = Date.now() - startedAt;

  await repo.insertVoiceTurn({
    id: turnId,
    shop_id: shop.id,
    parent_turn_id: parentTurnId,
    transcript: extracted.transcript,
    detected_language: extracted.detected_language,
    intent: 'LOG_TRANSACTION',
    confidence: extracted.confidence,
    noise_flag: 0,
    extracted_json: JSON.stringify(extracted),
    spoken_reply: spokenReply,
    state: 'COMMITTED',
    linked_tx_id: txId,
    latency_ms: totalMs,
    created_at: Date.now(),
  });

  const [affectedTransaction, updatedStats, reminders, transactions, updatedCustomers] =
    await Promise.all([
      repo.getTransactionById(shop.id, txId, shop),
      repo.getShopStats(shop.id, todayIst),
      repo.getDueReminders(shop.id, shop, todayIst),
      repo.getRecentTransactions(shop.id, shop, 60),
      repo.getCustomersWithPending(shop.id, 25),
    ]);

  return attachSnapshotIfMemory(repo, shop.id, {
    turnId,
    state: 'COMMITTED',
    intent: 'LOG_TRANSACTION',
    transcript: extracted.transcript,
    detectedLanguage: extracted.detected_language,
    confidence: extracted.confidence,
    spokenReply,
    ttsAudioBase64: tts.audioBase64,
    ttsMimeType: tts.mimeType,
    ttsProvider: tts.provider,
    aiProvider,
    demoNote,
    undoExpiresAt: Date.now() + 10_000,
    affectedTransaction,
    transactions,
    customers: updatedCustomers,
    clarification: null,
    reminders,
    updatedStats,
    openReminderSheet: false,
    debug: { geminiMs, ttsMs: tts.ttsMs, totalMs },
  });
}

async function handleSettleUdhaar(params: {
  env: Env;
  repo: LedgerRepository;
  shop: ShopDTO;
  turnId: string;
  parentTurnId: string | null;
  extracted: GeminiExtractedTurn;
  customers: CustomerDTO[];
  todayIst: string;
  geminiMs: number;
  aiProvider: AiMode;
  demoNote: string | null;
  startedAt: number;
}): Promise<VoiceTurnResponse> {
  const {
    env,
    repo,
    shop,
    turnId,
    parentTurnId,
    extracted,
    customers,
    todayIst,
    geminiMs,
    aiProvider,
    demoNote,
    startedAt,
  } = params;

  const writeNow = Date.now();
  const { customer, ambiguousCandidates } = await resolveOrCreateCustomer(
    repo,
    shop.id,
    extracted,
    customers,
    true,
    Boolean(parentTurnId),
    writeNow,
  );

  if (ambiguousCandidates.length > 1) {
    return buildClarificationTurnResponse({
      env,
      repo,
      shop,
      turnId,
      parentTurnId,
      extracted,
      ambiguousCandidates,
      todayIst,
      geminiMs,
      aiProvider,
      demoNote,
      startedAt,
    });
  }

  const activeRows = customer
    ? await repo.getActiveUdhaarByCustomer(shop.id, customer.id)
    : [];

  let amount = extracted.total_amount_inr ?? 0;
  if ((!amount || amount <= 0) && activeRows.length > 0) {
    amount = activeRows.reduce((sum, r) => sum + r.total_amount, 0);
  }

  if (!amount || amount <= 0) {
    return buildClarificationTurnResponse({
      env,
      repo,
      shop,
      turnId,
      parentTurnId,
      extracted: {
        ...extracted,
        intent: 'CLARIFY_NEEDED',
      },
      ambiguousCandidates: [],
      todayIst,
      geminiMs,
      aiProvider,
      demoNote,
      startedAt,
    });
  }

  const settledTxId = makeId('tx');
  const toSettleIds: string[] = [];

  if (activeRows.length === 1 && amount >= activeRows[0].total_amount) {
    toSettleIds.push(activeRows[0].id);
  } else if (activeRows.length > 0) {
    let remaining = amount;
    const exactRow = activeRows.find((r) => r.total_amount === amount);
    if (exactRow) {
      toSettleIds.push(exactRow.id);
    } else {
      for (const row of activeRows) {
        if (row.total_amount <= remaining) {
          toSettleIds.push(row.id);
          remaining -= row.total_amount;
        }
      }
    }
  }

  const customerName =
    customer?.displayName ?? extracted.customer_name ?? 'Customer';
  const whatsappText = hasValidWhatsAppPhone(customer?.phone)
    ? extracted.whatsapp_message && extracted.whatsapp_message.length > 10
      ? extracted.whatsapp_message
      : buildFallbackBillMessage({
          shopName: shop.name,
          upiId: shop.upiId,
          customerName,
          type: 'UDHAAR_SETTLED',
          totalAmount: amount,
          items: extracted.items,
          dueDate: null,
          locale: extracted.detected_language,
        })
    : '';

  await repo.insertTransaction({
    id: settledTxId,
    shop_id: shop.id,
    customer_id: customer?.id ?? null,
    customer_name_snapshot: customerName,
    type: 'UDHAAR_SETTLED',
    items_json: JSON.stringify(extracted.items),
    total_amount: amount,
    status: 'ACTIVE',
    due_date: null,
    business_date: todayIst,
    detected_language: extracted.detected_language,
    whatsapp_text: whatsappText,
    source_turn_id: turnId,
    settled_by_tx_id: null,
    created_at: writeNow,
    updated_at: writeNow,
  });

  if (toSettleIds.length > 0) {
    await repo.markUdhaarsSettled(shop.id, toSettleIds, settledTxId, writeNow);
  }

  if (parentTurnId) {
    await repo.markVoiceTurnResolved(shop.id, parentTurnId);
  }

  const spokenReply =
    extracted.spoken_reply ||
    `${customerName} ka ${formatInr(amount)} udhaar jama kar diya.`;
  const tts = await synthesizeSpeech(
    env,
    spokenReply,
    extracted.detected_language,
  );
  const totalMs = Date.now() - startedAt;

  await repo.insertVoiceTurn({
    id: turnId,
    shop_id: shop.id,
    parent_turn_id: parentTurnId,
    transcript: extracted.transcript,
    detected_language: extracted.detected_language,
    intent: 'SETTLE_UDHAAR',
    confidence: extracted.confidence,
    noise_flag: 0,
    extracted_json: JSON.stringify(extracted),
    spoken_reply: spokenReply,
    state: 'COMMITTED',
    linked_tx_id: settledTxId,
    latency_ms: totalMs,
    created_at: Date.now(),
  });

  const [affectedTransaction, updatedStats, reminders, transactions, updatedCustomers] =
    await Promise.all([
      repo.getTransactionById(shop.id, settledTxId, shop),
      repo.getShopStats(shop.id, todayIst),
      repo.getDueReminders(shop.id, shop, todayIst),
      repo.getRecentTransactions(shop.id, shop, 60),
      repo.getCustomersWithPending(shop.id, 25),
    ]);

  return attachSnapshotIfMemory(repo, shop.id, {
    turnId,
    state: 'COMMITTED',
    intent: 'SETTLE_UDHAAR',
    transcript: extracted.transcript,
    detectedLanguage: extracted.detected_language,
    confidence: extracted.confidence,
    spokenReply,
    ttsAudioBase64: tts.audioBase64,
    ttsMimeType: tts.mimeType,
    ttsProvider: tts.provider,
    aiProvider,
    demoNote,
    undoExpiresAt: Date.now() + 10_000,
    affectedTransaction,
    transactions,
    customers: updatedCustomers,
    clarification: null,
    reminders,
    updatedStats,
    openReminderSheet: false,
    debug: { geminiMs, ttsMs: tts.ttsMs, totalMs },
  });
}

async function handleCorrectLast(params: {
  env: Env;
  repo: LedgerRepository;
  shop: ShopDTO;
  turnId: string;
  parentTurnId: string | null;
  extracted: GeminiExtractedTurn;
  customers: CustomerDTO[];
  lastActiveTx: TransactionRow | null;
  todayIst: string;
  geminiMs: number;
  aiProvider: AiMode;
  demoNote: string | null;
  startedAt: number;
}): Promise<VoiceTurnResponse> {
  const {
    env,
    repo,
    shop,
    turnId,
    parentTurnId,
    extracted,
    customers,
    lastActiveTx,
    todayIst,
    geminiMs,
    aiProvider,
    demoNote,
    startedAt,
  } = params;

  if (!lastActiveTx) {
    const reply = 'Abhi koi haal ki entry nahi mili badalne ke liye.';
    const tts = await synthesizeSpeech(
      env,
      reply,
      extracted.detected_language,
    );
    const totalMs = Date.now() - startedAt;
    const [updatedStats, reminders] = await Promise.all([
      repo.getShopStats(shop.id, todayIst),
      repo.getDueReminders(shop.id, shop, todayIst),
    ]);

    await repo.insertVoiceTurn({
      id: turnId,
      shop_id: shop.id,
      parent_turn_id: parentTurnId,
      transcript: extracted.transcript,
      detected_language: extracted.detected_language,
      intent: 'CORRECT_LAST',
      confidence: extracted.confidence,
      noise_flag: 0,
      extracted_json: JSON.stringify(extracted),
      spoken_reply: reply,
      state: 'INFO_ONLY',
      linked_tx_id: null,
      latency_ms: totalMs,
      created_at: Date.now(),
    });

    return attachSnapshotIfMemory(repo, shop.id, {
      turnId,
      state: 'INFO_ONLY',
      intent: 'CORRECT_LAST',
      transcript: extracted.transcript,
      detectedLanguage: extracted.detected_language,
      confidence: extracted.confidence,
      spokenReply: reply,
      ttsAudioBase64: tts.audioBase64,
      ttsMimeType: tts.mimeType,
      ttsProvider: tts.provider,
      aiProvider,
      demoNote,
      undoExpiresAt: null,
      affectedTransaction: null,
      clarification: null,
      reminders,
      updatedStats,
      openReminderSheet: false,
      debug: { geminiMs, ttsMs: tts.ttsMs, totalMs },
    });
  }

  const writeNow = Date.now();
  const patchSet = new Set(extracted.patch_fields);
  if (patchSet.size === 0) {
    if (extracted.total_amount_inr) patchSet.add('total_amount');
    if (extracted.customer_name) patchSet.add('customer_name');
    if (extracted.transaction_type) patchSet.add('transaction_type');
    if (extracted.due_date_iso) patchSet.add('due_date');
    if (extracted.items.length > 0) patchSet.add('items');
  }

  let customerId = lastActiveTx.customer_id;
  let customerName = lastActiveTx.customer_name_snapshot;
  let customerPhone = lastActiveTx.customer_phone ?? null;
  let txType = lastActiveTx.type;
  let totalAmount = lastActiveTx.total_amount;
  let dueDate = lastActiveTx.due_date;
  let items = (() => {
    try {
      return JSON.parse(lastActiveTx.items_json);
    } catch {
      return [];
    }
  })();

  if (
    patchSet.has('total_amount') &&
    extracted.total_amount_inr &&
    extracted.total_amount_inr > 0
  ) {
    totalAmount = Math.round(extracted.total_amount_inr);
  }

  if (patchSet.has('customer_name') && extracted.customer_name) {
    const resolved = await resolveOrCreateCustomer(
      repo,
      shop.id,
      extracted,
      customers,
      true,
      true,
      writeNow,
    );
    customerId = resolved.customer?.id ?? null;
    customerName = resolved.customer?.displayName ?? extracted.customer_name;
    customerPhone = resolved.customer?.phone ?? null;
  }

  if (patchSet.has('transaction_type') && extracted.transaction_type) {
    txType = extracted.transaction_type;
    if (txType !== 'UDHAAR_GIVEN') {
      dueDate = null;
    }
  }

  if (patchSet.has('due_date')) {
    dueDate = extracted.due_date_iso;
  }

  if (patchSet.has('items') && extracted.items.length > 0) {
    items = extracted.items;
  }

  const regeneratedWhatsapp = hasValidWhatsAppPhone(customerPhone)
    ? buildFallbackBillMessage({
        shopName: shop.name,
        upiId: shop.upiId,
        customerName,
        type: txType,
        totalAmount,
        items,
        dueDate,
        locale: normalizeLocale(lastActiveTx.detected_language),
      })
    : '';

  await repo.updateTransactionFields(shop.id, lastActiveTx.id, {
    customer_id: customerId,
    customer_name_snapshot: customerName,
    type: txType,
    items_json: JSON.stringify(items),
    total_amount: totalAmount,
    due_date: dueDate,
    whatsapp_text: regeneratedWhatsapp,
    updated_at: writeNow,
  });

  const spokenReply =
    extracted.spoken_reply ||
    `Theek hai, ${customerName} ki entry ${formatInr(totalAmount)} kar di.`;
  const tts = await synthesizeSpeech(
    env,
    spokenReply,
    extracted.detected_language,
  );
  const totalMs = Date.now() - startedAt;

  await repo.insertVoiceTurn({
    id: turnId,
    shop_id: shop.id,
    parent_turn_id: parentTurnId,
    transcript: extracted.transcript,
    detected_language: extracted.detected_language,
    intent: 'CORRECT_LAST',
    confidence: extracted.confidence,
    noise_flag: 0,
    extracted_json: JSON.stringify(extracted),
    spoken_reply: spokenReply,
    state: 'COMMITTED',
    linked_tx_id: lastActiveTx.id,
    latency_ms: totalMs,
    created_at: Date.now(),
  });

  const [affectedTransaction, updatedStats, reminders, transactions, updatedCustomers] =
    await Promise.all([
      repo.getTransactionById(shop.id, lastActiveTx.id, shop),
      repo.getShopStats(shop.id, todayIst),
      repo.getDueReminders(shop.id, shop, todayIst),
      repo.getRecentTransactions(shop.id, shop, 60),
      repo.getCustomersWithPending(shop.id, 25),
    ]);

  return attachSnapshotIfMemory(repo, shop.id, {
    turnId,
    state: 'COMMITTED',
    intent: 'CORRECT_LAST',
    transcript: extracted.transcript,
    detectedLanguage: extracted.detected_language,
    confidence: extracted.confidence,
    spokenReply,
    ttsAudioBase64: tts.audioBase64,
    ttsMimeType: tts.mimeType,
    ttsProvider: tts.provider,
    aiProvider,
    demoNote,
    undoExpiresAt: Date.now() + 10_000,
    affectedTransaction,
    transactions,
    customers: updatedCustomers,
    clarification: null,
    reminders,
    updatedStats,
    openReminderSheet: false,
    debug: { geminiMs, ttsMs: tts.ttsMs, totalMs },
  });
}

async function handleUndoLast(params: {
  env: Env;
  repo: LedgerRepository;
  shop: ShopDTO;
  turnId: string;
  parentTurnId: string | null;
  extracted: GeminiExtractedTurn;
  todayIst: string;
  geminiMs: number;
  aiProvider: AiMode;
  demoNote: string | null;
  startedAt: number;
}): Promise<VoiceTurnResponse> {
  const {
    env,
    repo,
    shop,
    turnId,
    parentTurnId,
    extracted,
    todayIst,
    geminiMs,
    aiProvider,
    demoNote,
    startedAt,
  } = params;

  const latest = await repo.getLatestUndoableTransaction(shop.id);
  let affectedTransaction: TransactionDTO | null = null;
  let spokenReply = extracted.spoken_reply;

  if (latest) {
    await repo.undoTransactionInDb(shop.id, latest.id, Date.now());
    affectedTransaction = await repo.getTransactionById(shop.id, latest.id, shop);
    if (!spokenReply) {
      spokenReply = `${latest.customer_name_snapshot} ki ${formatInr(latest.total_amount)} wali entry hata di.`;
    }
  } else if (!spokenReply) {
    spokenReply = 'Hataane ke liye koi active entry nahi mili.';
  }

  const tts = await synthesizeSpeech(
    env,
    spokenReply,
    extracted.detected_language,
  );
  const totalMs = Date.now() - startedAt;

  await repo.insertVoiceTurn({
    id: turnId,
    shop_id: shop.id,
    parent_turn_id: parentTurnId,
    transcript: extracted.transcript,
    detected_language: extracted.detected_language,
    intent: 'UNDO_LAST',
    confidence: extracted.confidence,
    noise_flag: 0,
    extracted_json: JSON.stringify(extracted),
    spoken_reply: spokenReply,
    state: latest ? 'COMMITTED' : 'INFO_ONLY',
    linked_tx_id: latest?.id ?? null,
    latency_ms: totalMs,
    created_at: Date.now(),
  });

  const [updatedStats, reminders, transactions, updatedCustomers] = await Promise.all([
    repo.getShopStats(shop.id, todayIst),
    repo.getDueReminders(shop.id, shop, todayIst),
    repo.getRecentTransactions(shop.id, shop, 60),
    repo.getCustomersWithPending(shop.id, 25),
  ]);

  return attachSnapshotIfMemory(repo, shop.id, {
    turnId,
    state: latest ? 'COMMITTED' : 'INFO_ONLY',
    intent: 'UNDO_LAST',
    transcript: extracted.transcript,
    detectedLanguage: extracted.detected_language,
    confidence: extracted.confidence,
    spokenReply,
    ttsAudioBase64: tts.audioBase64,
    ttsMimeType: tts.mimeType,
    ttsProvider: tts.provider,
    aiProvider,
    demoNote,
    undoExpiresAt: null,
    affectedTransaction,
    transactions,
    customers: updatedCustomers,
    clarification: null,
    reminders,
    updatedStats,
    openReminderSheet: false,
    debug: { geminiMs, ttsMs: tts.ttsMs, totalMs },
  });
}
