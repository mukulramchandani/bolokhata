// src/client/adapters/output/whatsappShareAdapter.ts
import { buildWhatsAppUrl } from '@shared/whatsappTemplates';
import type { IShareBridge } from '../interfaces';

export class WhatsAppDeepLinkWebShareAdapter implements IShareBridge {
  async openWhatsApp(phoneE164: string | null | undefined, messageBody: string): Promise<void> {
    const url = buildWhatsAppUrl(phoneE164, messageBody);
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async shareTextOrFile(params: { title: string; text: string; url?: string }): Promise<boolean> {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: params.title,
          text: params.text,
          url: params.url,
        });
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}
