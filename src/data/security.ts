/**
 * Segurança local: hash de PIN (PBKDF2-SHA256), backup criptografado (AES-256-GCM com
 * chave derivada de senha via PBKDF2, 310 000 iterações) e desbloqueio por Face ID/Touch ID
 * via WebAuthn (chave de acesso do próprio aparelho). Sem servidor.
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

export function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(new ArrayBuffer(n)));
}

const PIN_ITER = 200_000;
const BACKUP_ITER = 310_000;

async function pbkdf2(secret: string, salt: Uint8Array<ArrayBuffer>, iterations: number, bits = 256): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, bits);
}

export async function hashPin(pin: string, saltB64?: string): Promise<{ hash: string; salt: string }> {
  const salt = saltB64 ? fromB64(saltB64) : randomBytes(16);
  const bits = await pbkdf2(pin, salt, PIN_ITER);
  return { hash: toB64(bits), salt: toB64(salt) };
}

/** Comparação em tempo constante. */
export async function verifyPin(pin: string, hash: string, salt: string): Promise<boolean> {
  const { hash: h } = await hashPin(pin, salt);
  if (h.length !== hash.length) return false;
  let diff = 0;
  for (let i = 0; i < h.length; i++) diff |= h.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}

export interface EncryptedBackup {
  format: 'forge-backup-encrypted';
  version: 1;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  data: string; // base64
}

async function backupKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptJSON(payload: unknown, password: string): Promise<EncryptedBackup> {
  if (password.length < 8) throw new Error('Use uma senha de backup com pelo menos 8 caracteres.');
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await backupKey(password, salt, BACKUP_ITER);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(payload)));
  return {
    format: 'forge-backup-encrypted',
    version: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: BACKUP_ITER, salt: toB64(salt) },
    cipher: { name: 'AES-GCM', iv: toB64(iv) },
    data: toB64(ct),
  };
}

export async function decryptJSON<T = unknown>(b: EncryptedBackup, password: string): Promise<T> {
  if (b.format !== 'forge-backup-encrypted') throw new Error('Arquivo não é um backup criptografado do FORGE.');
  const key = await backupKey(password, fromB64(b.kdf.salt), b.kdf.iterations);
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(b.cipher.iv) }, key, fromB64(b.data));
    return JSON.parse(dec.decode(pt)) as T;
  } catch {
    throw new Error('Senha incorreta ou arquivo corrompido.');
  }
}

// ---------- Face ID / Touch ID via WebAuthn (somente local) ----------
export function webauthnAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.PublicKeyCredential && !!navigator.credentials;
}

export async function platformAuthenticatorAvailable(): Promise<boolean> {
  if (!webauthnAvailable()) return false;
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

/** Cria uma chave de acesso local usada apenas como “trava de tela”. */
export async function registerBiometric(): Promise<string> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: 'FORGE', id: location.hostname },
      user: { id: randomBytes(16), name: 'forge-local', displayName: 'FORGE (desbloqueio local)' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60_000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error('Cadastro cancelado.');
  return toB64(cred.rawId);
}

export async function verifyBiometric(credentialId: string): Promise<boolean> {
  try {
    const res = await navigator.credentials.get({
      publicKey: {
        challenge: randomBytes(32),
        allowCredentials: [{ type: 'public-key', id: fromB64(credentialId) }],
        userVerification: 'required',
        timeout: 60_000,
        rpId: location.hostname,
      },
    });
    return !!res;
  } catch {
    return false;
  }
}

/** SHA-256 hex (integridade de arquivos de backup). */
export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
