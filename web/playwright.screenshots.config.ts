import base from './playwright.config'

// `npm run screenshots`: a full-page picture of every page, light and dark, desktop and phone.
process.env.PW_SCREENSHOTS = '1'
export default { ...base, testIgnore: undefined, testMatch: '**/screenshots.spec.ts' }
