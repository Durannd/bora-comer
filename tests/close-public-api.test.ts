import { describe, expect, it } from "vitest";
import { POST as checkoutPost } from "../app/api/close/checkout/route";
import { POST as verifyPost } from "../app/api/close/verify/route";

function jsonRequest(body: string): Request {
  return new Request("https://app.test/api", { method: "POST", headers: { "Content-Type": "application/json" }, body });
}

describe("API pública do Ravi Close na Vercel", () => {
  it("JSON malformado do checkout vira 400 controlado, não 502 com erro do V8", async () => {
    const res = await checkoutPost(jsonRequest("{invalido json") as never);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body).toMatchObject({ ok: false });
    expect(body.error).not.toMatch(/Expected property|JSON at position/);
  });

  it("verify sem código responde null controlado sem chamar o Convex", async () => {
    const res = await verifyPost(jsonRequest("{}") as never);
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toBeNull();
  });
});
