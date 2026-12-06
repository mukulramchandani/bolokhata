// src/client/adapters/output/parchiImageBuilder.ts
// Generates a Sonic Lumina branded Digital Parchi PNG card with embedded UPI QR for WhatsApp/Share Sheet

import QRCode from 'qrcode';
import { formatInr, formatQtyMilli } from '@shared/currency';
import { formatIstDateDisplay } from '@shared/istDate';
import type { ShopProfileDto, TransactionCardDto } from '@shared/contracts';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/** Renders a shareable PNG bill image card (with dynamic UPI QR if available). */
export async function generateDigitalParchiPngBlob(params: {
  tx: TransactionCardDto;
  shop: ShopProfileDto;
  upiUri?: string;
}): Promise<Blob> {
  const { tx, shop, upiUri } = params;
  const items = tx.items?.slice(0, 6) ?? [];
  const W = 720;
  const H = 560 + Math.max(1, items.length) * 44 + (upiUri ? 180 : 40);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  // Luminous Quartz Background
  ctx.fillStyle = '#F2F5FA';
  ctx.fillRect(0, 0, W, H);

  // Outer Card Container
  ctx.fillStyle = '#FFFFFF';
  roundRect(ctx, 24, 24, W - 48, H - 48, 32);
  ctx.fill();
  ctx.strokeStyle = '#DCE4F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Obsidian Top Header
  ctx.fillStyle = '#080C14';
  roundRect(ctx, 24, 24, W - 48, 138, 32);
  ctx.fill();
  ctx.fillRect(24, 128, W - 48, 34);

  // Emerald Brand Badge on Header
  const grad = ctx.createLinearGradient(52, 48, 108, 108);
  grad.addColorStop(0, '#00F5A0');
  grad.addColorStop(0.55, '#00D488');
  grad.addColorStop(1, '#009966');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(82, 86, 28, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('₹', 82, 96);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText(shop.shopName.slice(0, 28), 126, 80);

  ctx.fillStyle = '#00F5A0';
  ctx.font = 'bold 16px monospace';
  const metaLine = `${tx.invoiceNumber || 'DIGITAL PARCHI'} • ${formatIstDateDisplay(tx.businessDateIst)}`;
  ctx.fillText(metaLine, 126, 110);

  if (shop.phoneE164 || (shop.gstEnabled && shop.gstin)) {
    ctx.fillStyle = '#94A3B8';
    ctx.font = '14px system-ui, sans-serif';
    const subMeta = [
      shop.phoneE164 ? `Ph: ${shop.phoneE164}` : null,
      shop.gstEnabled && shop.gstin ? `GSTIN: ${shop.gstin}` : null,
    ]
      .filter(Boolean)
      .join('  •  ');
    ctx.fillText(subMeta, 126, 136);
  }

  // Party & Grand Total Strip
  let y = 204;
  ctx.fillStyle = '#5C6B80';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.fillText('GRAHAK / PARTY', 52, y);
  ctx.textAlign = 'right';
  ctx.fillText('TOTAL BILL', W - 52, y);

  y += 38;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px system-ui, sans-serif';
  ctx.fillText((tx.partyName || 'Walk-in Customer').slice(0, 22), 52, y);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#047857';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(formatInr(tx.totalAmountPaise), W - 52, y);

  // Payment Status Line
  y += 28;
  ctx.textAlign = 'left';
  ctx.font = 'bold 16px system-ui, sans-serif';
  const paidPaise = tx.cashPaidPaise + tx.upiPaidPaise + tx.advanceAdjustedPaise;
  if (paidPaise > 0) {
    ctx.fillStyle = '#064E3B';
    ctx.fillText(`Paid: ${formatInr(paidPaise)}`, 52, y);
  }
  if (tx.udhaarBalancePaise > 0) {
    ctx.fillStyle = '#881337';
    ctx.textAlign = 'right';
    ctx.fillText(`Udhaar Baaki: ${formatInr(tx.udhaarBalancePaise)}`, W - 52, y);
  }

  // Divider
  y += 22;
  ctx.strokeStyle = '#DCE4F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(52, y);
  ctx.lineTo(W - 52, y);
  ctx.stroke();

  // Items Rows
  y += 32;
  ctx.textAlign = 'left';
  if (items.length > 0) {
    for (const it of items) {
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 19px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(it.itemName.slice(0, 26), 52, y);

      ctx.fillStyle = '#5C6B80';
      ctx.textAlign = 'center';
      ctx.fillText(`${formatQtyMilli(it.qtyMilli)} ${it.unitLabel}`, W * 0.62, y);

      ctx.fillStyle = '#0F172A';
      ctx.textAlign = 'right';
      ctx.font = 'bold 19px system-ui, sans-serif';
      ctx.fillText(formatInr(it.lineTotalPaise), W - 52, y);
      y += 42;
    }
  } else {
    ctx.fillStyle = '#0F172A';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText((tx.itemsSummary || 'Counter Bill').slice(0, 42), 52, y);
    y += 42;
  }

  // Optional Scannable UPI QR Block
  if (upiUri) {
    const qrDataUrl = await QRCode.toDataURL(upiUri, {
      margin: 1,
      width: 180,
      color: { dark: '#080C14', light: '#FFFFFF' },
    });
    const img = await loadImage(qrDataUrl);
    const boxY = y + 8;
    ctx.fillStyle = '#E8EEF7';
    roundRect(ctx, 52, boxY, W - 104, 156, 20);
    ctx.fill();
    ctx.strokeStyle = '#059669';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.drawImage(img, 70, boxY + 14, 128, 128);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#047857';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText('SCAN TO PAY VIA UPI', 220, boxY + 46);

    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText(
      formatInr(tx.udhaarBalancePaise > 0 ? tx.udhaarBalancePaise : tx.totalAmountPaise),
      220,
      boxY + 84
    );

    if (shop.upiVpa) {
      ctx.fillStyle = '#475569';
      ctx.font = 'bold 15px monospace';
      ctx.fillText(shop.upiVpa, 220, boxY + 114);
    }
  }

  // Footer
  ctx.textAlign = 'center';
  ctx.fillStyle = '#5C6B80';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('Generated cleanly with BoloKhata • Smart Ledger', W / 2, H - 42);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not encode parchi PNG'));
    }, 'image/png');
  });
}
