import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import { VitePWA } from 'vite-plugin-pwa';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, 'src/client');
const publicDir = path.resolve(__dirname, 'public');
const distRoot = path.resolve(__dirname, 'dist');
const distClient = path.resolve(__dirname, 'dist/client');

export default defineConfig({
  root: clientRoot,
  publicDir,
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
      '@client': clientRoot,
    },
  },
  build: {
    outDir: distRoot,
    emptyOutDir: true,
    sourcemap: false,
  },
  environments: {
    client: {
      build: {
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (!id.includes('node_modules')) return;
              if (id.includes('/react/') || id.includes('/react-dom/')) return 'vendor-react';
              if (id.includes('/framer-motion/') || id.includes('/motion-')) return 'vendor-motion';
              if (id.includes('/lucide-react/')) return 'vendor-icons';
              if (id.includes('/dexie/') || id.includes('/zod/')) return 'vendor-data';
              if (id.includes('/jsqr/') || id.includes('/qrcode/')) return 'vendor-qr';
            },
          },
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    cloudflare({
      configPath: path.resolve(__dirname, 'wrangler.jsonc'),
    }),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: '.',
      filename: 'sw.ts',
      outDir: distClient,
      registerType: 'autoUpdate',
      manifest: false,
      injectRegister: false,
      injectManifest: {
        globDirectory: distClient,
        globPatterns: ['**/*.{js,css,html,png,svg,ico,woff2,webmanifest}'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
});
