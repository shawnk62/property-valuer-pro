import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { AiSettings } from "./types";
import { providerMeta } from "./types";

function isBlockedIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const octets = m.slice(1).map(Number);
  if (octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = octets as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / metadata
  return false;
}

function isBlockedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host.includes(":")) return false;
  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (host.startsWith("::ffff:")) {
    const rest = host.slice("::ffff:".length);
    if (isBlockedIpv4(rest)) return true;
    const hexParts = rest.split(":");
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0] || "", 16);
      const lo = parseInt(hexParts[1] || "", 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        if (isBlockedIpv4(ipv4)) return true;
      }
    }
  }
  // Loopback (::1) or unspecified (::)
  if (host === "::1" || host === "::" || /^0+(:0+)*:0*1$/.test(host) || /^0+(:0+)*$/.test(host)) {
    return true;
  }
  // Unique local addresses (fc00::/7) and link-local (fe80::/10)
  const firstGroup = host.split(":")[0] || "";
  if (/^f[cd][0-9a-f]{2}$/.test(firstGroup)) return true;
  if (/^fe[89ab][0-9a-f]$/.test(firstGroup)) return true;
  return false;
}

/**
 * Validates an AI provider base URL against SSRF targets.
 * Requires https: and rejects localhost, loopback, private RFC1918, link-local, and ULA hosts.
 */
export function validateAiBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid AI base URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("AI base URL must use https://.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("AI base URL must not contain embedded credentials.");
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    isBlockedIpv4(host) ||
    isBlockedIpv6(host)
  ) {
    throw new Error("AI base URL cannot target localhost or private/internal network addresses.");
  }

  return trimmed;
}

/**
 * Creates an OpenAI-compatible provider for the selected settings.
 * Supports official OpenAI, xAI, and any validated custom HTTPS base URL.
 */
export function createAiProvider(settings: AiSettings) {
  const meta = providerMeta(settings.provider);
  if (!meta) throw new Error(`Unknown AI provider: ${settings.provider}`);

  const rawBaseURL =
    settings.baseUrl?.trim() ||
    meta.baseUrl ||
    (settings.provider === "openai" ? "https://api.openai.com/v1" : undefined);

  if (!rawBaseURL) {
    throw new Error(
      settings.provider === "custom"
        ? "Custom provider requires a base URL"
        : `No base URL configured for provider ${settings.provider}`,
    );
  }

  const baseURL = validateAiBaseUrl(rawBaseURL);

  return createOpenAICompatible({
    name: settings.provider,
    baseURL,
    apiKey: settings.apiKey,
  });
}
