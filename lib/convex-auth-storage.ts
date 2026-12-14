const JWT_KEY = "__convexAuthJWT";
const REFRESH_KEY = "__convexAuthRefreshToken";

function namespace(): string {
  return (process.env.NEXT_PUBLIC_CONVEX_URL ?? "").replace(/[^a-zA-Z0-9]/g, "");
}

function keyMatches(key: string, base: string): boolean {
  const suffix = namespace();
  return suffix ? key === `${base}_${suffix}` : key.startsWith(base);
}

function keys(base: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const out: string[] = [];
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key && keyMatches(key, base)) out.push(key);
    }
    return out;
  } catch {
    return [];
  }
}

export function hasStoredConvexSession(): boolean {
  return keys(JWT_KEY).some((key) => Boolean(window.localStorage.getItem(key)));
}

export function clearStoredConvexSession(): void {
  if (typeof window === "undefined") return;
  try {
    for (const key of [...keys(JWT_KEY), ...keys(REFRESH_KEY)]) window.localStorage.removeItem(key);
  } catch {
    return;
  }
}
