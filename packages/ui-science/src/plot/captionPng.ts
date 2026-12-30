// A view or a slice saved as a picture leaves the page behind: what says how to read it is written under it.
import { tokens } from "@bstudio/design-tokens";

const READABLE_WIDTH = 480;

function wrap(draw: CanvasRenderingContext2D, line: string, width: number): string[] {
  const rows = [""];
  for (const word of line.split(" ")) {
    const last = rows[rows.length - 1]!;
    const next = last === "" ? word : `${last} ${word}`;
    if (last !== "" && draw.measureText(next).width > width) rows.push(word);
    else rows[rows.length - 1] = next;
  }
  return rows;
}

/** `source` enlarged to a readable width, pixels kept sharp, with `lines` below it. */
export async function captionPng(source: Blob | HTMLCanvasElement, lines: readonly string[]): Promise<Blob> {
  const chosen = document.documentElement.dataset.theme;
  const theme = chosen === "light" || chosen === "dark"
    ? chosen
    : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  const image = await createImageBitmap(source);
  const scale = Math.max(1, Math.ceil(READABLE_WIDTH / image.width));
  const width = image.width * scale;
  const height = image.height * scale;
  const size = Math.min(32, Math.max(14, Math.round(width / 45)));
  const font = `${size}px ${tokens.font}`;
  const canvas = document.createElement("canvas");
  const draw = canvas.getContext("2d")!;
  draw.font = font;
  const rows = lines.flatMap((line) => wrap(draw, line, width - 2 * size));
  const rowHeight = Math.round(size * 1.4);
  canvas.width = width;
  canvas.height = height + rows.length * rowHeight + size;
  draw.fillStyle = tokens.color[theme].canvas;
  draw.fillRect(0, 0, canvas.width, canvas.height);
  draw.imageSmoothingEnabled = false;
  draw.drawImage(image, 0, 0, width, height);
  draw.fillStyle = tokens.color[theme].ink;
  draw.font = font;
  draw.textBaseline = "top";
  rows.forEach((row, i) => draw.fillText(row, size, height + size / 2 + i * rowHeight));
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob === null ? reject(new Error("capture failed")) : resolve(blob)), "image/png"));
}
