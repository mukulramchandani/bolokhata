// src/client/adapters/output/caExportBuilder.ts
// 100% Client-side CSV, XLSX (SheetJS) & PDF (jsPDF) CA Export Pack Generator (Zero Worker CPU)

import type { CaExportPackDto } from '@shared/contracts';
import { formatInr, paiseToRupees } from '@shared/currency';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function exportCaPackToClientFile(
  pack: CaExportPackDto,
  format: 'CSV' | 'XLSX' | 'PDF'
): Promise<void> {
  const safeShop = pack.shopName.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 24) || 'BoloKhata';
  const baseName = `${safeShop}_CA_Pack_${pack.fromIst}_to_${pack.toIst}`;

  const salesRows = pack.salesRegister.map((t) => ({
    Date_IST: t.businessDateIst,
    Invoice_No: t.invoiceNumber ?? t.txType,
    Party: t.partyName ?? 'Walk-in',
    Subtotal_INR: paiseToRupees(t.subtotalPaise),
    CGST_INR: paiseToRupees(t.cgstPaise),
    SGST_INR: paiseToRupees(t.sgstPaise),
    IGST_INR: paiseToRupees(t.igstPaise),
    Total_INR: paiseToRupees(t.totalAmountPaise),
    Cash_INR: paiseToRupees(t.cashPaidPaise),
    UPI_INR: paiseToRupees(t.upiPaidPaise),
    Udhaar_INR: paiseToRupees(t.udhaarBalancePaise),
    Items: t.itemsSummary,
  }));

  const purchaseRows = pack.purchaseRegister.map((t) => ({
    Date_IST: t.businessDateIst,
    Supplier: t.partyName ?? 'Supplier',
    Total_INR: paiseToRupees(t.totalAmountPaise),
    Paid_Cash_INR: paiseToRupees(t.cashPaidPaise),
    Paid_UPI_INR: paiseToRupees(t.upiPaidPaise),
    Payable_Udhaar_INR: paiseToRupees(t.udhaarBalancePaise),
    Items: t.itemsSummary,
  }));

  const expenseRows = pack.expenses.map((e) => ({
    Date_IST: e.businessDateIst,
    Category: e.category,
    Description: e.description,
    Mode: e.paymentMode,
    Amount_INR: paiseToRupees(e.amountPaise),
  }));

  const udhaarRows = pack.partyUdhaar.map((p) => ({
    Party: p.fullLabel,
    Type: p.partyType,
    Phone: p.phoneE164 ?? '',
    GSTIN: p.gstin ?? '',
    Receivable_Lena_INR: paiseToRupees(p.receivablePaise),
    Payable_Dena_INR: paiseToRupees(p.payablePaise),
    Next_Due_IST: p.nextDueDateIst ?? '',
  }));

  if (format === 'XLSX') {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(salesRows), 'Sale Register');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(purchaseRows), 'Purchase Register');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expenseRows), 'Expenses');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(udhaarRows), 'Party Udhaar');
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    triggerDownload(
      new Blob([out], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      `${baseName}.xlsx`
    );
    return;
  }

  if (format === 'CSV') {
    const sections: string[] = [];
    sections.push(`# ${pack.shopName} (${pack.gstin ?? 'Non-GST'}) | ${pack.fromIst} to ${pack.toIst}`);
    sections.push('## SALE REGISTER');
    sections.push(
      'Date_IST,Invoice_No,Party,Subtotal_INR,CGST_INR,SGST_INR,IGST_INR,Total_INR,Cash_INR,UPI_INR,Udhaar_INR,Items'
    );
    for (const r of salesRows) {
      sections.push(
        [
          r.Date_IST,
          r.Invoice_No,
          r.Party,
          r.Subtotal_INR,
          r.CGST_INR,
          r.SGST_INR,
          r.IGST_INR,
          r.Total_INR,
          r.Cash_INR,
          r.UPI_INR,
          r.Udhaar_INR,
          r.Items,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    sections.push('');
    sections.push('## PURCHASE REGISTER');
    sections.push('Date_IST,Supplier,Total_INR,Paid_Cash_INR,Paid_UPI_INR,Payable_Udhaar_INR,Items');
    for (const r of purchaseRows) {
      sections.push(
        [r.Date_IST, r.Supplier, r.Total_INR, r.Paid_Cash_INR, r.Paid_UPI_INR, r.Payable_Udhaar_INR, r.Items]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    sections.push('');
    sections.push('## EXPENSES');
    sections.push('Date_IST,Category,Description,Mode,Amount_INR');
    for (const r of expenseRows) {
      sections.push(
        [r.Date_IST, r.Category, r.Description, r.Mode, r.Amount_INR].map(escapeCsvCell).join(',')
      );
    }
    sections.push('');
    sections.push('## PARTY UDHAAR');
    sections.push('Party,Type,Phone,GSTIN,Receivable_Lena_INR,Payable_Dena_INR,Next_Due_IST');
    for (const r of udhaarRows) {
      sections.push(
        [
          r.Party,
          r.Type,
          r.Phone,
          r.GSTIN,
          r.Receivable_Lena_INR,
          r.Payable_Dena_INR,
          r.Next_Due_IST,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    triggerDownload(new Blob([sections.join('\n')], { type: 'text/csv;charset=utf-8' }), `${baseName}.csv`);
    return;
  }

  // PDF Export via jsPDF
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  let y = 44;
  doc.setFontSize(16);
  doc.text(`${pack.shopName} — CA Summary Pack`, 40, y);
  y += 18;
  doc.setFontSize(10);
  doc.text(
    `Period: ${pack.fromIst} to ${pack.toIst}  |  GSTIN: ${pack.gstin ?? 'Composition / Unregistered'}`,
    40,
    y
  );
  y += 24;

  const totalSalesPaise = pack.salesRegister.reduce((s, r) => s + r.totalAmountPaise, 0);
  const totalPurchasesPaise = pack.purchaseRegister.reduce((s, r) => s + r.totalAmountPaise, 0);
  const totalExpPaise = pack.expenses.reduce((s, r) => s + r.amountPaise, 0);
  const totalLenaPaise = pack.partyUdhaar.reduce((s, r) => s + r.receivablePaise, 0);

  doc.setFontSize(12);
  doc.text(`Sales (${pack.salesRegister.length} bills): ${formatInr(totalSalesPaise)}`, 40, y);
  y += 18;
  doc.text(`Purchases (${pack.purchaseRegister.length} bills): ${formatInr(totalPurchasesPaise)}`, 40, y);
  y += 18;
  doc.text(`Expenses (${pack.expenses.length} entries): ${formatInr(totalExpPaise)}`, 40, y);
  y += 18;
  doc.text(`Outstanding Udhaar (Lena): ${formatInr(totalLenaPaise)}`, 40, y);
  y += 28;

  doc.setFontSize(11);
  doc.text('Recent Sale Register Entries:', 40, y);
  y += 16;
  doc.setFontSize(9);
  for (const row of pack.salesRegister.slice(0, 35)) {
    if (y > 780) {
      doc.addPage();
      y = 44;
    }
    doc.text(
      `${row.businessDateIst} | ${row.invoiceNumber ?? row.txType} | ${row.partyName ?? 'Walk-in'} | ${formatInr(row.totalAmountPaise)}`,
      40,
      y
    );
    y += 14;
  }

  doc.save(`${baseName}.pdf`);
}
