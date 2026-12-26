import type { Id } from '../types'

// Fingerprint / face unlock for profiles (WebAuthn). The device does the check; the app only gets a
// signed "it's them" that the server verifies. The fingerprint or face never leaves the device.
//
// Each profile turns it on for the device in hand. This device remembers which profiles it can open
// this way, so the profile screen knows when to offer it.

/** Options from the server plus a sealed copy to send back with the device's answer. */
export interface BiometricChallenge {
  options: Record<string, unknown>
  state: string
}

export interface BiometricDevice {
  id: string
  deviceName: string
  createdAt: string
  lastUsedAt?: string | null
  /** The device key's public id (base64url). */
  credentialId: string
}

// ---------------------------------------------------------------- Can this device do it?

const isIpAddress = (host: string) => /^[\d.]+$/.test(host) || host.includes(':')

/** True when this device has a fingerprint, face or screen-lock check the browser can use. */
export async function biometricAvailable(): Promise<boolean> {
  // Browsers only allow it on a secure page with a real host name (localhost counts; 127.0.0.1 doesn't).
  if (!window.isSecureContext || isIpAddress(location.hostname)) return false
  if (typeof PublicKeyCredential === 'undefined' || !PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable) return false
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
  } catch {
    return false
  }
}

type Platform = 'ios' | 'android' | 'mac' | 'windows' | 'other'

function platform(): Platform {
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Android/.test(ua)) return 'android'
  if (/Macintosh/.test(ua)) return 'mac'
  if (/Windows/.test(ua)) return 'windows'
  return 'other'
}

/** What to call it on this device, e.g. "Face ID or Touch ID". */
export function biometricName(): string {
  switch (platform()) {
    case 'ios':
      return 'Face ID or Touch ID'
    case 'mac':
      return 'Touch ID'
    case 'windows':
      return 'Windows Hello'
    default:
      return 'fingerprint or face'
  }
}

/** A name for this device in the list of devices, e.g. "iPhone" or "Android phone". */
export function deviceName(): string {
  const ua = navigator.userAgent
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad'
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet'
  if (/Macintosh/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'Windows computer'
  if (/CrOS/.test(ua)) return 'Chromebook'
  return 'This device'
}

// ---------------------------------------------------------------- What this device remembers

interface Enrolled {
  /** The device's row on the server (to remove it). */
  deviceId: string
  credentialId: string
}

const enrolledKey = (accountId: Id, profileId: Id) => `life-maintenance:biometric:${accountId}:${profileId}`

export function enrolledHere(accountId: Id, profileId: Id): Enrolled | null {
  try {
    return JSON.parse(localStorage.getItem(enrolledKey(accountId, profileId)) ?? 'null') as Enrolled | null
  } catch {
    return null
  }
}

export function rememberEnrolled(accountId: Id, profileId: Id, e: Enrolled) {
  localStorage.setItem(enrolledKey(accountId, profileId), JSON.stringify(e))
}

export function forgetEnrolled(accountId: Id, profileId: Id) {
  localStorage.removeItem(enrolledKey(accountId, profileId))
}

// ---------------------------------------------------------------- JSON <-> what the browser wants

const toBytes = (b64url: string) => {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(b64url.length / 4) * 4, '=')
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

export const toB64url = (buf: ArrayBuffer | ArrayBufferView) => {
  const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Drops nulls (older browsers reject null where a value is optional). */
function clean<T>(v: T): T {
  if (Array.isArray(v)) return v.map(clean) as T
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => [k, clean(x)])) as T
  return v
}

type Json = Record<string, unknown>
const descriptors = (list: unknown): PublicKeyCredentialDescriptor[] =>
  ((list as Json[] | undefined) ?? []).map((d) => ({ ...d, type: 'public-key', id: toBytes(d.id as string) }))

function creationOptions(json: Json): CredentialCreationOptions {
  const o = clean(json)
  return {
    publicKey: {
      ...(o as unknown as PublicKeyCredentialCreationOptions),
      challenge: toBytes(o.challenge as string),
      user: { ...(o.user as Json), id: toBytes((o.user as Json).id as string) } as unknown as PublicKeyCredentialUserEntity,
      excludeCredentials: descriptors(o.excludeCredentials),
    },
  }
}

function requestOptions(json: Json): CredentialRequestOptions {
  const o = clean(json)
  return {
    publicKey: {
      ...(o as unknown as PublicKeyCredentialRequestOptions),
      challenge: toBytes(o.challenge as string),
      allowCredentials: descriptors(o.allowCredentials),
    },
  }
}

function attestationJson(c: PublicKeyCredential) {
  const r = c.response as AuthenticatorAttestationResponse
  return {
    id: c.id,
    rawId: toB64url(c.rawId),
    type: c.type,
    response: { clientDataJSON: toB64url(r.clientDataJSON), attestationObject: toB64url(r.attestationObject), transports: r.getTransports?.() ?? [] },
    clientExtensionResults: c.getClientExtensionResults?.() ?? {},
  }
}

function assertionJson(c: PublicKeyCredential) {
  const r = c.response as AuthenticatorAssertionResponse
  return {
    id: c.id,
    rawId: toB64url(c.rawId),
    type: c.type,
    response: {
      authenticatorData: toB64url(r.authenticatorData),
      clientDataJSON: toB64url(r.clientDataJSON),
      signature: toB64url(r.signature),
      userHandle: r.userHandle ? toB64url(r.userHandle) : null,
    },
    clientExtensionResults: c.getClientExtensionResults?.() ?? {},
  }
}

// ---------------------------------------------------------------- The two device prompts

export class BiometricCancelled extends Error {
  constructor() {
    super('Cancelled.')
  }
}

/** The device already holds a key for this profile: from an earlier setup, or copied from a backup (Google / iCloud). */
export class BiometricAlreadyHere extends Error {
  constructor() {
    super('This device already has a key for your profile.')
  }
}

/** The device said no: the person cancelled, the prompt timed out, or the page wasn't allowed to ask. */
const cancelled = (e: unknown) => e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'AbortError')

/** Asks the device to make a key for this profile (shows the fingerprint / face prompt). */
export async function createCredential(challenge: BiometricChallenge) {
  try {
    const c = (await navigator.credentials.create(creationOptions(challenge.options))) as PublicKeyCredential | null
    if (!c) throw new BiometricCancelled()
    return attestationJson(c)
  } catch (e) {
    if (cancelled(e)) throw new BiometricCancelled()
    if (e instanceof DOMException && e.name === 'InvalidStateError') throw new BiometricAlreadyHere()
    throw e
  }
}

/** Asks the device to sign the challenge (shows the fingerprint / face prompt). */
export async function getAssertion(challenge: BiometricChallenge) {
  try {
    const c = (await navigator.credentials.get(requestOptions(challenge.options))) as PublicKeyCredential | null
    if (!c) throw new BiometricCancelled()
    return assertionJson(c)
  } catch (e) {
    if (cancelled(e)) throw new BiometricCancelled()
    throw e
  }
}

export type AttestationJson = ReturnType<typeof attestationJson>
export type AssertionJson = ReturnType<typeof assertionJson>

// ---------------------------------------------------------------- Turning it on for this device

/** The calls turning it on needs (the profile backend's biometric part). */
interface Enroller {
  registerOptions(id: Id): Promise<BiometricChallenge>
  register(id: Id, state: string, response: AttestationJson, deviceName: string): Promise<{ id: string; credentialId: string }>
  unlockOptions(id: Id): Promise<BiometricChallenge>
  unlock(id: Id, state: string, response: AssertionJson): Promise<unknown>
  devices(id: Id): Promise<BiometricDevice[]>
}

/**
 * Turns on fingerprint / face unlock for an open profile on this device (shows the device prompt).
 * A phone that already holds a key for the profile, such as one restored from a Google or iCloud backup,
 * or this device after its storage was cleared, is recognised with one more touch instead of failing.
 */
export async function enrollThisDevice(b: Enroller, accountId: Id, profileId: Id): Promise<'added' | 'recognised'> {
  try {
    const challenge = await b.registerOptions(profileId)
    const response = await createCredential(challenge)
    const added = await b.register(profileId, challenge.state, response, deviceName())
    rememberEnrolled(accountId, profileId, { deviceId: added.id, credentialId: added.credentialId })
    return 'added'
  } catch (e) {
    if (!(e instanceof BiometricAlreadyHere)) throw e
  }
  // Find out which of the profile's keys this device has, and check it really works here.
  const challenge = await b.unlockOptions(profileId)
  const response = await getAssertion(challenge)
  await b.unlock(profileId, challenge.state, response)
  const device = (await b.devices(profileId)).find((d) => d.credentialId === response.rawId)
  if (!device) throw new Error("Couldn't turn it on. Try again.")
  rememberEnrolled(accountId, profileId, { deviceId: device.id, credentialId: device.credentialId })
  return 'recognised'
}
