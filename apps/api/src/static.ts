// Serves the built web app. No path outside the directory is ever read.
const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  ico: "image/x-icon",
  woff2: "font/woff2",
  wasm: "application/wasm",
  txt: "text/plain; charset=utf-8",
  map: "application/json",
};

/** The real path of a regular file below `root`, or null. */
async function inside(root: string, path: string): Promise<string | null> {
  try {
    const real = await Deno.realPath(`${root}/${path}`);
    if (!real.startsWith(`${root}/`)) return null;
    return (await Deno.stat(real)).isFile ? real : null;
  } catch {
    return null;
  }
}

/** The file for `pathname`, else index.html; null when there is no web build. */
export async function serveStatic(webDir: string, pathname: string): Promise<Response | null> {
  let root: string;
  try {
    root = await Deno.realPath(webDir);
  } catch {
    return null;
  }
  let path: string;
  try {
    path = decodeURIComponent(pathname).replace(/^\/+/, "");
  } catch {
    path = "";
  }
  let file = path === "" || path.includes("\0") ? null : await inside(root, path);
  const asset = file !== null && file.startsWith(`${root}/assets/`);
  file ??= await inside(root, "index.html");
  if (file === null) return null;
  const extension = file.slice(file.lastIndexOf(".") + 1);
  return new Response(await Deno.readFile(file), {
    headers: {
      "content-type": TYPES[extension] ?? "application/octet-stream",
      "cache-control": asset ? "public, max-age=31536000, immutable" : "no-cache",
    },
  });
}
