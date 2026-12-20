// Encrypted private task blocks using Web Crypto API (PBKDF2-SHA256 + AES-256-GCM)

const ENC_TOKEN_RE = /(?:\[\s*enc\s*::\s*([A-Za-z0-9+/=_-]+)\s*\]|\\?\{enc:([A-Za-z0-9+/=_-]+)\})/;
const PBKDF2_ITERS = 200_000;

let sessionPassphrase: string | null = null;
const decryptedCache = new Map<string, string>(); // token -> plaintext

export function hasSessionPassphrase(): boolean {
  return Boolean(sessionPassphrase);
}

export function clearSessionPassphrase(): void {
  sessionPassphrase = null;
  decryptedCache.clear();
}

export function setSessionPassphrase(pass: string): void {
  sessionPassphrase = pass;
}

export function getCachedDecryption(token: string): string | undefined {
  return decryptedCache.get(token);
}

export function extractEncToken(text: string): { token: string; full: string } | null {
  const m = text.match(ENC_TOKEN_RE);
  if (!m) return null;
  return { token: m[1] || m[2], full: m[0] };
}

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const norm = b64.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(norm);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: PBKDF2_ITERS, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptPayload(plaintext: string, passphrase: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const data = new TextEncoder().encode(plaintext);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data));
  // Format: [version=1][16-byte salt][12-byte iv][ciphertext+tag]
  const combined = new Uint8Array(1 + 16 + 12 + cipher.length);
  combined[0] = 1;
  combined.set(salt, 1);
  combined.set(iv, 17);
  combined.set(cipher, 29);
  const b64 = toBase64(combined);
  decryptedCache.set(b64, plaintext);
  return `[ enc:: ${b64} ]`;
}

export async function decryptPayload(input: string, passphrase: string): Promise<string> {
  const b64Token = extractEncToken(input)?.token ?? input.trim();
  const cached = decryptedCache.get(b64Token);
  if (cached !== undefined && sessionPassphrase === passphrase) {
    return cached;
  }
  const bytes = fromBase64(b64Token);
  if (bytes.length < 30 || bytes[0] !== 1) {
    throw new Error("Unsupported encrypted payload format");
  }
  const salt = bytes.slice(1, 17);
  const iv = bytes.slice(17, 29);
  const cipher = bytes.slice(29);
  const key = await deriveKey(passphrase, salt);
  const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher);
  const plain = new TextDecoder().decode(plainBuf);
  decryptedCache.set(b64Token, plain);
  return plain;
}

export async function unlockDocumentTokens(content: string, passphrase: string): Promise<number> {
  const re = /(?:\[\s*enc\s*::\s*([A-Za-z0-9+/=_-]+)\s*\]|\\?\{enc:([A-Za-z0-9+/=_-]+)\})/g;
  const tokens = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    tokens.add(m[1] || m[2]);
  }
  let unlocked = 0;
  let lastErr: unknown = null;
  for (const tok of tokens) {
    try {
      await decryptPayload(tok, passphrase);
      unlocked += 1;
    } catch (err) {
      lastErr = err;
    }
  }
  if (tokens.size > 0 && unlocked === 0 && lastErr) {
    throw new Error("Incorrect passphrase");
  }
  sessionPassphrase = passphrase;
  return unlocked;
}

const TASK_PREFIX_RE = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[[ xXdD\-\/]\]\s*)([\s\S]*)$/;

export async function encryptTaskLine(line: string, passphrase: string): Promise<string> {
  const m = line.match(TASK_PREFIX_RE);
  if (!m) {
    const tok = await encryptPayload(line.trim(), passphrase);
    return `${tok} {.private}`;
  }
  const [, prefix, body] = m;
  if (ENC_TOKEN_RE.test(body)) {
    return line; // already encrypted
  }
  const cleanBody = body.replace(/\s*\\?\{\.?(?:private|hide)\}\s*/gi, " ").trim();
  const tok = await encryptPayload(cleanBody, passphrase);
  return `${prefix}${tok} {.private}`;
}

export async function decryptTaskLine(line: string, passphrase: string): Promise<string> {
  const found = extractEncToken(line);
  if (!found) return line;
  const plain = await decryptPayload(found.token, passphrase);
  return line.replace(found.full, plain);
}
