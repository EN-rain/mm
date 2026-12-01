import fs from 'node:fs/promises';
import path from 'node:path';
import { constants as zlibConstants, brotliCompress, gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { ALL_SEO_ROUTES, applySeoToHtml } from './src/seo/routes';

const brotliAsync = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

const COMPRESSIBLE_EXT_RE = /\.(?:html|js|css|svg|json|xml|txt|glb|gltf)$/i;
const MIN_COMPRESS_BYTES = 1024;
const BUILT_CSS_LINK_RE = /<link\s+rel="stylesheet"([^>]*)\shref="(\/assets\/[^"]+\.css)"([^>]*)>/g;

/**
 * Converts Vite's built main stylesheet <link rel="stylesheet"> into a non-blocking
 * preload + onload swap (with <noscript> fallback). The initial blush loading screen
 * and base layout reset are inlined in index.html, so first paint renders immediately
 * without waiting on Tailwind CSS over slow mobile networks.
 */
function deferMainStylesheetPlugin(): Plugin {
  return {
    name: 'defer-main-stylesheet',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return html.replace(
          BUILT_CSS_LINK_RE,
          (_match, before: string, href: string, after: string) =>
            `<link rel="preload" as="style"${before} href="${href}"${after} onload="this.onload=null;this.rel='stylesheet'"><noscript><link rel="stylesheet"${before} href="${href}"${after}></noscript>`,
        );
      },
    },
  };
}

function prerenderSeoRoutesPlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'prerender-seo-routes',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const indexPath = path.join(outDir, 'index.html');
      const baseHtml = await fs.readFile(indexPath, 'utf8');
      for (const route of ALL_SEO_ROUTES) {
        if (route.path === '/') continue;
        const routeDir = path.join(outDir, route.path.replace(/^\/+/, ''));
        await fs.mkdir(routeDir, { recursive: true });
        await fs.writeFile(path.join(routeDir, 'index.html'), applySeoToHtml(baseHtml, route), 'utf8');
      }
    },
  };
}

function precompressAssetsPlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'precompress-static-assets',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const files: string[] = [];
      const walk = async (dir: string) => {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            await walk(fullPath);
          } else if (entry.isFile() && COMPRESSIBLE_EXT_RE.test(entry.name)) {
            files.push(fullPath);
          }
        }
      };
      await walk(outDir);

      // Compress in bounded parallel batches for fast builds
      const concurrency = 6;
      let cursor = 0;
      const worker = async () => {
        while (cursor < files.length) {
          const filePath = files[cursor++];
          const raw = await fs.readFile(filePath);
          if (raw.byteLength < MIN_COMPRESS_BYTES) continue;

          const isText = !/\.(?:glb|gltf)$/i.test(filePath);
          const [brBuf, gzBuf] = await Promise.all([
            brotliAsync(raw, {
              params: {
                [zlibConstants.BROTLI_PARAM_MODE]: isText
                  ? zlibConstants.BROTLI_MODE_TEXT
                  : zlibConstants.BROTLI_MODE_GENERIC,
                [zlibConstants.BROTLI_PARAM_QUALITY]: isText ? 11 : 9,
                [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.byteLength,
              },
            }),
            gzipAsync(raw, { level: 9 }),
          ]);

          if (brBuf.byteLength < raw.byteLength * 0.96) {
            await fs.writeFile(`${filePath}.br`, brBuf);
          }
          if (gzBuf.byteLength < raw.byteLength * 0.96) {
            await fs.writeFile(`${filePath}.gz`, gzBuf);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, () => worker()));
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    deferMainStylesheetPlugin(),
    prerenderSeoRoutesPlugin(),
    precompressAssetsPlugin(),
  ],
  resolve: {
    dedupe: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      'three',
    ],
  },
  optimizeDeps: {
    holdUntilCrawlEnd: true,
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      '@vercel/analytics/react',
      'lucide-react',
      'three',
      'three/addons/loaders/GLTFLoader.js',
      'three/addons/libs/meshopt_decoder.module.js',
      'three/addons/utils/BufferGeometryUtils.js',
    ],
  },
  server: {
    port: 3000,
    host: '0.0.0.0',
    hmr: false,
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/') || id.includes('node_modules/scheduler/')) {
            return 'react-vendor';
          }
          if (id.includes('node_modules/three')) {
            return 'three-vendor';
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'icons-vendor';
          }
        },
      },
    },
  },
});
