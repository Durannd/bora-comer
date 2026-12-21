import { describe, expect, it } from "vitest";
import { absoluteImageSrc, cachedImageUrl, storageIdOf } from "../lib/media-url";

const CONVEX = "https://wonderful-marten-433.convex.cloud";
const ID = "3f2a9c1e-5b7d-4e8f-9a0b-1c2d3e4f5a6b";

describe("cache de fotos do storage (/api/m)", () => {
  it("troca só URL do nosso Convex com id válido", () => {
    expect(cachedImageUrl(`${CONVEX}/api/storage/${ID}`, CONVEX)).toBe(`/api/m/${ID}`);
    expect(storageIdOf(`${CONVEX}/api/storage/${ID}`, `${CONVEX}/`)).toBe(ID);
  });

  it("no servidor, a foto vai com o endereço completo do site", () => {
    expect(absoluteImageSrc(`${CONVEX}/api/storage/${ID}`, "https://ravi.test", CONVEX)).toBe(`https://ravi.test/api/m/${ID}`);
    expect(absoluteImageSrc("https://x.public.blob.vercel-storage.com/a.jpg", "https://ravi.test", CONVEX)).toBe("https://x.public.blob.vercel-storage.com/a.jpg");
  });

  it("deixa igual o que não é do nosso storage", () => {
    expect(cachedImageUrl(`https://outro.convex.cloud/api/storage/${ID}`, CONVEX)).toBe(`https://outro.convex.cloud/api/storage/${ID}`);
    expect(cachedImageUrl("https://x.public.blob.vercel-storage.com/a.jpg", CONVEX)).toBe("https://x.public.blob.vercel-storage.com/a.jpg");
    expect(cachedImageUrl("/demo-media/prato.jpg", CONVEX)).toBe("/demo-media/prato.jpg");
    expect(cachedImageUrl(`${CONVEX}/api/storage/${ID}?x=1`, CONVEX)).toBe(`${CONVEX}/api/storage/${ID}?x=1`);
    expect(cachedImageUrl(`${CONVEX}/api/storage/a/../b`, CONVEX)).toBe(`${CONVEX}/api/storage/a/../b`);
    expect(cachedImageUrl(`${CONVEX}/api/storage/${ID}`, undefined)).toBe(`${CONVEX}/api/storage/${ID}`);
  });
});
