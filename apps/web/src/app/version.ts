// Versions are compared for equality, not order, so a restore to an older build also prompts (W9).
export function isOutdated(bundleVersion: string, header: string | null): boolean {
  return header !== null && header !== bundleVersion;
}
