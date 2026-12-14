import { describe, expect, it } from "vitest";
import {
  base58Decode,
  base58Encode,
  baseUnitsToDecimal,
  decimalToBaseUnits,
  formatBrl,
  formatTokenAmount,
  isSolanaAddress,
  newReferenceKey,
  solanaPayUrl,
  solToLamports,
  USDC_DECIMALS,
  USDC_MINT,
  USDC_MINT_DEVNET,
  USDC_MINT_MAINNET,
  usdcMint,
  usdcToBaseUnits,
  validatePaymentTransaction,
  validateSolanaPayTransaction,
  validateSolanaPublicKey,
  validateSolTransfer,
  validateTokenTransfer,
  validateUsdcTransfer,
} from "../convex/lib/solana";

const recipient = "4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM";
const reference = "5VERv8NMvzbJMEkV8xnrLkEaWRtM9eKz5FvVh8v7h2xC";
const payer = "mvines9iiHiQTysrwkJjGf2gb9Ex9jXJX8ns3qwf2kN";
const systemProgram = "11111111111111111111111111111111";
const tokenProgram = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

const bn = (value: number | string) => BigInt(value);

type AccountKey = string | { pubkey: string; signer: boolean; writable: boolean; source: string };
type TestTx = {
  meta: {
    err: unknown;
    preBalances: number[];
    postBalances: number[];
    preTokenBalances: unknown[];
    postTokenBalances: unknown[];
  };
  transaction: { message: { accountKeys: AccountKey[] } };
};

function key(pubkey: string): Exclude<AccountKey, string> {
  return { pubkey, signer: false, writable: false, source: "transaction" };
}

function solTx(deltaLamports: bigint): TestTx {
  const recipientPre = 1000000;
  return {
    meta: {
      err: null,
      preBalances: [10000000, recipientPre, 0],
      postBalances: [9000000, recipientPre + Number(deltaLamports), 0],
      preTokenBalances: [],
      postTokenBalances: [],
    },
    transaction: { message: { accountKeys: [key(payer), key(recipient), key(reference)] } },
  };
}

function tokenRow(accountIndex: number, mint: string, owner: string, amount: bigint | number) {
  return {
    accountIndex,
    mint,
    owner,
    programId: tokenProgram,
    uiTokenAmount: { amount: amount.toString(), decimals: USDC_DECIMALS },
  };
}

function usdcTx(delta: bigint, owner = recipient, mint = USDC_MINT.devnet): TestTx {
  const pre = 1000000;
  return {
    meta: {
      err: null,
      preBalances: [],
      postBalances: [],
      preTokenBalances: [tokenRow(1, mint, owner, pre)],
      postTokenBalances: [tokenRow(1, mint, owner, pre + Number(delta))],
    },
    // O owner do token account não precisa estar em accountKeys; reference precisa.
    transaction: { message: { accountKeys: [key(reference), key(payer), key(tokenProgram)] } },
  };
}

describe("base58 e endereços", () => {
  it("conhece o System Program e preserva zeros à esquerda", () => {
    const zero32 = new Uint8Array(32);
    expect(base58Encode(zero32)).toBe(systemProgram);
    const decoded = base58Decode(systemProgram);
    expect(decoded).not.toBeNull();
    expect(decoded?.length).toBe(32);
    expect(Array.from(decoded ?? [])).toEqual(Array.from(zero32));
  });

  it("faz round-trip de 32 bytes, inclusive zeros no prefixo", () => {
    const bytes = new Uint8Array(32).map((_, index) => (index < 2 ? 0 : index + 1));
    const encoded = base58Encode(bytes);
    expect(Array.from(base58Decode(encoded) ?? [])).toEqual(Array.from(bytes));
    expect(Array.from(base58Decode(base58Encode(new Uint8Array())) ?? [])).toEqual([]);
  });

  it("bate vetor público de base58", () => {
    const hex = "00010966776006953D5567439E5E39F86A0D273BEED61967F6";
    const bytes = Uint8Array.from((hex.match(/../g) ?? []).map((part) => Number.parseInt(part, 16)));
    expect(base58Encode(bytes)).toBe("16UwLL9Risc3QfPqBUvKofHmBQ7wMtjvM");
    expect(Array.from(base58Decode("16UwLL9Risc3QfPqBUvKofHmBQ7wMtjvM") ?? [])).toEqual(Array.from(bytes));
  });

  it("valida referência gerada com crypto.getRandomValues", () => {
    const first = newReferenceKey();
    const second = newReferenceKey();
    expect(isSolanaAddress(first)).toBe(true);
    expect(isSolanaAddress(second)).toBe(true);
    expect(first).not.toBe(second);
  });

  it("rejeita caracteres fora de base58, tamanho errado e tipos errados", () => {
    expect(base58Decode("0OIl")).toBeNull();
    expect(isSolanaAddress("0OIl")).toBe(false);
    expect(isSolanaAddress("abc")).toBe(false);
    expect(isSolanaAddress(`${recipient} `)).toBe(false);
    expect(isSolanaAddress(undefined)).toBe(false);
    expect(validateSolanaPublicKey(recipient)).toEqual({ valid: true });
    expect(validateSolanaPublicKey("abc").valid).toBe(false);
  });

  it("mints USDC conhecidos são endereços válidos", () => {
    expect(USDC_MINT.mainnet).toBe(USDC_MINT_MAINNET);
    expect(USDC_MINT.devnet).toBe(USDC_MINT_DEVNET);
    expect(usdcMint("mainnet")).toBe(USDC_MINT_MAINNET);
    expect(usdcMint("devnet")).toBe(USDC_MINT_DEVNET);
    expect(isSolanaAddress(USDC_MINT_MAINNET)).toBe(true);
    expect(isSolanaAddress(USDC_MINT_DEVNET)).toBe(true);
  });
});

describe("solanaPayUrl", () => {
  it("monta URL SOL conforme spec e codifica texto UTF-8", () => {
    const url = solanaPayUrl({ recipient, reference, amount: "1.25", label: "Ravi Close", message: "Pedido balcão", memo: "Pedido #1" });
    expect(url).toBe(
      `solana:${recipient}?amount=1.25&reference=${reference}&label=Ravi+Close&message=Pedido+balc%C3%A3o&memo=Pedido+%231`,
    );
    const parsed = new URL(url);
    expect(parsed.searchParams.get("label")).toBe("Ravi Close");
    expect(parsed.searchParams.get("message")).toBe("Pedido balcão");
  });

  it("monta URL USDC com spl-token antes da reference", () => {
    const url = solanaPayUrl({ recipient, reference, amount: "0.01", splToken: USDC_MINT.devnet });
    expect(url).toBe(`solana:${recipient}?amount=0.01&spl-token=${USDC_MINT.devnet}&reference=${reference}`);
  });

  it("permite amount ausente ou zero e repete múltiplas references na ordem", () => {
    expect(solanaPayUrl({ recipient })).toBe(`solana:${recipient}`);
    expect(solanaPayUrl({ recipient, amount: "0", reference })).toContain("amount=0");
    const url = solanaPayUrl({ recipient, amount: "1", reference: [reference, payer] });
    expect(url).toContain(`reference=${reference}&reference=${payer}`);
  });

  it("aceita número decimal finito e rejeita notação científica", () => {
    expect(solanaPayUrl({ recipient, amount: 0.25, reference })).toContain("amount=0.25");
    expect(() => solanaPayUrl({ recipient, amount: 1e-9, reference })).toThrow();
  });

  it.each(["", "abc", "-1", "1e-5", "1,2", ".5", "1."])("rejeita amount malformado: %s", (amount) => {
    expect(() => solanaPayUrl({ recipient, reference, amount })).toThrow();
  });

  it("rejeita precisão acima de SOL/USDC e respeita decimals explícito", () => {
    expect(() => solanaPayUrl({ recipient, reference, amount: "0.0000000001" })).toThrow();
    expect(() => solanaPayUrl({ recipient, reference, amount: "0.0000001", splToken: USDC_MINT.devnet })).toThrow();
    expect(() => solanaPayUrl({ recipient, reference, amount: "1.234", splToken: payer, decimals: 2 })).toThrow();
    expect(solanaPayUrl({ recipient, reference, amount: "1.234", splToken: payer, decimals: 3 })).toContain("amount=1.234");
  });

  it("rejeita recipient, mint e reference inválidos", () => {
    expect(() => solanaPayUrl({ recipient: "abc", reference, amount: "1" })).toThrow();
    expect(() => solanaPayUrl({ recipient, reference, amount: "1", splToken: "abc" })).toThrow();
    expect(() => solanaPayUrl({ recipient, reference: "abc", amount: "1" })).toThrow();
  });
});

describe("decimalToBaseUnits e conversões exatas", () => {
  it("converte sem float e completa zeros da fração", () => {
    expect(decimalToBaseUnits("1.234567", 6)).toBe(bn(1234567));
    expect(decimalToBaseUnits("2", 9)).toBe(bn(2000000000));
    expect(decimalToBaseUnits("0003.400", 6)).toBe(bn(3400000));
    expect(solToLamports("0.000000001")).toBe(bn(1));
    expect(usdcToBaseUnits("0.01")).toBe(bn(10000));
  });

  it("mantém precisão acima de Number.MAX_SAFE_INTEGER", () => {
    const whole = bn("9007199254740993");
    expect(decimalToBaseUnits("9007199254740993.000001", 6)).toBe(whole * bn(1000000) + bn(1));
  });

  it.each(["", "abc", "-1", "1e-6", "1,2", ".5", "1.", "1.2.3"])("rejeita decimal malformado: %s", (amount) => {
    expect(() => decimalToBaseUnits(amount, 6)).toThrow();
  });

  it("rejeita precisão excedente e decimals inválidos", () => {
    expect(() => decimalToBaseUnits("0.1234567", 6)).toThrow();
    expect(() => decimalToBaseUnits("1.0", 0)).toThrow();
    expect(() => decimalToBaseUnits("1", -1)).toThrow();
    expect(() => decimalToBaseUnits("1", 1.5)).toThrow();
    expect(() => decimalToBaseUnits("1", 256)).toThrow();
  });

  it("converte de volta para decimal sem zeros finais", () => {
    expect(baseUnitsToDecimal(bn(1234567), 6)).toBe("1.234567");
    expect(baseUnitsToDecimal(bn(1234000), 6)).toBe("1.234");
    expect(baseUnitsToDecimal(bn(2000000000), 9)).toBe("2");
    expect(baseUnitsToDecimal("5", 6)).toBe("0.000005");
  });
});

describe("formatação pura de exibição", () => {
  it("formata BRL em centavos no padrão pt-BR", () => {
    expect(formatBrl(5)).toBe("R$ 0,05");
    expect(formatBrl(123456)).toBe("R$ 1.234,56");
  });

  it("formata token com separadores configuráveis", () => {
    expect(formatTokenAmount(bn(1234567), 6, { symbol: "USDC" })).toBe("1,234567 USDC");
    expect(formatTokenAmount(bn(1234000000), 6, { decimalSeparator: ".", thousandsSeparator: ",", trimTrailingZeros: false })).toBe("1,234.000000");
  });
});

describe("validação SOL", () => {
  const expected = bn(5000);

  it("aceita transferência suficiente com accountKeys jsonParsed", () => {
    const detailed = validateSolTransfer(solTx(expected), { reference, recipient, expectedLamports: expected });
    expect(detailed.valid).toBe(true);
    expect(detailed.reasons).toEqual([]);
    expect(detailed.receivedBaseUnits).toBe(expected);
    expect(detailed.missingBaseUnits).toBe(bn(0));
    expect(validatePaymentTransaction(solTx(expected), { reference, recipient, expectedBaseUnits: expected })).toEqual({ ok: true, amountBaseUnits: expected });
  });

  it("aceita accountKeys em strings, overpay e envelope RPC result", () => {
    const tx = solTx(bn(6000));
    tx.transaction.message.accountKeys = [payer, recipient, reference];
    const detailed = validateSolanaPayTransaction({ result: tx }, { reference, recipient, expectedBaseUnits: expected });
    expect(detailed.valid).toBe(true);
    expect(detailed.receivedBaseUnits).toBe(bn(6000));
    expect(validatePaymentTransaction(tx, { reference, recipient, expectedBaseUnits: expected })).toEqual({ ok: true, amountBaseUnits: bn(6000) });
  });

  it("rejeita amount abaixo do esperado com motivo detalhado", () => {
    const detailed = validateSolTransfer(solTx(bn(4999)), { reference, recipient, expectedLamports: expected });
    expect(detailed.valid).toBe(false);
    expect(detailed.missingBaseUnits).toBe(bn(1));
    expect(detailed.reasons.join(" ")).toContain("recipient received 4999 lamports, expected at least 5000");
    expect(validatePaymentTransaction(solTx(bn(4999)), { reference, recipient, expectedBaseUnits: expected })).toEqual({
      ok: false,
      reason: "valor SOL recebido abaixo do esperado",
    });
  });

  it("rejeita reference ausente antes de olhar valor", () => {
    const tx = solTx(expected);
    tx.transaction.message.accountKeys = [key(payer), key(recipient)];
    const detailed = validateSolTransfer(tx, { reference, recipient, expectedLamports: expected });
    expect(detailed.valid).toBe(false);
    expect(detailed.reasons[0]).toContain("reference_missing");
    expect(validatePaymentTransaction(tx, { reference, recipient, expectedBaseUnits: expected })).toEqual({ ok: false, reason: "referência ausente da transação" });
  });

  it("rejeita recipient errado/ausente", () => {
    const tx = solTx(expected);
    tx.transaction.message.accountKeys = [key(payer), key(systemProgram), key(reference)];
    const detailed = validateSolTransfer(tx, { reference, recipient, expectedLamports: expected });
    expect(detailed.valid).toBe(false);
    expect(detailed.reasons.join(" ")).toContain("recipient_missing");
    expect(validatePaymentTransaction(tx, { reference, recipient, expectedBaseUnits: expected }).ok).toBe(false);
  });

  it("rejeita meta.err não null, inclusive undefined ou erro de instrução", () => {
    const failed = solTx(expected);
    failed.meta.err = { InstructionError: [0, "Custom"] };
    expect(validateSolTransfer(failed, { reference, recipient, expectedLamports: expected }).reasons[0]).toContain("meta_err");
    expect(validatePaymentTransaction(failed, { reference, recipient, expectedBaseUnits: expected })).toEqual({ ok: false, reason: "transação falhou onchain" });

    const malformed = solTx(expected);
    malformed.meta.err = undefined;
    expect(validateSolTransfer(malformed, { reference, recipient, expectedLamports: expected }).valid).toBe(false);
  });

  it("rejeita quando pre/postBalances não cobre o índice do recipient", () => {
    const tx = solTx(expected);
    tx.meta.postBalances = [9000000];
    const detailed = validateSolTransfer(tx, { reference, recipient, expectedLamports: expected });
    expect(detailed.valid).toBe(false);
    expect(detailed.reasons.join(" ")).toContain("balance_missing");
  });

  it("falha fechado com reference/expected inválidos mesmo se os saldos bastassem", () => {
    const detailed = validateSolanaPayTransaction(solTx(expected), { reference: "abc", recipient, expectedBaseUnits: -1 });
    expect(detailed.valid).toBe(false);
    expect(detailed.reasons.join(" ")).toContain("invalid_reference");
    expect(detailed.reasons.join(" ")).toContain("invalid_expected_lamports");
  });
});

describe("validação USDC/SPL", () => {
  const expected = bn(123456);

  it("aceita delta válido por owner+mint sem exigir owner em accountKeys", () => {
    const tx = usdcTx(expected);
    const detailed = validateTokenTransfer(tx, { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected });
    expect(detailed.valid).toBe(true);
    expect(detailed.reasons).toEqual([]);
    expect(detailed.receivedBaseUnits).toBe(expected);
    expect(validateUsdcTransfer(tx, { reference, recipient, cluster: "devnet", expectedBaseUnits: expected }).valid).toBe(true);
    expect(validatePaymentTransaction(tx, { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected })).toEqual({ ok: true, amountBaseUnits: expected });
  });

  it("soma mais de um token account do mesmo owner+mint", () => {
    const tx = usdcTx(expected);
    tx.meta.preTokenBalances = [tokenRow(1, USDC_MINT.devnet, recipient, 100), tokenRow(3, USDC_MINT.devnet, recipient, 200)];
    tx.meta.postTokenBalances = [tokenRow(1, USDC_MINT.devnet, recipient, 100 + 100000), tokenRow(3, USDC_MINT.devnet, recipient, 200 + 23456)];
    expect(validateTokenTransfer(tx, { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected }).valid).toBe(true);
  });

  it("ignora outro mint no mesmo owner", () => {
    const tx = usdcTx(expected, recipient, USDC_MINT.devnet);
    // Se o validador somasse sem filtrar o mint, esta saída grande derrubaria o delta total.
    tx.meta.preTokenBalances.push(tokenRow(4, USDC_MINT.mainnet, recipient, 999999999));
    tx.meta.postTokenBalances.push(tokenRow(4, USDC_MINT.mainnet, recipient, 0));
    expect(validateTokenTransfer(tx, { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected }).valid).toBe(true);
  });

  it("rejeita mint errado", () => {
    const tx = usdcTx(expected);
    const detailed = validateTokenTransfer(tx, { reference, recipient, mint: USDC_MINT.mainnet, expectedBaseUnits: expected });
    expect(detailed.valid).toBe(false);
    expect(detailed.reasons.join(" ")).toContain("token_balance_missing");
    expect(validatePaymentTransaction(tx, { reference, recipient, mint: USDC_MINT.mainnet, expectedBaseUnits: expected })).toEqual({
      ok: false,
      reason: "destinatário/mint não aparecem nos saldos de token",
    });
  });

  it("rejeita recipient/owner errado", () => {
    const tx = usdcTx(expected, payer, USDC_MINT.devnet);
    const detailed = validateTokenTransfer(tx, { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected });
    expect(detailed.valid).toBe(false);
    expect(detailed.reasons.join(" ")).toContain(`owner ${recipient}`);
    expect(validatePaymentTransaction(tx, { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected }).ok).toBe(false);
  });

  it("rejeita amount abaixo do esperado com base units exatos", () => {
    const got = expected - bn(1);
    const detailed = validateTokenTransfer(usdcTx(got), { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected });
    expect(detailed.valid).toBe(false);
    expect(detailed.missingBaseUnits).toBe(bn(1));
    expect(detailed.reasons.join(" ")).toContain(`recipient received ${got} base units, expected at least ${expected}`);
    expect(validatePaymentTransaction(usdcTx(got), { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected })).toEqual({
      ok: false,
      reason: "valor USDC recebido abaixo do esperado",
    });
  });

  it("rejeita reference ausente", () => {
    const tx = usdcTx(expected);
    tx.transaction.message.accountKeys = [key(payer), key(tokenProgram)];
    const detailed = validateTokenTransfer(tx, { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected });
    expect(detailed.valid).toBe(false);
    expect(detailed.reasons[0]).toContain("reference_missing");
    expect(validatePaymentTransaction(tx, { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected })).toEqual({ ok: false, reason: "referência ausente da transação" });
  });

  it("rejeita meta.err mesmo quando os saldos parecem pagos", () => {
    const tx = usdcTx(expected);
    tx.meta.err = { InstructionError: [1, { Custom: 42 }] };
    const detailed = validateTokenTransfer(tx, { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected });
    expect(detailed.valid).toBe(false);
    expect(detailed.reasons[0]).toContain("meta_err");
    expect(validatePaymentTransaction(tx, { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected }).ok).toBe(false);
  });

  it("rejeita amount SPL malformado em vez de tratar como zero", () => {
    const tx = usdcTx(expected);
    tx.meta.postTokenBalances = [
      { accountIndex: 1, mint: USDC_MINT.devnet, owner: recipient, uiTokenAmount: { amount: "abc", decimals: USDC_DECIMALS } },
    ];
    const detailed = validateTokenTransfer(tx, { reference, recipient, mint: USDC_MINT.devnet, expectedBaseUnits: expected });
    expect(detailed.valid).toBe(false);
    expect(detailed.reasons.join(" ")).toContain("invalid_postTokenBalances_amount");
  });
});
