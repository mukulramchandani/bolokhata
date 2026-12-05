// src/client/components/ledger/TransactionCard.tsx
import React from 'react';
import { MessageCircle, QrCode, Printer, Pencil, Image as ImageIcon, Phone } from 'lucide-react';
import type { ShopProfileDto, TransactionCardDto } from '@shared/contracts';
import { formatInr } from '@shared/currency';
import { formatIstTimeLabel } from '@shared/istDate';
import { buildUpiUri, buildWhatsAppBillMessage } from '@shared/whatsappTemplates';
import { usePlatform } from '../../adapters/PlatformProvider';
import { appStore } from '../../state/appStore';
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
  undoBusy?: boolean;
  onUndoTx?: () => void;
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
  undoBusy,
  onUndoTx,
}) => {
  const { shareBridge, printBridge } = usePlatform();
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

  return (
    <article
      className={`bg-white rounded-[14px] p-3.5 shadow-card space-y-2.5 ${
        showUndo ? 'border-l-4 border-l-[#066E43]' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-bold text-[17px] text-[#111618] truncate">
              {tx.partyName || (tx.txType === 'SUPPLIER_PURCHASE' ? 'Supplier Bill' : 'Walk-in Cash')}
            </span>
            {tx.invoiceNumber && (
              <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-[#EFECE4] text-[#3D474D]">
                {tx.invoiceNumber}
              </span>
            )}
          </div>
          <div className="text-sm text-[#3D474D] truncate">{tx.itemsSummary}</div>
        </div>

        <div className="text-right shrink-0">
          <div className="text-[22px] font-extrabold tabular-inr text-[#111618]">
            {formatInr(tx.totalAmountPaise)}
          </div>
          <div className="text-[11px] text-[#3D474D]">{formatIstTimeLabel(tx.createdAtMs)}</div>
        </div>
      </div>

      {/* Split Payment Semantic Badges */}
      <div className="flex items-center flex-wrap gap-1.5">
        {tx.cashPaidPaise > 0 && (
          <span className="px-2 py-0.5 rounded-md bg-[#E3F7ED] text-[#044B2D] text-xs font-bold tabular-inr">
            {formatInr(tx.cashPaidPaise)} Cash
          </span>
        )}
        {tx.upiPaidPaise > 0 && (
          <span className="px-2 py-0.5 rounded-md bg-[#E3F7ED] text-[#044B2D] text-xs font-bold tabular-inr">
            {formatInr(tx.upiPaidPaise)} UPI
          </span>
        )}
        {tx.advanceAdjustedPaise > 0 && (
          <span className="px-2 py-0.5 rounded-md bg-[#E3F7ED] text-[#044B2D] text-xs font-bold tabular-inr">
            {formatInr(tx.advanceAdjustedPaise)} Adv
          </span>
        )}
        {tx.udhaarBalancePaise > 0 && (
          <span className="px-2 py-0.5 rounded-md bg-[#FFF2E0] text-[#7A3700] text-xs font-bold tabular-inr">
            {formatInr(tx.udhaarBalancePaise)} Udhaar
          </span>
        )}
      </div>

      {/* Action Strip */}
      <div className="pt-1 border-t border-[#EFECE4] flex items-center justify-between gap-1.5 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          {tx.proofPhotoUrl && (
            <button
              type="button"
              onClick={() => onViewProof?.(tx.proofPhotoUrl!)}
              className="min-h-[38px] px-2.5 rounded-lg bg-[#EFECE4] text-[#111618] text-xs font-bold flex items-center gap-1"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Parchi</span>
            </button>
          )}
          {hasPhone ? (
            <button
              type="button"
              onClick={handleWhatsApp}
              className="min-h-[38px] px-2.5 rounded-lg bg-[#E3F7ED] text-[#044B2D] text-xs font-bold flex items-center gap-1"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </button>
          ) : onAddMobile ? (
            <button
              type="button"
              onClick={() => onAddMobile(tx)}
              className="min-h-[38px] px-2.5 rounded-lg bg-[#FFF4ED] border border-[#EA580C]/35 text-[#C2410C] text-xs font-bold flex items-center gap-1"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>+ Mobile No.</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={handleOpenQr}
            className="min-h-[38px] px-2.5 rounded-lg bg-[#EFECE4] text-[#111618] text-xs font-bold flex items-center gap-1"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>QR</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="min-h-[38px] px-2.5 rounded-lg bg-[#EFECE4] text-[#111618] text-xs font-bold flex items-center gap-1"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onEditTx(tx)}
          className="min-h-[38px] px-2.5 rounded-lg text-[#3D474D] text-xs font-bold flex items-center gap-1"
        >
          <Pencil className="w-3.5 h-3.5" />
          <span>Edit</span>
        </button>
      </div>

      {showUndo && onUndoTx && (
        <UndoCountdownBar
          compact
          label={tx.partyName || 'Bill'}
          remainingMs={undoRemainingMs!}
          totalMs={undoTotalMs ?? 10_000}
          busy={undoBusy}
          onUndo={onUndoTx}
          onEdit={() => onEditTx(tx)}
        />
      )}
    </article>
  );
};
