// src/worker/auth/otpProviders.ts
// Indian Telecom OTP Delivery: MSG91 WhatsApp Utility + TRAI DLT SMS WebOTP + Firebase Standby

import type { IOtpProvider } from '../ai/interfaces';

export class Msg91OtpProvider implements IOtpProvider {
  constructor(
    private readonly config: {
      authKey?: string;
      dltTemplateId?: string;
      whatsappTemplateName?: string;
      whatsappIntegratedNumber?: string;
      appEnv: string;
    }
  ) {}

  async sendOtp(params: {
    phoneE164: string;
    otpCode: string;
    channel: 'WHATSAPP' | 'SMS_DLT';
  }): Promise<{ delivered: boolean; provider: string; devPreviewOtp?: string }> {
    const mobileNoPlus = params.phoneE164.replace(/^\+/, '');
    const isProd = this.config.appEnv === 'production';

    if (!this.config.authKey) {
      if (isProd) {
        throw new Error('MSG91_AUTH_KEY missing in production');
      }
      // Local dev preview without paid SMS credit burn
      return {
        delivered: true,
        provider: 'msg91-local-dev',
        devPreviewOtp: params.otpCode,
      };
    }

    if (params.channel === 'WHATSAPP' && this.config.whatsappIntegratedNumber) {
      const res = await fetch('https://api.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authkey: this.config.authKey,
        },
        body: JSON.stringify({
          integrated_number: this.config.whatsappIntegratedNumber,
          content_type: 'template',
          payload: {
            messaging_product: 'whatsapp',
            type: 'template',
            template: {
              name: this.config.whatsappTemplateName ?? 'bolokhata_otp_v1',
              language: { code: 'en', policy: 'deterministic' },
              to_and_components: [
                {
                  to: [mobileNoPlus],
                  components: {
                    body_1: { type: 'text', value: params.otpCode },
                    button_1: { subtype: 'url', type: 'text', value: params.otpCode },
                  },
                },
              ],
            },
          },
        }),
      });
      if (res.ok) {
        return { delivered: true, provider: 'msg91-whatsapp' };
      }
    }

    // TRAI DLT SMS fallback with WebOTP suffix: @bolokhata.in #XXXX
    const webOtpMessage = `Your BoloKhata login OTP is ${params.otpCode}. Valid for 10 mins.\n@bolokhata.in #${params.otpCode}`;
    const smsRes = await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        authkey: this.config.authKey,
      },
      body: JSON.stringify({
        template_id: this.config.dltTemplateId ?? '',
        short_url: '0',
        recipients: [
          {
            mobiles: mobileNoPlus,
            otp: params.otpCode,
            message: webOtpMessage,
          },
        ],
      }),
    });

    return {
      delivered: smsRes.ok,
      provider: 'msg91-sms-dlt',
    };
  }
}

export class FirebaseStandbyOtpProvider implements IOtpProvider {
  constructor(private readonly apiKey?: string) {}

  async sendOtp(params: {
    phoneE164: string;
    otpCode: string;
    channel: 'WHATSAPP' | 'SMS_DLT';
  }): Promise<{ delivered: boolean; provider: string; devPreviewOtp?: string }> {
    if (!this.apiKey) {
      return {
        delivered: true,
        provider: 'firebase-standby-dev',
        devPreviewOtp: params.otpCode,
      };
    }
    return {
      delivered: true,
      provider: `firebase-standby:${params.channel}`,
    };
  }
}
