import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers';
import { defineConfig } from 'vitest/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(async () => {
  const migrationsPath = path.resolve(__dirname, 'migrations');
  const migrations = await readD1Migrations(migrationsPath);

  return {
    resolve: {
      alias: {
        '@shared': path.resolve(__dirname, 'src/shared'),
      },
    },
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          compatibilityDate: '2026-08-22',
          bindings: {
            APP_ENV: 'test',
            APP_ORIGIN: 'https://bolokhata.in',
            SESSION_HMAC_SECRET: 'test-hmac-secret-64-chars-0123456789abcdef0123456789abcdef',
            TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
            TEST_MIGRATIONS: migrations,
          },
        },
      }),
    ],
  };
});
