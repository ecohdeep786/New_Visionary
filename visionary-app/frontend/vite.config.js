import { localizedBundles } from './scripts/locale-bundle.mjs'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'
import { fileURLToPath, URL } from 'node:url'

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), geolocation=(), microphone=(self), display-capture=(self)',
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

const productionSecurityHeaders = {
  ...securityHeaders,
  'Content-Security-Policy': [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "manifest-src 'self'",
    "img-src 'self' data: blob: https://storage.googleapis.com",
    "media-src 'self' blob:",
    "font-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self' https://apis.google.com https://checkout.razorpay.com https://cdn.razorpay.com https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/",
    "frame-src https://visionary-research.firebaseapp.com https://api.razorpay.com https://checkout.razorpay.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/",
    "connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://visionary-research.firebaseapp.com https://api.razorpay.com https://checkout.razorpay.com https://lumberjack.razorpay.com https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/",
  ].join('; '),
}

// The fenced local test realm (frontend mirror of the backend's
// DATA_OVERVIEW_TEST_ENABLED fence) may bind a demo- project to the Auth
// Emulator inside a production build. The Auth SDK then connects to the
// emulator origin, so the preview CSP must allow it — under exactly the same
// three conditions firebaseEmulatorFromEnvironment enforces (flag + demo
// project + loopback emulator origin). Without the flags the header is
// byte-identical to the published production CSP.
function cspForRealm(headers, firebase) {
  const emulatorUrl = process.env.VITE_FIREBASE_AUTH_EMULATOR_URL
  const realmActive = process.env.VITE_FIREBASE_EMULATOR_TEST_ENABLED === 'true'
    && process.env.VITE_FIREBASE_PROJECT_ID?.startsWith('demo-')
    && /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):\d{1,5}$/.test(emulatorUrl || '')
  if (!realmActive) {
    const staging = 'visionary-product-dev-174851';
    if (firebase.VITE_FIREBASE_PROJECT_ID !== staging || firebase.VITE_FIREBASE_AUTH_DOMAIN !== staging + '.firebaseapp.com') return headers;
    return { ...headers, 'Content-Security-Policy': headers['Content-Security-Policy']
      .replaceAll('https://visionary-research.firebaseapp.com', 'https://' + firebase.VITE_FIREBASE_AUTH_DOMAIN) };
  }
  const origin = new URL(emulatorUrl).origin
  const voice = process.env.DATA_LIVE_VOICE_ENABLED === 'true';
  return {
    ...headers,
    'Content-Security-Policy': headers['Content-Security-Policy']
      .split('; ')
      .map(directive => {
        if (directive.startsWith('connect-src ')) return `${directive} ${origin}${voice ? ' ws://127.0.0.1:* ws://localhost:*' : ''}`
        // The Google popup returns its result through this Firebase emulator helper.
        if (directive.startsWith('frame-src ')) return `${directive} ${origin}/emulator/auth/iframe`
        return directive
      })
      .join('; '),
  }
}

const apiProxy = target => ({
  '^/api/workspaces/[^/]+/voice/sessions/[^/?]+$': { target, changeOrigin: false, ws: true },
  '^/api/workspaces/[^/]+/apps/items/[^/?]+/collab$': { target, changeOrigin: false, ws: true },
  '/api': { target, changeOrigin: false },
});

const encodeBrotli = promisify(brotliCompress);
const encodeGzip = promisify(gzip);

function precompressedAssets() {
  return {
    name: 'precompressed-product-assets',
    apply: 'build',
    async writeBundle(output, bundle) {
      const assets = Object.values(bundle).filter(asset => /^assets\/[\w.-]+-[\w-]{8}\.(?:js|css)$/.test(asset.fileName));
      if (!assets.length) return;
      const directory = join(output.dir, 'assets', '.encoded');
      await mkdir(directory, { recursive: true });
      await Promise.all(assets.map(async asset => {
        const source = Buffer.from(asset.type === 'chunk' ? asset.code : asset.source);
        if (source.length < 1024) return;
        const variants = await Promise.all([
          encodeBrotli(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }),
          encodeGzip(source),
        ]);
        const file = basename(asset.fileName);
        await Promise.all(variants.map((bytes, index) => bytes.length < source.length
          ? writeFile(join(directory, file + (index === 0 ? '.br' : '.gz')), bytes)
          : undefined));
      }));
    },
  };
}

// @firebase/app 0.16.3 writes a heartbeat even with Auth's inMemoryPersistence.
// Select its own no-storage path for this one class, leaving authentication,
// provider popups, other SDKs and the installed files untouched. Recheck this
// narrow adaptation whenever the locked SDK or storage implementation changes.
const heartbeatModule = /[\\/]@firebase[\\/]app[\\/]dist[\\/]esm[\\/]index\.esm\.js$/
const heartbeatPlugin = 'visionary-firebase-heartbeat'
function memoryHeartbeats(source) {
  const choice = 'this._canUseIndexedDBPromise = this.runIndexedDBEnvironmentCheck();'
  if (!source.includes('const version$1 = "0.16.3";') || !source.includes('class HeartbeatStorageImpl') ||
      source.split(choice).length !== 2) {
    throw Error('Review the Firebase heartbeat storage adapter for the installed SDK.')
  }
  return source.replace(choice, 'this._canUseIndexedDBPromise = Promise.resolve(false);')
}

export default defineConfig(({ command, mode, isSsrBuild }) => {
  const isProd = mode === 'production'
  const firebase = loadEnv(mode, fileURLToPath(new URL('.', import.meta.url)), 'VITE_FIREBASE_');
  const staging = firebase.VITE_FIREBASE_PROJECT_ID === 'visionary-product-dev-174851';
  const productServer = staging ? { host: '127.0.0.1', port: 5197, strictPort: true } : {};
  const authApiTarget = process.env.VISIONARY_AUTH_TEST_PROXY || process.env.VISIONARY_WORKTREE_API || 'http://127.0.0.1:3001';
  if (process.env.VISIONARY_AUTH_TEST_PROXY && (isProd || !process.env.VITE_FIREBASE_PROJECT_ID?.startsWith('demo-') || !/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(authApiTarget))) throw new Error('The test auth proxy requires a development demo project and loopback target.');
  return {
    plugins: [
      react(),
      isProd && !isSsrBuild && localizedBundles(),
      !isSsrBuild && {
        name: heartbeatPlugin,
        enforce: 'pre',
        transform(source, id, options) {
          if (options?.ssr || !heartbeatModule.test(id)) return null
          return { code: memoryHeartbeats(source), map: null }
        },
      },
      // Only dev and preview servers install worktree middleware. Keep its
      // local file, voice and model dependencies out of the image build.
      command === 'serve' && import(new URL('./scripts/worktree-rendering.mjs', import.meta.url).href)
        .then(({ worktreeRendering }) => worktreeRendering(
          authApiTarget, process.env.VITE_PREVIEW_API_TARGET || authApiTarget, firebase,
        )),
      !isSsrBuild && precompressedAssets(),
    ],
    optimizeDeps: {
      // Prebundled dependencies skip Vite's ordinary transform hook in dev.
      esbuildOptions: {
        plugins: [{
          name: heartbeatPlugin,
          setup(build) {
            build.onLoad({ filter: heartbeatModule }, async ({ path }) => ({
              contents: memoryHeartbeats(await readFile(path, 'utf8')), loader: 'js',
            }))
          },
        }],
      },
      entries: ['index.html'],
      include: [
        'react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime',
        'react-router-dom', '@tanstack/react-query',
      ],
    },
    ssr: {
      noExternal: isSsrBuild ? true : ['react-router', 'react-router-dom'],
      resolve: { conditions: ['module', 'module-sync', 'node', 'development|production'] },
    },
    server: {
      host: '0.0.0.0',
      ...productServer,
      headers: securityHeaders,
      proxy: apiProxy(authApiTarget),
      watch: {
        // Rename-on-save editors race chokidar's fs.watch on Windows: the
        // watch lands on a file mid-replace and the server dies with EBUSY.
        // Polling sidesteps fs.watch entirely — reliable on Windows.
        usePolling: true,
        interval: 300,
        ignored: [
          '**/*.TMP', '**/*.tmp', '**/*.tmpdir/**', '**/~*',
          '**/backend/**', '**/ml/**', '**/reverse-engineering/**', '**/.tools/**',
          '**/integration/upstream-lock.json',
        ],
      },
    },
    preview: {
      ...productServer,
      headers: cspForRealm(productionSecurityHeaders, firebase),
      // The invitation-realm journey gate runs a second registered backend on
      // 3002; previews default to the production test app on 3001.
      proxy: apiProxy(process.env.VITE_PREVIEW_API_TARGET || authApiTarget),
    },
    build: {
      manifest: !isSsrBuild,
      copyPublicDir: !isSsrBuild,
      target: 'esnext',
      cssCodeSplit: true,
      chunkSizeWarningLimit: 600,
      // Minify with esbuild for speed and smaller output
      minify: isProd ? 'esbuild' : false,
      // Use esbuild for CSS minification (faster than postcss)
      cssMinify: isProd ? 'esbuild' : true,
      // Reduce unused CSS by enabling dead code elimination
      commonjsOptions: {
        include: [/node_modules/],
      },
      // Optimize rollup output
      rollupOptions: {
        output: {
          ...(isSsrBuild ? { format: 'cjs', inlineDynamicImports: true } : { manualChunks(id) {
            // F-16-F4 / F-27 / F-28: shared copy modules flipped between their
            // own chunks and merges into neighbouring chunks between builds
            // (organizationAuthorCopy, then homeCopy/learningCopy/
            // dailyPlanService on later builds), which made the fail-closed
            // chunk budget fail on unrelated lanes. Every src/lib copy module
            // is pinned to a name-stable chunk: routes still load only the
            // copies they import, and the structure is deterministic.
            const copyMatch = id.match(/[\\/]src[\\/]lib[\\/]([A-Za-z0-9_]+Copy)\.js$/);
            if (copyMatch) {
              return copyMatch[1];
            }
            if (id.includes('node_modules')) {
              if (id.includes('recharts')) {
                return 'vendor-charts';
              }
              if (id.includes('framer-motion')) {
                return 'vendor-motion';
              }
              // Keep icons together to avoid a request per shared glyph.
              // Let the router and Radix follow their importers. Forcing
              // both into vendor groups made every entry fetch lazy UI code.
              if (id.includes('lucide-react')) {
                return 'vendor-icons';
              }
              /* No catch-all: every remaining node_modules module follows its
               * importers. The catch-all used to drag async-only packages
               * (the react-markdown/remark stack used only by the lazy
               * CourseViewer and Ask surfaces) into the initial vendor chunk,
               * so every landing visit downloaded ~84KB of markdown
               * machinery it never executes before first paint. With natural
               * chunking those modules load with the surfaces that use them. */
            }
          } }),
          // Ensure async chunks get inline dynamic imports
          chunkFileNames: 'assets/[name]-[hash].js',
          entryFileNames: isSsrBuild ? 'entry-server.cjs' : 'assets/[name]-[hash].js',
          assetFileNames: ({ name }) => {
            if (/\.(gif|jpe?g|png|webp|svg)$/.test(name || '')) return 'assets/images/[name]-[hash][extname]';
            return 'assets/[name]-[hash][extname]';
          },
        },
      },
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
  }
})
