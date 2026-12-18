import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: [
      'src/seo/**/*.test.ts',
      'src/hooks/**/*.test.ts',
      'src/scene/bookSwipe.test.ts',
      'src/scene/textureRemapClient.test.ts',
      'src/scene/staticNormalBatch.test.ts',
      'src/scene/planarMirrors.test.ts',
      'src/scene/progressiveTextures.test.ts',
      'scripts/**/*.test.ts',
    ],
  },
});
