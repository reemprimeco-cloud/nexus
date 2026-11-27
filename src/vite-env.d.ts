/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  /** Set only by vite.preview.config.ts (single-file shareable preview). */
  readonly VITE_PREVIEW?: string;
  /** Set for the publicly hosted demo build (`npm run build:public`). */
  readonly VITE_PUBLIC_DEMO?: string;
}
