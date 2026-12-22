// Android (maskable) and iPhone icons need a background that fills the whole square: the phone cuts its own
// shape. They're rendered from public/icon-fullbleed.svg, after pwa-assets-generator has made the rest.
import sharp from 'sharp'

const src = 'public/icon-fullbleed.svg'
await sharp(src, { density: 300 }).resize(512, 512).png().toFile('public/maskable-icon-512x512.png')
await sharp(src, { density: 300 }).resize(180, 180).png().toFile('public/apple-touch-icon-180x180.png')
console.log('Full-bleed maskable and apple icons written')
