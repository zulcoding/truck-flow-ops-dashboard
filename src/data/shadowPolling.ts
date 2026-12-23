import { isShadowSnapshot, type ShadowSnapshot } from "./shadowSnapshot.ts";

export const SHADOW_POLL_MS = 5_000;

export function resolveShadowUrl(input: string, pageUrl: string): URL | null {
  if (!input.trim() || input.trim().startsWith("#")) return null;
  try {
    const page = new URL(pageUrl);
    const url = new URL(input, page);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.origin !== page.origin
      || url.username || url.password) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

export async function fetchShadowSnapshot(input: string, pageUrl: string, signal: AbortSignal): Promise<ShadowSnapshot> {
  const url = resolveShadowUrl(input, pageUrl);
  if (!url) throw new Error("Expected a relative or same-origin HTTP(S) shadow JSON URL");
  const response = await fetch(url, {
    signal, mode: "same-origin", redirect: "error", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("Shadow request failed");
  const snapshot: unknown = await response.json();
  if (!isShadowSnapshot(snapshot)) throw new Error("Invalid shadow snapshot");
  return snapshot;
}
