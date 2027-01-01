// Coordinates are fractions of the displayed page, including PDF rotation.
export type Line = {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  confidence?: number;
};
export function quality(s: string) {
  const warnings: string[] = [];
  if (!s.trim()) warnings.push("No readable text on this page.");
  else if (!/[\p{L}\p{N}]/u.test(s))
    warnings.push("No recognizable letters or numbers.");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd\ue000-\uf8ff]/u.test(s))
    warnings.push("Unmapped characters detected. Compare with the original.");
  return warnings;
}
export function assemble(parts: Line[]) {
  const output: Line[] = [];
  // Group by baseline before sorting horizontally. Keep wide gaps as columns.
  const rows: Line[][] = [];
  for (const part of [...parts].sort((a, b) => a.y - b.y)) {
    const last = rows.at(-1);
    if (
      last &&
      Math.abs(last[0].y - part.y) < 0.45 * Math.min(last[0].h, part.h)
    )
      last.push(part);
    else rows.push([part]);
  }
  for (const row of rows) {
    let prev: Line | undefined;
    for (const p of row.sort((a, b) => a.x - b.x)) {
      if (
        !prev ||
        p.x - prev.x - prev.w > 0.055 ||
        p.confidence != null ||
        prev.confidence != null
      ) {
        prev = { ...p };
        output.push(prev);
        continue;
      }
      const gap = p.x - prev.x - prev.w;
      if (p.text === prev.text && Math.abs(p.x - prev.x) < 0.001) continue;
      prev.text += (gap > 0.0015 ? " " : "") + p.text;
      prev.w = Math.max(prev.w, p.x + p.w - prev.x);
    }
  }
  // A sustained vertical gutter indicates two separate reading columns.
  const left = output.filter((p) => p.x + p.w < 0.5),
    right = output.filter((p) => p.x >= 0.5);
  const cols =
    left.length >= 3 &&
    right.length >= 3 &&
    left.length + right.length >= output.length * 0.9 &&
    Math.max(left[0].y, right[0].y) < Math.min(left.at(-1)!.y, right.at(-1)!.y);
  const lines = cols ? [...output.filter((p) => p.x < 0.5), ...right] : output;
  const text = lines
    .map((p, i) => {
      if (!i) return p.text.trim();
      const prev = lines[i - 1],
        gap = p.y - prev.y;
      return (
        (Math.abs(gap) < 0.4 * p.h
          ? "\t"
          : gap < 0 || gap > 1.7 * Math.max(prev.h, p.h)
            ? "\n\n"
            : "\n") + p.text.trim()
      );
    })
    .join("");
  return { lines, text, cols };
}
export async function nativePage(page: any) {
  const view = page.getViewport({ scale: 1 });
  const parts: Line[] = [];
  let rotated = false;
  for (const item of (await page.getTextContent()).items) {
    if (!item.str?.trim()) continue;
    const [a, b, , , tx, ty] = item.transform;
    const [x, y] = view.convertToViewportPoint(tx, ty);
    const [ex, ey] = view.convertToViewportPoint(tx + a, ty + b);
    if (Math.abs(ey - y) > Math.abs(ex - x) || ex < x) rotated = true;
    const h = Math.max(1, item.height) / view.height;
    parts.push({
      text: item.str,
      x: x / view.width,
      y: y / view.height - h * 0.4,
      w: item.width / view.width,
      h,
    });
  }
  const result = assemble(parts);
  return { ...result, rotated };
}
export function removeNative(canvas: HTMLCanvasElement, lines: Line[]) {
  const ctx = canvas.getContext("2d")!;
  const { width: w, height: h } = canvas;
  ctx.fillStyle = "white";
  for (const line of lines) {
    ctx.fillRect(
      line.x * w - 1,
      (line.y - 0.68 * line.h) * h - 1,
      line.w * w + 2,
      line.h * h * 1.45 + 2,
    );
  }
}
export async function prepareImage(file: Blob) {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: "from-image",
  });
  try {
    const { width, height } = bitmap;
    if (!width || !height || width * height > 16000000) throw Error("Limit");
    const scale = Math.min(
      2,
      3200 / Math.max(width, height),
      Math.sqrt(9000000 / (width * height)),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    bitmap.close();
  }
}
// Retry only on a separate grayscale copy, preserving the first pass and original.
export function contrast(input: HTMLCanvasElement, turn = 0) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 2200 / Math.max(input.width, input.height));
  canvas.width = Math.ceil((turn % 2 ? input.height : input.width) * scale);
  canvas.height = Math.ceil((turn % 2 ? input.width : input.height) * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((turn * Math.PI) / 2);
  ctx.scale(scale, scale);
  ctx.imageSmoothingQuality = "high";
  ctx.filter = "grayscale(100%) blur(0.4px) contrast(140%)";
  ctx.drawImage(input, -input.width / 2, -input.height / 2);
  return canvas;
}
