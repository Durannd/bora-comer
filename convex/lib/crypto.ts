// Cofre das chaves dos clientes: AES-256-GCM via Web Crypto (funciona no runtime do Convex e no Node).
// A chave mestra vem de INTEGRATIONS_KEY (base64 de 32 bytes) e nunca sai do servidor.
import { arrayBufferToBase64 } from "./base64";

const DECODE: Record<string, number> = Object.fromEntries(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".split("").map((c, i) => [c, i]),
);

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const clean = b64.trim().replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (/[^A-Za-z0-9+/]/.test(clean)) throw new Error("Base64 inválido.");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let j = 0;
  for (const ch of clean) {
    buffer = (buffer << 6) | DECODE[ch];
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[j++] = (buffer >> bits) & 0xff;
    }
  }
  return out.slice(0, j);
}

export const MISSING_KEY_MESSAGE =
  "O cofre de chaves não está configurado no servidor (INTEGRATIONS_KEY). Peça para a equipe configurar antes de salvar chaves.";

async function importKey(masterKeyB64: string | undefined): Promise<CryptoKey> {
  if (!masterKeyB64) throw new Error(MISSING_KEY_MESSAGE);
  const raw = base64ToBytes(masterKeyB64);
  if (raw.length !== 32) throw new Error("INTEGRATIONS_KEY precisa ter 32 bytes em base64 (ex.: openssl rand -base64 32).");
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

const encoder = new TextEncoder();

/**
 * Cifra um segredo. `context` (ex.: "<businessId>:<provider>") entra como dado autenticado:
 * um ciphertext copiado para outra linha/negócio não decifra.
 */
export async function encryptSecret(
  plaintext: string,
  masterKeyB64: string | undefined,
  context: string,
): Promise<{ cipherText: string; iv: string }> {
  const key = await importKey(masterKeyB64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(context) },
    key,
    encoder.encode(plaintext),
  );
  return { cipherText: arrayBufferToBase64(cipher), iv: arrayBufferToBase64(iv.buffer) };
}

export async function decryptSecret(
  payload: { cipherText: string; iv: string },
  masterKeyB64: string | undefined,
  context: string,
): Promise<string> {
  const key = await importKey(masterKeyB64);
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(payload.iv), additionalData: encoder.encode(context) },
      key,
      base64ToBytes(payload.cipherText),
    );
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error("Não deu para abrir a chave salva (cofre trocado ou dado corrompido). Cole a chave de novo.");
  }
}

/** Últimos 4 caracteres para o dono reconhecer a chave, sem expor o resto. */
export function last4(secret: string): string {
  const s = secret.trim();
  return s.length <= 4 ? "••••" : s.slice(-4);
}
