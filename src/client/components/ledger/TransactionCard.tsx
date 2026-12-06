// src/client/components/ledger/TransactionCard.tsx
import React, { useState } from 'react';
import { Image as ImageIcon, MessageCircle, Pencil, Phone, Printer, QrCode, Share2 } from 'lucide-react';
import type {
  OptimisticQuickSwitchOption,
  ShopProfileDto,
  TransactionCardDto,
} from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { formatIstTimeLabel } from '@shared/istDate';
import { buildUpiUri, buildWhatsAppBillMessage } from '@shared/whatsappTemplates';
import { generateDigitalParchiPngBlob } from '../../adapters/output/parchiImageBuilder';
import { usePlatform } from '../../adapters/PlatformProvider';
import { appStore, type EntityQuickSwitchWindow } from '../../state/appStore';
import { QuickSwitchStrip } from '../voice/QuickSwitchStrip';
import { UndoCountdownBar } from '../voice/UndoCountdownBar';

interface Props {
  tx: TransactionCardDto;
  shop: ShopProfileDto;
  partyPhoneE164?: string | null;
  onEditTx: (tx: TransactionCardDto) => void;
  onAddMobile?: (tx: TransactionCardDto) => void;
  onViewProof?: (photoUrl: string) => void;
  undoRemainingMs?: number;
  undoTotalMs?: number;
  onUndoTx?: () => void;
  quickSwitchWindow?: EntityQuickSwitchWindow;
  quickSwitchRemainingMs?: number;
  onSelectQuickSwitch?: (option: OptimisticQuickSwitchOption) => void;
}

function getInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  return (parts[0] || 'BK').slice(0, 2).toUpperCase();
}

export const TransactionCard: React.FC<Props> = ({
  tx,
  shop,
  partyPhoneE164,
  onEditTx,
  onAddMobile,
  onViewProof,
  undoRemainingMs,
  undoTotalMs,
  onUndoTx,
  quickSwitchWindow,
  quickSwitchRemainingMs,
  onSelectQuickSwitch,
}) => {
  const { shareBridge, printBridge } = usePlatform();
  const [sharingCard, setSharingCard] = useState(false);
  const hasPhone = Boolean(partyPhoneE164 && partyPhoneE164.replace(/\D/g, '').length >= 10);

  const unpaidAmount = tx.udhaarBalancePaise > 0 ? tx.udhaarBalancePaise : tx.totalAmountPaise;
  const upiUri = shop.upiVpa
    ? buildUpiUri({
        upiVpa: shop.upiVpa,
        payeeName: shop.upiPayeeName || shop.shopName,
        amountPaise: unpaidAmount,
        note: tx.invoiceNumber ?? tx.itemsSummary,
      })
    : undefined;

  const handleWhatsApp = () => {
    const msg = buildWhatsAppBillMessage({
      locale: shop.preferredLocale,
      shopName: shop.shopName,
      partyName: tx.partyName,
      invoiceNumber: tx.invoiceNumber,
      itemsSummary: tx.itemsSummary,
      totalPaise: tx.totalAmountPaise,
      paidPaise: tx.cashPaidPaise + tx.upiPaidPaise + tx.advanceAdjustedPaise,
      udhaarBalancePaise: tx.udhaarBalancePaise,
      upiUri,
    });
    void shareBridge.openWhatsApp(partyPhoneE164, msg);
  };

  const handleShareDigitalParchiCard = async () => {
    if (sharingCard) return;
    setSharingCard(true);
    try {
      const blob = await generateDigitalParchiPngBlob({ tx, shop, upiUri });
      const fileName = `${(tx.invoiceNumber || 'parchi').replace(/[^a-zA-Z0-9-_]/g, '_')}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });
      const shareData: ShareData = {
        title: `${shop.shopName} — Digital Parchi`,
        text: `${tx.partyName || 'Bill'} • ${formatInr(tx.totalAmountPaise)}`,
        files: [file],
      };
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare(shareData) &&
        typeof navigator.share === 'function'
      ) {
        await navigator.share(shareData);
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      appStore.showToast('EMERALD', 'Digital Parchi QR card download ho gaya!');
    } catch {
      appStore.showToast('AMBER', 'Bill Card share nahi ho paaya — WhatsApp text try karein.');
    } finally {
      setSharingCard(false);
    }
  };

  const handleOpenQr = () => {
    if (!upiUri) {
      appStore.showToast('AMBER', 'Settings mein Shop UPI ID set karein.');
      return;
    }
    appStore.setState({
      activeQrModalUri: {
        upiUri,
        amountPaise: unpaidAmount,
        label: tx.partyName || tx.invoiceNumber || 'UPI Payment',
      },
    });
  };

  const handlePrint = () => {
    void printBridge.printReceipt({
      shopName: shop.shopName,
      shopPhone: shop.phoneE164,
      gstin: shop.gstEnabled ? shop.gstin : null,
      invoiceNumber: tx.invoiceNumber,
      businessDateIst: tx.businessDateIst,
      partyName: tx.partyName,
      items:
        tx.items && tx.items.length > 0
          ? tx.items.map((it) => ({
              itemName: it.itemName,
              qtyMilli: it.qtyMilli,
              unitLabel: it.unitLabel,
              unitPricePaise: it.unitPricePaise,
              lineTotalPaise: it.lineTotalPaise,
            }))
          : [
              {
                itemName: tx.itemsSummary,
                qtyMilli: 1000,
                unitLabel: 'pcs',
                unitPricePaise: tx.totalAmountPaise,
                lineTotalPaise: tx.totalAmountPaise,
              },
            ],
      subtotalPaise: tx.subtotalPaise,
      cgstPaise: tx.cgstPaise,
      sgstPaise: tx.sgstPaise,
      igstPaise: tx.igstPaise,
      totalAmountPaise: tx.totalAmountPaise,
      cashPaidPaise: tx.cashPaidPaise,
      upiPaidPaise: tx.upiPaidPaise,
      udhaarBalancePaise: tx.udhaarBalancePaise,
      upiUri,
      paperFormat: '80MM',
    });
  };

  const showUndo = typeof undoRemainingMs === 'number' && undoRemainingMs > 0 && Boolean(onUndoTx);
  const displayName =
    tx.partyName || (tx.txType === 'SUPPLIER_PURCHASE' ? 'Supplier Bill' : 'Walk-in Cash');
  const isPureUdhaar = tx.udhaarBalancePaise > 0 && tx.cashPaidPaise + tx.upiPaidPaise === 0;
  const sourceLabel =
    tx.sourceChannel === 'VOICE'
      ? 'Voice'
      : tx.sourceChannel === 'PHOTO_PLUS_BOLO' || tx.sourceChannel === 'SNAP_TO_KHATA'
        ? 'AR Parchi'
        : tx.sourceChannel === 'JOB_CARD'
          ? 'Job Card'
          : 'Manual';

  return (
    <article
      className={`frosted-alabaster rounded-[24px] p-3.5 space-y-2.5 transition-colors ${
        showUndo ? 'border-2 border-[#059669]' : 'border border-[#DCE4F0]'
      }`}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`w-9 h-9 rounded-full flex items-center justify-center font-display text-xs font-bold shrink-0 ${
              isPureUdhaar
                ? 'bg-[#FEF3C7] text-[#78350F]'
                : 'bg-[#D1FAE5] text-[#064E3B]'
            }`}
          >
            {getInitials(displayName)}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="font-display text-[17px] font-bold text-[#0F172A] truncate leading-tight">
                {displayName}
              </h3>
              {tx.invoiceNumber && (
                <span className="font-mono-telemetry text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-[#E8EEF7] text-[#475569]">
                  {tx.invoiceNumber}
                </span>
              )}
            </div>
            <span className="font-mono-telemetry text-[11px] font-bold text-[#047857]">
              {sourceLabel} • {formatIstTimeLabel(tx.createdAtMs)}
            </span>
          </div>
        </div>

        <p className="font-display text-[22px] font-bold text-[#0F172A] tabular-inr leading-none shrink-0">
          {formatInr(tx.totalAmountPaise)}
        </p>
      </header>

      <p className="text-[13px] font-medium text-[#475569] truncate">{tx.itemsSummary}</p>

      {/* Tri-State WCAG-AAA Semantic Payment Badges */}
      <div className="flex flex-wrap items-center gap-1.5">
        {tx.cashPaidPaise > 0 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[11px] font-bold tabular-inr">
            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
            <span>{formatInr(tx.cashPaidPaise)} Cash Paid</span>
          </span>
        )}
        {tx.upiPaidPaise > 0 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[11px] font-bold tabular-inr">
            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
            <span>{formatInr(tx.upiPaidPaise)} UPI Paid</span>
          </span>
        )}
        {tx.advanceAdjustedPaise > 0 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#D1FAE5] text-[#064E3B] text-[11px] font-bold tabular-inr">
            <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
            <span>{formatInr(tx.advanceAdjustedPaise)} Adv</span>
          </span>
        )}
        {tx.udhaarBalancePaise > 0 && (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#78350F] text-[11px] font-bold tabular-inr">
            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
            <span>{formatInr(tx.udhaarBalancePaise)} Udhaar</span>
          </span>
        )}
      </div>

      {/* Primary Action Pills + Micro Tools */}
      <footer className="pt-1 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          {hasPhone ? (
            <button
              type="button"
              onClick={handleWhatsApp}
              className="min-h-[40px] px-3 rounded-full bg-[#047857] text-white text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#00F5A0]" />
              <span>WhatsApp Bill</span>
            </button>
          ) : onAddMobile ? (
            <button
              type="button"
              onClick={() => onAddMobile(tx)}
              className="min-h-[40px] px-3 rounded-full bg-[#FEF3C7] border border-[#F59E0B]/50 text-[#78350F] text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>+ Mobile No.</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleWhatsApp}
              className="min-h-[40px] px-3 rounded-full bg-[#047857] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#00F5A0]" />
              <span>WhatsApp Bill</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenQr}
            className="min-h-[40px] px-3 rounded-full bg-[#E8EEF7] border border-[#DCE4F0] text-[#0F172A] text-xs font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5 text-[#047857]" />
            <span className="tabular-inr">{formatInr(unpaidAmount)} QR Pass</span>
          </button>
        </div>

        <div className="flex items-center justify-between pt-1 border-t border-[#DCE4F0]/80 text-[11px] font-bold text-[#475569]">
          <div className="flex items-center gap-2">
            {tx.proofPhotoUrl && (
              <button
                type="button"
                onClick={() => onViewProof?.(tx.proofPhotoUrl!)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E8EEF7] text-[#0F172A] cursor-pointer"
              >
                <ImageIcon className="w-3 h-3 text-[#047857]" />
                <span>Parchi</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E8EEF7] text-[#0F172A] cursor-pointer"
            >
              <Printer className="w-3 h-3 text-[#047857]" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShareDigitalParchiCard()}
              disabled={sharingCard}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E8EEF7] text-[#0F172A] cursor-pointer disabled:opacity-60"
            >
              <Share2 className="w-3 h-3 text-[#047857]" />
              <span>{sharingCard ? 'Making...' : 'Bill Card'}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onEditTx(tx)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[#475569] hover:text-[#0F172A] cursor-pointer"
          >
            <Pencil className="w-3 h-3" />
            <span>Edit</span>
          </button>
        </div>
      </footer>

      {quickSwitchWindow &&
        typeof quickSwitchRemainingMs === 'number' &&
        quickSwitchRemainingMs > 0 &&
        onSelectQuickSwitch && (
          <QuickSwitchStrip
            quickSwitch={quickSwitchWindow}
            remainingMs={quickSwitchRemainingMs}
            onSelect={onSelectQuickSwitch}
          />
        )}

      {showUndo && onUndoTx && (
        <UndoCountdownBar
          compact
          label={tx.partyName || 'Bill'}
          remainingMs={undoRemainingMs!}
          totalMs={undoTotalMs ?? 10_000}
          onUndo={onUndoTx}
          onEdit={() => onEditTx(tx)}
        />
      )}
    </article>
  );
};
