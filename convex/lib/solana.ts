// Primitivas Solana Pay sem dependências: URL do QR e validação jsonParsed da transação.
// A referência é só uma chave pública única de reconciliação — nunca existe chave privada no Ravi.
import { corta } from "./text";

export type SolanaCluster = "mainnet" | "devnet";
export type PaymentToken = "SOL" | "USDC";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const B58_DECODE = new Map<string, number>(Array.from(B58, (char, index) => [char, index]));
const ZERO = BigInt(0);
const TEN = BigInt(10);
const BYTE = BigInt(256);
const FIFTY_EIGHT = BigInt(58);

export const SOL_DECIMALS = 9;
export const USDC_DECIMALS = 6;
export const USDC_MINT_MAINNET = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDC_MINT_DEVNET = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
export const USDC_MINT = {
  mainnet: USDC_MINT_MAINNET,
  devnet: USDC_MINT_DEVNET,
} as const;

export function usdcMint(cluster: SolanaCluster): string {
  return USDC_MINT[cluster];
}

/** Base58 com zeros à esquerda preservados como "1". */
export function base58Encode(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  let value = ZERO;
  for (const byte of bytes) value = value * BYTE + BigInt(byte);
  let out = "";
  while (value > ZERO) {
    out = B58[Number(value % FIFTY_EIGHT)] + out;
    value /= FIFTY_EIGHT;
  }
  return "1".repeat(zeros) + out;
}

/** Retorna null em vez de throw: endereços e referências vêm de input não confiável. */
export function base58Decode(text: string): Uint8Array | null {
  if (text.length === 0) return new Uint8Array();
  let zeros = 0;
  while (zeros < text.length && text[zeros] === "1") zeros++;
  let value = ZERO;
  for (let index = 0; index < text.length; index++) {
    const digit = B58_DECODE.get(text[index]);
    if (digit === undefined) return null;
    value = value * FIFTY_EIGHT + BigInt(digit);
  }
  let hex = value.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const payloadLength = value === ZERO ? 0 : hex.length / 2;
  const payload = new Uint8Array(payloadLength);
  for (let index = 0; index < payload.length; index++) payload[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  const out = new Uint8Array(zeros + payload.length);
  out.set(payload, zeros);
  return out;
}

export type PublicKeyValidation = { valid: true } | { valid: false; reason: string };

export function validateSolanaPublicKey(value: unknown): PublicKeyValidation {
  if (typeof value !== "string") return { valid: false, reason: "expected a base58 string" };
  if (value.length < 32 || value.length > 44) return { valid: false, reason: "public keys encode exactly 32 bytes" };
  const decoded = base58Decode(value);
  if (!decoded) return { valid: false, reason: "invalid base58 characters" };
  if (decoded.length !== 32) return { valid: false, reason: "public keys encode exactly 32 bytes" };
  return { valid: true };
}

export function isSolanaAddress(value: unknown): value is string {
  return validateSolanaPublicKey(value).valid;
}

export const isSolanaPublicKey = isSolanaAddress;
export const isValidSolanaPublicKey = isSolanaAddress;

/** Referência Solana Pay: 32 bytes aleatórios; não precisa existir como conta onchain. */
export function newReferenceKey(): string {
  const webCrypto = (globalThis as { crypto?: Crypto }).crypto;
  if (!webCrypto?.getRandomValues) throw new Error("crypto.getRandomValues is not available in this runtime");
  const bytes = new Uint8Array(32);
  webCrypto.getRandomValues(bytes);
  return base58Encode(bytes);
}

export const generateReference = newReferenceKey;
export const generateSolanaPayReference = newReferenceKey;

/** Mensagem canônica assinada pela carteira no link de conexão. O código de uso único liga a assinatura ao negócio. */
export function walletLinkMessage(code: string, address: string): string {
  return `Ravi Close: conectar carteira\ncodigo:${code}\nendereco:${address}`;
}

/** Mensagem da conexão direta autenticada. O businessId evita replay entre lojas e o timestamp limita reuso da assinatura. */
export function walletDirectMessage(businessId: string, address: string, signedAt: number): string {
  return `Ravi Close: conectar carteira\nnegocio:${businessId}\nendereco:${address}\nassinada-em:${signedAt}`;
}

function assertDecimals(decimals: number): void {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) throw new Error("decimals must be an integer between 0 and 255");
}

function pow10(decimals: number): bigint {
  let out = BigInt(1);
  for (let index = 0; index < decimals; index++) out *= TEN;
  return out;
}

const DECIMAL_RE = /^\d+(?:\.\d+)?$/;

function decimalText(amount: string): string {
  const text = amount.trim();
  if (!DECIMAL_RE.test(text)) throw new Error("amount must be a non-negative decimal string without scientific notation");
  return text;
}

/** Decimal em unidades de usuário ("0.01") → unidades-base inteiras, sem passar por float. */
export function decimalToBaseUnits(amount: string, decimals: number): bigint {
  assertDecimals(decimals);
  const text = decimalText(amount);
  const [whole, fraction = ""] = text.split(".");
  if (fraction.length > decimals) throw new Error(`amount has more than ${decimals} decimal places`);
  const paddedFraction = fraction.padEnd(decimals, "0");
  return BigInt(whole) * pow10(decimals) + (paddedFraction ? BigInt(paddedFraction) : ZERO);
}

export type BaseUnitsInput = bigint | number | string;

function asNonnegativeInteger(value: unknown): bigint | undefined {
  if (typeof value === "bigint") return value >= ZERO ? value : undefined;
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : undefined;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) return BigInt(value.trim());
  return undefined;
}

function readBaseUnits(value: BaseUnitsInput): bigint {
  const parsed = asNonnegativeInteger(value);
  if (parsed === undefined) throw new Error("base units must be a non-negative integer");
  return parsed;
}

/** Inverso exato de decimalToBaseUnits, com zeros finais removidos. */
export function baseUnitsToDecimal(value: BaseUnitsInput, decimals: number): string {
  assertDecimals(decimals);
  const amount = readBaseUnits(value);
  const unit = pow10(decimals);
  const whole = amount / unit;
  const rest = amount % unit;
  if (decimals === 0 || rest === ZERO) return whole.toString();
  return `${whole}.${rest.toString().padStart(decimals, "0").replace(/0+$/, "")}`;
}

export function solToLamports(amountSol: string): bigint {
  return decimalToBaseUnits(amountSol, SOL_DECIMALS);
}

export function usdcToBaseUnits(amountUsdc: string): bigint {
  return decimalToBaseUnits(amountUsdc, USDC_DECIMALS);
}

export type SolanaPayUrlInput = {
  recipient: string;
  /** Decimal em unidade de usuário (SOL ou token), nunca lamports/base units. Omitir pede o valor na carteira. */
  amount?: string | number;
  splToken?: string;
  reference?: string | string[];
  label?: string;
  message?: string;
  memo?: string;
  /** Casas decimais do mint. Sem spl-token usa 9; USDC conhecido usa 6. */
  decimals?: number;
};

function amountText(amount: string | number): string {
  if (typeof amount === "number") {
    if (!Number.isFinite(amount) || amount < 0) throw new Error("amount must be a finite non-negative number");
    return decimalText(String(amount));
  }
  return decimalText(amount);
}

function assertKey(value: unknown, field: string): asserts value is string {
  const checked = validateSolanaPublicKey(value);
  if (!checked.valid) throw new Error(`invalid ${field}: ${checked.reason}`);
}

/** URL transfer request da especificação Solana Pay. `amount` está em unidades de usuário. */
export function solanaPayUrl(input: SolanaPayUrlInput): string {
  assertKey(input.recipient, "recipient");
  if (input.splToken !== undefined) assertKey(input.splToken, "spl-token");
  const references = input.reference === undefined ? [] : Array.isArray(input.reference) ? input.reference : [input.reference];
  for (const reference of references) assertKey(reference, "reference");
  if (input.decimals !== undefined) assertDecimals(input.decimals);

  const query = new URLSearchParams();
  if (input.amount !== undefined) {
    const amount = amountText(input.amount);
    const knownUsdc = input.splToken === USDC_MINT_MAINNET || input.splToken === USDC_MINT_DEVNET;
    const decimals = input.decimals ?? (input.splToken === undefined ? SOL_DECIMALS : knownUsdc ? USDC_DECIMALS : undefined);
    if (decimals !== undefined) decimalToBaseUnits(amount, decimals);
    query.append("amount", amount);
  }
  if (input.splToken !== undefined) query.append("spl-token", input.splToken);
  for (const reference of references) query.append("reference", reference);
  if (input.label) query.append("label", input.label);
  if (input.message) query.append("message", input.message);
  if (input.memo) query.append("memo", input.memo);
  const suffix = query.toString();
  return suffix ? `solana:${input.recipient}?${suffix}` : `solana:${input.recipient}`;
}

export const buildSolanaPayTransferUrl = solanaPayUrl;
export const buildSolanaPayUrl = solanaPayUrl;

export type PaymentValidationResult = {
  valid: boolean;
  reasons: string[];
  expectedBaseUnits: bigint;
  receivedBaseUnits: bigint;
  missingBaseUnits: bigint;
};

export type SolTransferExpectation = {
  recipient: string;
  reference: string;
  expectedLamports: BaseUnitsInput;
};

export type TokenTransferExpectation = {
  recipient: string;
  reference: string;
  mint: string;
  expectedBaseUnits: BaseUnitsInput;
};

export type SolanaPayValidationExpectation = {
  recipient: string;
  reference: string;
  expectedBaseUnits: BaseUnitsInput;
  mint?: string;
};

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function transactionDocument(raw: unknown): Record<string, unknown> | undefined {
  const root = asRecord(raw);
  if (root && "result" in root) return asRecord(root.result);
  return root;
}

function readAccountKeys(doc: Record<string, unknown> | undefined): { present: boolean; keys: string[]; malformed: number } {
  const transaction = asRecord(doc?.transaction);
  const message = asRecord(transaction?.message);
  const raw = message?.accountKeys;
  if (!Array.isArray(raw)) return { present: false, keys: [], malformed: 0 };
  const keys: string[] = [];
  let malformed = 0;
  for (const item of raw) {
    const key = typeof item === "string" ? item : asRecord(item)?.pubkey;
    if (typeof key === "string" && key) keys.push(key);
    else malformed++;
  }
  return { present: true, keys, malformed };
}

function describe(value: unknown): string {
  let text: string;
  try {
    text = JSON.stringify(value) ?? String(value);
  } catch {
    text = String(value);
  }
  return text.length > 160 ? `${corta(text, 157)}...` : text;
}

function readExpected(value: unknown, label: string, reasons: string[]): bigint {
  const parsed = asNonnegativeInteger(value);
  if (parsed === undefined) {
    reasons.push(`invalid_${label}: expected amount must be a non-negative integer in base units`);
    return ZERO;
  }
  return parsed;
}

function checkCommon(
  raw: unknown,
  recipient: unknown,
  reference: unknown,
  expected: unknown,
  expectedLabel: string,
): {
  meta?: Record<string, unknown>;
  keys: string[];
  keysPresent: boolean;
  recipientValid: boolean;
  referenceValid: boolean;
  expected: bigint;
  reasons: string[];
} {
  const reasons: string[] = [];
  const recipientValid = isSolanaAddress(recipient);
  const referenceValid = isSolanaAddress(reference);
  if (!recipientValid) reasons.push("invalid_recipient: recipient is not a base58-encoded 32-byte public key");
  if (!referenceValid) reasons.push("invalid_reference: reference is not a base58-encoded 32-byte value");
  const expectedAmount = readExpected(expected, expectedLabel, reasons);

  const doc = transactionDocument(raw);
  if (!doc) reasons.push("transaction_missing: expected a jsonParsed getTransaction response object");
  const meta = asRecord(doc?.meta);
  if (!meta) reasons.push("meta_missing: transaction meta is missing");
  else if (meta.err !== null) reasons.push(`meta_err: meta.err is ${describe(meta.err)}, expected null`);

  const keyData = readAccountKeys(doc);
  if (!keyData.present) reasons.push("account_keys_missing: transaction.message.accountKeys is missing");
  if (keyData.present && keyData.keys.length === 0) reasons.push("account_keys_empty: transaction has no readable account keys");
  if (keyData.malformed) reasons.push(`account_keys_malformed: ${keyData.malformed} account key entries have no pubkey`);
  if (referenceValid && keyData.present && typeof reference === "string" && !keyData.keys.includes(reference)) {
    reasons.push(`reference_missing: reference ${reference} is not in transaction accountKeys`);
  }

  return { meta, keys: keyData.keys, keysPresent: keyData.present, recipientValid, referenceValid, expected: expectedAmount, reasons };
}

function finishValidation(reasons: string[], expected: bigint, received: bigint): PaymentValidationResult {
  return {
    valid: reasons.length === 0 && received >= expected,
    reasons,
    expectedBaseUnits: expected,
    receivedBaseUnits: received,
    missingBaseUnits: received >= expected ? ZERO : expected - received,
  };
}

function addInsufficientReason(reasons: string[], received: bigint, expected: bigint, unit: string): void {
  if (received < expected) reasons.push(`insufficient_amount: recipient received ${received} ${unit}, expected at least ${expected}`);
}

/** Valida SOL pelo delta líquido pre/postBalances no índice do recipient em accountKeys. */
export function validateSolTransfer(raw: unknown, expectation: SolTransferExpectation): PaymentValidationResult {
  const common = checkCommon(raw, expectation.recipient, expectation.reference, expectation.expectedLamports, "expected_lamports");
  const reasons = [...common.reasons];
  let received = ZERO;

  if (common.recipientValid && common.keysPresent) {
    const index = common.keys.indexOf(expectation.recipient);
    if (index < 0) {
      reasons.push(`recipient_missing: recipient ${expectation.recipient} is not in transaction accountKeys`);
    } else if (common.meta) {
      const pre = common.meta.preBalances;
      const post = common.meta.postBalances;
      if (!Array.isArray(pre) || !Array.isArray(post)) {
        reasons.push("balances_missing: meta.preBalances/postBalances are missing or are not arrays");
      } else if (index >= pre.length || index >= post.length) {
        reasons.push(`balance_missing: recipient account index ${index} is outside pre/postBalances`);
      } else {
        const before = asNonnegativeInteger(pre[index]);
        const after = asNonnegativeInteger(post[index]);
        if (before === undefined || after === undefined) {
          reasons.push(`invalid_balance: pre/postBalances at recipient index ${index} are not non-negative integers`);
        } else {
          received = after - before;
        }
      }
    }
  }

  addInsufficientReason(reasons, received, common.expected, "lamports");
  return finishValidation(reasons, common.expected, received);
}

function tokenBalanceArray(meta: Record<string, unknown>, field: "preTokenBalances" | "postTokenBalances", reasons: string[]): unknown[] {
  const raw = meta[field];
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    reasons.push(`invalid_${field}: expected an array`);
    return [];
  }
  return raw;
}

function sumTokenBalances(
  entries: unknown[],
  recipient: string,
  mint: string,
  field: "preTokenBalances" | "postTokenBalances",
  reasons: string[],
): { total: bigint; matched: number } {
  let total = ZERO;
  let matched = 0;
  for (const rawEntry of entries) {
    const entry = asRecord(rawEntry);
    if (!entry || entry.owner !== recipient || entry.mint !== mint) continue;
    matched++;
    const tokenAmount = asRecord(entry.uiTokenAmount) ?? asRecord(entry.tokenAmount);
    const amount = asNonnegativeInteger(tokenAmount?.amount);
    if (amount === undefined) {
      reasons.push(`invalid_${field}_amount: token balance amount for owner ${recipient} and mint ${mint} is not a non-negative integer`);
    } else {
      total += amount;
    }
  }
  return { total, matched };
}

/** Valida SPL token somando pre/postTokenBalances do par owner+mint, em unidades-base. */
export function validateTokenTransfer(raw: unknown, expectation: TokenTransferExpectation): PaymentValidationResult {
  const common = checkCommon(raw, expectation.recipient, expectation.reference, expectation.expectedBaseUnits, "expected_base_units");
  const reasons = [...common.reasons];
  const mintValid = isSolanaAddress(expectation.mint);
  if (!mintValid) reasons.push("invalid_mint: mint is not a base58-encoded 32-byte public key");

  let received = ZERO;
  if (common.recipientValid && mintValid && common.meta) {
    const preEntries = tokenBalanceArray(common.meta, "preTokenBalances", reasons);
    const postEntries = tokenBalanceArray(common.meta, "postTokenBalances", reasons);
    const pre = sumTokenBalances(preEntries, expectation.recipient, expectation.mint, "preTokenBalances", reasons);
    const post = sumTokenBalances(postEntries, expectation.recipient, expectation.mint, "postTokenBalances", reasons);
    if (pre.matched + post.matched === 0) {
      reasons.push(`token_balance_missing: no token balance entry for owner ${expectation.recipient} and mint ${expectation.mint}`);
    }
    received = post.total - pre.total;
  }

  addInsufficientReason(reasons, received, common.expected, "base units");
  return finishValidation(reasons, common.expected, received);
}

export type UsdcTransferExpectation = Omit<TokenTransferExpectation, "mint"> & {
  mint?: string;
  cluster?: SolanaCluster;
};

/** USDC por padrão é mainnet; passe cluster:"devnet" ou mint explícito em testes. */
export function validateUsdcTransfer(raw: unknown, expectation: UsdcTransferExpectation): PaymentValidationResult {
  return validateTokenTransfer(raw, {
    recipient: expectation.recipient,
    reference: expectation.reference,
    mint: expectation.mint ?? usdcMint(expectation.cluster ?? "mainnet"),
    expectedBaseUnits: expectation.expectedBaseUnits,
  });
}

export function validateSolanaPayTransaction(raw: unknown, expectation: SolanaPayValidationExpectation): PaymentValidationResult {
  if (expectation.mint !== undefined) {
    return validateTokenTransfer(raw, {
      recipient: expectation.recipient,
      reference: expectation.reference,
      mint: expectation.mint,
      expectedBaseUnits: expectation.expectedBaseUnits,
    });
  }
  return validateSolTransfer(raw, {
    recipient: expectation.recipient,
    reference: expectation.reference,
    expectedLamports: expectation.expectedBaseUnits,
  });
}

export const validateSolTransaction = validateSolTransfer;
export const validateUsdcTransaction = validateUsdcTransfer;
export const validateSolanaPayment = validateSolanaPayTransaction;

export type TransactionValidation = { ok: true; amountBaseUnits: bigint } | { ok: false; reason: string };

function conciseReason(reasons: string[], token: boolean): string {
  const first = reasons[0] ?? "transaction_invalid";
  if (first.startsWith("invalid_expected")) return "valor esperado inválido";
  if (first.startsWith("invalid_recipient")) return "destinatário esperado inválido";
  if (first.startsWith("invalid_reference")) return "referência esperada inválida";
  if (first.startsWith("invalid_mint")) return "mint esperado inválido";
  if (first.startsWith("transaction_missing")) return "transação inválida";
  if (first.startsWith("meta_missing")) return "meta da transação ausente";
  if (first.startsWith("meta_err")) return "transação falhou onchain";
  if (first.startsWith("account_keys")) return "chaves de conta da transação inválidas";
  if (first.startsWith("reference_missing")) return "referência ausente da transação";
  if (first.startsWith("recipient_missing")) return "destinatário ausente da transação";
  if (first.startsWith("token_balance_missing")) return "destinatário/mint não aparecem nos saldos de token";
  if (first.startsWith("insufficient_amount")) return token ? "valor USDC recebido abaixo do esperado" : "valor SOL recebido abaixo do esperado";
  if (first.startsWith("balances") || first.startsWith("balance") || first.startsWith("invalid_balance") || first.startsWith("invalid_pre") || first.startsWith("invalid_post")) {
    return "saldos da transação inválidos";
  }
  return first;
}

/**
 * Veredito curto usado pelo Close. As funções validate* acima expõem o detalhe completo em `reasons`.
 * Aqui: meta.err estritamente null, referência em accountKeys e recipient com delta >= esperado.
 */
export function validatePaymentTransaction(
  raw: unknown,
  expected: { reference: string; recipient: string; mint?: string; expectedBaseUnits: BaseUnitsInput },
): TransactionValidation {
  const detailed = validateSolanaPayTransaction(raw, expected);
  if (detailed.valid) return { ok: true, amountBaseUnits: detailed.receivedBaseUnits };
  return { ok: false, reason: conciseReason(detailed.reasons, expected.mint !== undefined) };
}

function groupInteger(digits: string, separator: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, separator);
}

export type TokenFormatOptions = {
  symbol?: string;
  decimalSeparator?: string;
  thousandsSeparator?: string;
  trimTrailingZeros?: boolean;
};

/** Formatação só para exibição; validação de pagamento continua usando bigint exato. */
export function formatTokenAmount(value: BaseUnitsInput, decimals: number, options: TokenFormatOptions = {}): string {
  assertDecimals(decimals);
  const amount = readBaseUnits(value);
  const unit = pow10(decimals);
  const whole = (amount / unit).toString();
  const rest = amount % unit;
  const rawFraction = decimals === 0 ? "" : rest.toString().padStart(decimals, "0");
  const fraction = options.trimTrailingZeros === false ? rawFraction : rawFraction.replace(/0+$/, "");
  const grouped = groupInteger(whole, options.thousandsSeparator ?? ".");
  const decimalSeparator = options.decimalSeparator ?? ",";
  const text = fraction ? `${grouped}${decimalSeparator}${fraction}` : grouped;
  return options.symbol ? `${text} ${options.symbol}` : text;
}

/** Recebe centavos (R$ 12,34 = 1234) e devolve formato pt-BR. */
export function formatBrl(centavos: BaseUnitsInput): string {
  return `R$ ${formatTokenAmount(centavos, 2, { trimTrailingZeros: false })}`;
}
