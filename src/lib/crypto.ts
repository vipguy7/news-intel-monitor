import type { CipherEnvelope } from '../types.ts';

const PBKDF2_ITERATIONS = 100_000;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) {
    throw new Error('Web Crypto API is unavailable in this environment.');
  }
  return c.subtle;
}

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const subtle = getSubtle();
  const enc = new TextEncoder();
  const baseKey = await subtle.importKey('raw', enc.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Encrypts any JSON-serializable object client-side using AES-256-GCM
 * with a PBKDF2-SHA256 derived key and per-record random salt and IV.
 */
export async function encryptPayload<T>(payload: T, passphrase: string): Promise<string> {
  if (!passphrase || passphrase.length < 6) {
    throw new Error('Vault passphrase must be at least 6 characters.');
  }
  const subtle = getSubtle();
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuffer = await subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, encoded);

  const envelope: CipherEnvelope = {
    v: 1,
    alg: 'AES-GCM-256',
    iv: bytesToBase64(iv),
    salt: bytesToBase64(salt),
    ct: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
  return JSON.stringify(envelope);
}

/**
 * Decrypts an AES-256-GCM CipherEnvelope JSON string using the in-memory passphrase.
 */
export async function decryptPayload<T>(serializedEnvelope: string, passphrase: string): Promise<T> {
  if (!passphrase) {
    throw new Error('Vault is locked. Enter your passphrase to decrypt records.');
  }
  const parsed = JSON.parse(serializedEnvelope) as Partial<CipherEnvelope>;
  if (parsed.v !== 1 || parsed.alg !== 'AES-GCM-256' || !parsed.iv || !parsed.salt || !parsed.ct) {
    throw new Error('Unsupported or malformed encrypted envelope.');
  }
  const subtle = getSubtle();
  const salt = base64ToBytes(parsed.salt);
  const iv = base64ToBytes(parsed.iv);
  const ct = base64ToBytes(parsed.ct);
  const key = await deriveKey(passphrase, salt);
  const plainBuffer = await subtle.decrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, ct as BufferSource);
  return JSON.parse(new TextDecoder().decode(plainBuffer)) as T;
}

/**
 * Creates a deterministic SHA-256 verifier hash of a passphrase (with a random salt)
 * so we can detect wrong passphrases immediately without storing the passphrase.
 */
export async function hashPassphraseVerifier(passphrase: string, existingSalt?: string): Promise<string> {
  const subtle = getSubtle();
  const salt = existingSalt
    ? base64ToBytes(existingSalt)
    : globalThis.crypto.getRandomValues(new Uint8Array(16));
  const data = new TextEncoder().encode(`${bytesToBase64(salt)}:${passphrase}`);
  const digest = await subtle.digest('SHA-256', data);
  return `${bytesToBase64(salt)}.${bytesToBase64(new Uint8Array(digest))}`;
}

export async function verifyPassphrase(passphrase: string, verifier: string): Promise<boolean> {
  const parts = verifier.split('.');
  if (parts.length !== 2) return false;
  const computed = await hashPassphraseVerifier(passphrase, parts[0]);
  return computed === verifier;
}
