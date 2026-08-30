export function stableUrlKey(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(?:_?t|ts|timestamp|cache|cb|rnd|random)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.toString();
  } catch {
    return rawUrl;
  }
}

export function resolveUrl(value: string, baseUrl: string): string {
  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return value;
  }
}

/**
 * Resuelve una referencia de manifiesto conservando el contexto firmado solo
 * cuando la variante permanece en el mismo origen. RFC URL no hereda la query
 * del padre, pero varios CDN firman el master y esperan esos mismos parámetros
 * en sus playlists relativas.
 */
export function resolveStreamUrl(value: string, baseUrl: string): string {
  try {
    const base = new URL(baseUrl);
    const resolved = new URL(value, base);
    if (resolved.origin !== base.origin || !signedUrlInfo(baseUrl).signed) return resolved.toString();
    for (const [key, parameterValue] of base.searchParams) {
      if (!resolved.searchParams.has(key)) resolved.searchParams.append(key, parameterValue);
    }
    return resolved.toString();
  } catch {
    return resolveUrl(value, baseUrl);
  }
}

export function shortId(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function signedUrlInfo(rawUrl: string): { signed: boolean; expiresAt?: number } {
  try {
    const url = new URL(rawUrl);
    const keys = [...url.searchParams.keys()];
    const signed = keys.some((key) => /^(?:(?:access_)?token|ot|sig|signature|policy|key-pair-id|hdnts|hdntl|auth|jwt|expires?|exp|e)$/i.test(key));
    const expiryEntry = [...url.searchParams.entries()].find(([key]) => /^(?:expires?|exp|ote|e)$/i.test(key));
    if (!expiryEntry) return { signed };
    const numeric = Number(expiryEntry[1]);
    if (!Number.isFinite(numeric)) return { signed };
    const expiresAt = numeric > 10_000_000_000 ? numeric : numeric * 1000;
    return { signed, expiresAt };
  } catch {
    return { signed: false };
  }
}
