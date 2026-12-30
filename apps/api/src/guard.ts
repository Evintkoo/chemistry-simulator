/** D24: without a login this is what stops another website from driving the app. */
export function guard(
  req: { method: string; host: string | null; origin: string | null },
  port: number,
): "ok" | "host" | "origin" {
  const host = req.host?.toLowerCase() ?? "";
  const names = ["localhost", "127.0.0.1", "[::1]"];
  const allowed = names.map((name) => `${name}:${port}`);
  if (port === 80) allowed.push(...names);
  if (!allowed.includes(host)) return "host";
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return "ok";
  return req.origin === `http://${host}` ? "ok" : "origin";
}
