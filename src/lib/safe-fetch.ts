import dns from "node:dns/promises";
import net from "node:net";

const MAX_BYTES = 1_500_000; // 1.5 MB
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 8_000;

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const norm = ip.toLowerCase();
  if (norm === "::1" || norm === "::") return true;
  if (norm.startsWith("fe80:") || norm.startsWith("fc") || norm.startsWith("fd")) return true;
  if (norm.startsWith("::ffff:")) {
    return isPrivateIpv4(norm.slice(7));
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

async function assertPublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL format. Include https:// or http://");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http:// and https:// URLs are supported.");
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "metadata.google.internal"
  ) {
    throw new Error("Private, local, or internal hostnames cannot be fetched.");
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error("Private or loopback IP addresses are blocked for security.");
    }
    return parsed;
  }

  const lookups = await dns.lookup(host, { all: true, verbatim: true });
  if (lookups.length === 0) {
    throw new Error(`Could not resolve hostname "${host}".`);
  }
  for (const rec of lookups) {
    if (isBlockedIp(rec.address)) {
      throw new Error(`Hostname "${host}" resolves to a restricted internal address.`);
    }
  }
  return parsed;
}

export async function safeFetchHtml(
  initialUrl: string
): Promise<{ html: string; finalUrl: string; status: number; byteLength: number }> {
  let currentUrl = initialUrl.trim();
  if (!/^https?:\/\//i.test(currentUrl)) {
    currentUrl = `https://${currentUrl}`;
  }

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const validated = await assertPublicUrl(currentUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const res = await fetch(validated.toString(), {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "AccessFixAgent/1.0 (+https://accessfix.dev; WCAG remediation scanner)",
          Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (!location) {
          throw new Error(`Redirect (${res.status}) missing Location header.`);
        }
        currentUrl = new URL(location, validated.toString()).toString();
        continue;
      }

      if (!res.ok) {
        throw new Error(`Target site responded with HTTP ${res.status}. Try pasting its HTML directly.`);
      }

      const contentType = res.headers.get("content-type") ?? "";
      if (
        contentType &&
        !contentType.includes("text/html") &&
        !contentType.includes("application/xhtml") &&
        !contentType.includes("text/plain")
      ) {
        throw new Error(`Expected HTML document, received "${contentType}".`);
      }

      const reader = res.body?.getReader();
      if (!reader) {
        const text = await res.text();
        return {
          html: text.slice(0, MAX_BYTES),
          finalUrl: validated.toString(),
          status: res.status,
          byteLength: Buffer.byteLength(text, "utf8"),
        };
      }

      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > MAX_BYTES) {
          await reader.cancel();
          throw new Error("Page exceeds the 1.5 MB analysis limit. Paste the target section HTML instead.");
        }
        chunks.push(value);
      }

      const html = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
      return {
        html,
        finalUrl: validated.toString(),
        status: res.status,
        byteLength: total,
      };
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error("Timed out fetching URL after 8 seconds. Try pasting HTML directly.");
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error("Too many redirects while fetching target URL.");
}
