import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/**
 * Modes: `pages` plays videos in the page, `artifact` links out (its sandbox blocks iframes).
 * `fixture` replaces model, data and content strings with the fake ones in `tests/fixtures`; it is never released.
 */
export default defineConfig(({ mode }) => {
  const fixture = mode === 'fixture';
  // MG_PUBLIC lets a developer try another model folder without copying it into the repository.
  const publicDir = process.env.MG_PUBLIC ?? at(fixture ? 'tests/fixtures/public' : 'public');
  const model = `${publicDir}/models/body.glb`;
  return {
    base: './',
    publicDir,
    plugins: [react()],
    resolve: {
      alias: {
        '@content': at(fixture ? 'tests/fixtures/data' : 'data'),
        '@locales': at(fixture ? 'tests/fixtures/locales' : 'locales'),
      },
    },
    define: {
      __EMBED_VIDEO__: JSON.stringify(mode !== 'artifact'),
      __MODEL_BYTES__: JSON.stringify(existsSync(model) ? statSync(model).size : 0),
    },
    build: {
      outDir: fixture ? at('.cache/fixture') : at(`dist/${mode === 'artifact' ? 'artifact' : 'pages'}`),
      emptyOutDir: true,
      target: 'es2023',
      chunkSizeWarningLimit: 900,
    },
    test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' as const },
  };
});
