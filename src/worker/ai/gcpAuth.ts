// src/worker/ai/gcpAuth.ts
// Lightweight WebCrypto RS256 Service Account OAuth2 bearer generator for Cloudflare Workers

interface ServiceAccountJson {
  type?: 'service_account';
  client_email: string;
  private_key: string;
  project_id?: string;
}

interface WorkloadIdentityJson {
  type: 'workload_identity';
  project_id: string;
  service_account_email: string;
  /** Full provider URL: https://iam.googleapis.com/projects/<num>/locations/global/workloadIdentityPools/<pool>/providers/<provider> */
  wif_audience: string;
  issuer: string;
  subject: string;
  key_id: string;
  private_key: string;
}

type GcpCredentialJson = ServiceAccountJson | WorkloadIdentityJson;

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

async function signRs256Jwt(
  privateKeyPem: string,
  header: Record<string, string>,
  payload: Record<string, string | number>
): Promise<string> {
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToPkcs8Buffer(privateKeyPem),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(signingInput)
  );
  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`;
}

async function exchangeWorkloadIdentityToken(
  cfg: WorkloadIdentityJson,
  scope: string,
  nowMs: number
): Promise<{ accessToken: string; expiresAtMs: number }> {
  const iat = Math.floor(nowMs / 1000);
  const idToken = await signRs256Jwt(
    cfg.private_key,
    { alg: 'RS256', typ: 'JWT', kid: cfg.key_id },
    {
      iss: cfg.issuer,
      sub: cfg.subject,
      aud: cfg.wif_audience,
      iat,
      exp: iat + 300,
    }
  );

  const stsRes = await fetch('https://sts.googleapis.com/v1/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
      audience: cfg.wif_audience.replace(/^https:/, ''),
      scope,
      requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
      subject_token: idToken,
    }).toString(),
    signal: AbortSignal.timeout(5000),
  });

  if (!stsRes.ok) {
    const errText = await stsRes.text();
    throw new Error(`GCP STS exchange failure (${stsRes.status}): ${errText.slice(0, 200)}`);
  }

  const stsData = (await stsRes.json()) as { access_token: string };
  const impUrl = `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(
    cfg.service_account_email
  )}:generateAccessToken`;
  const impRes = await fetch(impUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${stsData.access_token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ scope: [scope], lifetime: '3600s' }),
    signal: AbortSignal.timeout(5000),
  });

  if (!impRes.ok) {
    const errText = await impRes.text();
    throw new Error(`GCP IAM impersonation failure (${impRes.status}): ${errText.slice(0, 200)}`);
  }

  const impData = (await impRes.json()) as { accessToken: string; expireTime?: string };
  const parsedExp = impData.expireTime ? Date.parse(impData.expireTime) : NaN;
  return {
    accessToken: impData.accessToken,
    expiresAtMs: Number.isFinite(parsedExp) ? parsedExp : nowMs + 3500_000,
  };
}

export async function getGcpAccessToken(
  credentialJsonRaw: string,
  scope: string = 'https://www.googleapis.com/auth/cloud-platform'
): Promise<{ accessToken: string; projectId: string | null }> {
  const cred = JSON.parse(credentialJsonRaw) as GcpCredentialJson;
  const nowMs = Date.now();

  if (cred.type === 'workload_identity') {
    const cacheKey = `wif:${cred.service_account_email}:${scope}`;
    const cached = tokenCache.get(cacheKey);
    if (cached && cached.expiresAtMs > nowMs + 60_000) {
      return { accessToken: cached.accessToken, projectId: cred.project_id ?? null };
    }
    const token = await exchangeWorkloadIdentityToken(cred, scope, nowMs);
    tokenCache.set(cacheKey, token);
    return { accessToken: token.accessToken, projectId: cred.project_id ?? null };
  }

  const cacheKey = `${cred.client_email}:${scope}`;
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAtMs > nowMs + 60_000) {
    return { accessToken: cached.accessToken, projectId: cred.project_id ?? null };
  }

  const iat = Math.floor(nowMs / 1000);
  const jwt = await signRs256Jwt(
    cred.private_key,
    { alg: 'RS256', typ: 'JWT' },
    {
      iss: cred.client_email,
      sub: cred.client_email,
      aud: 'https://oauth2.googleapis.com/token',
      scope,
      iat,
      exp: iat + 3600,
    }
  );

  const form = new URLSearchParams();
  form.set('grant_type', 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  form.set('assertion', jwt);

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
    signal: AbortSignal.timeout(5000),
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
  return { accessToken: data.access_token, projectId: cred.project_id ?? null };
}
