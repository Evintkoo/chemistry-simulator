/** Decodes a base64 data URL in code: the content security policy blocks fetch of data: URLs. */
export function dataUrlToBlob(url: string): Blob {
  const match = /^data:([^;,]*);base64,(.*)$/.exec(url);
  if (match === null) throw new Error("not a base64 data URL");
  // Both groups take part in every match.
  const binary = atob(match[2]!);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: match[1]! });
}
