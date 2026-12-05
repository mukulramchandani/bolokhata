// tests/gcpAuth.test.ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGcpAccessToken } from '../src/worker/ai/gcpAuth';

async function generateTestPkcs8Pem(): Promise<string> {
  const keyPair = (await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  )) as CryptoKeyPair;

  const pkcs8 = (await crypto.subtle.exportKey('pkcs8', keyPair.privateKey)) as ArrayBuffer;
  const b64 = Buffer.from(pkcs8).toString('base64');
  const wrapped = b64.match(/.{1,64}/g)?.join('\n') ?? b64;
  return `-----BEGIN PRIVATE KEY-----\n${wrapped}\n-----END PRIVATE KEY-----`;
}

describe('GCP Auth Token Generator (workerd WebCrypto)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exchanges RS256 OIDC JWT via STS + IAM Credentials for Workload Identity config and caches token', async () => {
    const privatePem = await generateTestPkcs8Pem();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    fetchSpy
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'sts-fed-token', expires_in: 3600 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            accessToken: 'ya29.sa-access-token',
            expireTime: new Date(Date.now() + 3600_000).toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const wifConfig = JSON.stringify({
      type: 'workload_identity',
      project_id: 'human-in-the-loop-513420',
      service_account_email: 'wif-test-1@human-in-the-loop-513420.iam.gserviceaccount.com',
      wif_audience:
        'https://iam.googleapis.com/projects/508278397839/locations/global/workloadIdentityPools/bolokhata-pool/providers/cloudflare-worker',
      issuer: 'https://bolokhata.humanintheloop.workers.dev',
      subject: 'bolokhata-worker',
      key_id: 'bolokhata-wif-1',
      private_key: privatePem,
    });

    const first = await getGcpAccessToken(wifConfig);
    expect(first).toEqual({
      accessToken: 'ya29.sa-access-token',
      projectId: 'human-in-the-loop-513420',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe('https://sts.googleapis.com/v1/token');
    expect(String(fetchSpy.mock.calls[1]?.[0])).toContain(
      'iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/wif-test-1'
    );

    const stsForm = new URLSearchParams(String(fetchSpy.mock.calls[0]?.[1]?.body ?? ''));
    expect(stsForm.get('audience')).toBe(
      '//iam.googleapis.com/projects/508278397839/locations/global/workloadIdentityPools/bolokhata-pool/providers/cloudflare-worker'
    );
    const jwtParts = (stsForm.get('subject_token') ?? '').split('.');
    expect(jwtParts).toHaveLength(3);
    const parsedHeader = JSON.parse(Buffer.from(jwtParts[0]!, 'base64url').toString('utf8')) as {
      kid: string;
      alg: string;
    };
    expect(parsedHeader).toMatchObject({ alg: 'RS256', kid: 'bolokhata-wif-1' });

    const second = await getGcpAccessToken(wifConfig);
    expect(second).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('supports classic service_account JWT-bearer exchange', async () => {
    const privatePem = await generateTestPkcs8Pem();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ access_token: 'ya29.classic-token', expires_in: 3600 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const saConfig = JSON.stringify({
      type: 'service_account',
      project_id: 'demo-proj',
      client_email: 'classic-test@demo-proj.iam.gserviceaccount.com',
      private_key: privatePem,
    });

    const result = await getGcpAccessToken(saConfig);
    expect(result).toEqual({
      accessToken: 'ya29.classic-token',
      projectId: 'demo-proj',
    });
    expect(String(fetchSpy.mock.calls[0]?.[0])).toBe('https://oauth2.googleapis.com/token');
  });
});
