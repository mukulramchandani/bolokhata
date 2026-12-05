// src/worker/ai/gcpAuth.ts
// Lightweight WebCrypto RS256 Service Account OAuth2 bearer generator for Cloudflare Workers

interface ServiceAccountJson {
  client_email: string;
  private_key: string;
  project_id?: string;
}

const tokenCache = new Map<string, { accessToken: string; expiresAtMs: number }>();

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function pemToPkcs8Buffer(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const buf = Buffer.from(clean, 'base64');
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

export async function getGcpAccessToken(
  serviceAccountJsonRaw: string,
  scope: string = 'https://www.googleapis.com/auth/cloud-platform'
): Promise<{ accessToken: string; projectId: string | null }> {
  const sa = JSON.parse(serviceAccountJsonRaw) as ServiceAccountJson;
  const cacheKey = `${sa.client_email}:${scope}`;
  const nowMs = Date.now();
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAtMs > nowMs + 60_000) {
    return { accessToken: cached.accessToken, projectId: sa.project_id ?? null };
  }

  const iat = Math.floor(nowMs / 1000);
  const exp = iat + 3600;
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      sub: sa.client_email,
      aud: 'https://oauth2.googleapis.com/token',
      scope,
      iat,
      exp,
    })
  );

  const signingInput = `${header}.${payload}`;
  const keyData = pemToPkcs8Buffer(sa.private_key);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyData,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;

  const form = new URLSearchParams();
  form.set('grant_type', 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  form.set('assertion', jwt);

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GCP OAuth token failure (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await res.json()) as { access_token: string; expires_in?: number };
  tokenCache.set(cacheKey, {
    accessToken: data.access_token,
    expiresAtMs: nowMs + (data.expires_in ?? 3600) * 1000,
  });
  return { accessToken: data.access_token, projectId: sa.project_id ?? null };
}
