import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config'

// Generates the app icons (Android, iOS, maskable, favicon) from public/icon.svg.
// Re-run with `npm run icons` after changing the logo.
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background: '#16324f' } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background: '#16324f' } },
  },
  images: ['public/icon.svg'],
})
