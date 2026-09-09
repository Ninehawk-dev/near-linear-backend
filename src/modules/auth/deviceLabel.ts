/**
 * Minimal, dependency-free User-Agent -> human label parser for the "Other sessions" list
 * (frontend SecurityView.tsx). Not meant to be exhaustive — good enough for "Chrome on macOS",
 * falls back gracefully otherwise. Pull in a real UA-parsing library later if this proves too
 * coarse; not worth a new dependency for v1.
 */
export function deviceLabelFromUserAgent(userAgent: string | undefined): string {
  if (!userAgent) return "Unknown device";

  const os = /Windows/.test(userAgent)
    ? "Windows"
    : /Mac OS X/.test(userAgent)
      ? "macOS"
      : /Android/.test(userAgent)
        ? "Android"
        : /iPhone|iPad/.test(userAgent)
          ? "iOS"
          : /Linux/.test(userAgent)
            ? "Linux"
            : undefined;

  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /Chrome\//.test(userAgent)
      ? "Chrome"
      : /Firefox\//.test(userAgent)
        ? "Firefox"
        : /Safari\//.test(userAgent) && !/Chrome\//.test(userAgent)
          ? "Safari"
          : undefined;

  if (browser && os) return `${browser} on ${os}`;
  if (browser) return browser;
  if (os) return os;
  return "Unknown device";
}
