// The API returns a Result; react-query wants a value or a throw. The thrown value is the ApiError itself.
import type { Result } from "@bstudio/domain-core";
import type { ApiError } from "@bstudio/web-client";

export async function unwrap<T>(reply: Promise<Result<T, ApiError>>): Promise<T> {
  const r = await reply;
  if (!r.ok) throw r.error;
  return r.value;
}
