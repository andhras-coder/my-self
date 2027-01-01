// Find intersecting rules rather than inferring a table from whitespace or OCR words.
type Rule = { start: number; end: number; y: number };
export type Grid = { xs: number[]; ys: number[] };
// Inspect the unfiltered crop: OCR smoothing can erase a tiny baseline dot.
// Only consider a visible isolated mark between two groups of digits.
export function punctuation(
  canvas: HTMLCanvasElement,
  g: Grid,
  r: number,
  c: number,
  value: string,
) {
  const x = g.xs[c],
    y = g.ys[r],
    w = g.xs[c + 1] - x,
    h = g.ys[r + 1] - y;
  const pad = Math.min(7, Math.floor(Math.min(w, h) * 0.16));
  if (w < 20 || h < 20 || w * h > 500000) return value;
  const data = canvas.getContext("2d")!.getImageData(x, y, w, h).data;
  const ink = (i: number, j: number) => data[(j * w + i) * 4 + 1];
  let top = h,
    bottom = 0,
    left = w,
    right = 0;
  for (let j = pad; j < h - pad; j++)
    for (let i = pad; i < w - pad; i++)
      if (ink(i, j) < 181) {
        top = Math.min(top, j);
        bottom = Math.max(bottom, j);
        left = Math.min(left, i);
        right = Math.max(right, i);
      }
  if (left > right) return "";
  if (
    bottom - top < h * 0.23 &&
    right - left < w * 0.1 &&
    Math.abs((top + bottom) / 2 - h / 2) < h * 0.12
  )
    return "-";
  if (!/^\d{2,8}$/.test(value) || bottom - top < 10) return value;
  const pitch = (right - left + 1) / value.length;
  if (pitch < 6 || pitch > 1.15 * (bottom - top)) return value;
  const marks: number[] = [];
  for (let k = 1; k < value.length; k++) {
    const center = left + k * pitch;
    let run = 0;
    for (
      let i = Math.round(center - pitch * 0.21);
      i <= center + pitch * 0.21;
      i++
    ) {
      let first = bottom + 1;
      for (let j = top; j <= bottom; j++)
        if (ink(i, j) < 213) {
          first = j;
          break;
        }
      if (first <= bottom && first >= top + (bottom - top) * 0.74) run++;
      else run = 0;
      if (run >= Math.max(2, pitch * 0.13)) {
        marks.push(k);
        break;
      }
    }
  }
  return marks.length === 1
    ? value.slice(0, marks[0]) + "." + value.slice(marks[0])
    : value;
}
export function grids(canvas: HTMLCanvasElement) {
  const { width: w, height: h } = canvas;
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, w, h).data;
  const dark = (x: number, y: number) => pixels[4 * (y * w + x) + 1] < 178;
  const rules: Rule[] = [];
  for (let y = 0; y < h; y++) {
    let start = -1,
      last = -1;
    for (let x = 0; x <= w; x++) {
      if (x < w && dark(x, y)) {
        if (start < 0) start = x;
        last = x;
      } else if (start >= 0 && (x - last > 4 || x === w)) {
        if (last - start > Math.max(72, w * 0.12))
          rules.push({ start, end: last, y });
        start = -1;
      }
    }
  }
  const groups: Rule[][] = [];
  for (const r of rules) {
    const group = groups.find(
      ([a]) => Math.abs(a.start - r.start) < 9 && Math.abs(a.end - r.end) < 9,
    );
    if (group) group.push(r);
    else if (groups.length < 160) groups.push([r]);
  }
  function centers(values: number[]) {
    const positions: number[] = [];
    for (let i = 0; i < values.length; i++) {
      const first = values[i];
      while (values[i + 1] - values[i] <= 3) i++;
      positions.push(Math.round((first + values[i]) / 2));
    }
    return positions;
  }
  const found: Grid[] = [];
  for (const group of groups) {
    const borders = centers(group.map((r) => r.y));
    for (let i = 0; i < borders.length - 2; i++) {
      const start = borders[i];
      let j = i + 1;
      while (j + 1 < borders.length && borders[j + 1] - borders[j] < h * 0.2)
        j++;
      const end = borders[j];
      if (j - i < 2 || end - start < 30) continue;
      const vertical: number[] = [];
      for (
        let x = Math.max(0, group[0].start - 6);
        x <= Math.min(w - 1, group[0].end + 6);
        x++
      ) {
        let hits = 0;
        for (let y = start; y <= end; y++) if (dark(x, y)) hits++;
        if (hits >= (end - start) * 0.79) vertical.push(x);
      }
      const xs = centers(vertical);
      if (xs.length < 3 || xs.some((x, k) => k && x - xs[k - 1] < 12)) continue;
      found.push({ xs, ys: borders.slice(i, j + 1) });
      i = j;
    }
  }
  return found.sort((a, b) => a.ys[0] - b.ys[0]);
}
export function cellImage(
  canvas: HTMLCanvasElement,
  g: Grid,
  r: number,
  c: number,
) {
  const x = g.xs[c],
    y = g.ys[r],
    w = g.xs[c + 1] - x,
    h = g.ys[r + 1] - y;
  const pad = Math.max(1, Math.min(7, Math.floor(Math.min(w, h) * 0.16)));
  const scale = Math.min(2, Math.max(1, 40 / h), 96 / h, 1200 / w);
  const cell = document.createElement("canvas");
  cell.width = Math.ceil((w - 2 * pad) * scale) + 24;
  cell.height = Math.ceil((h - 2 * pad) * scale) + 24;
  const ctx = cell.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, cell.width, cell.height);
  ctx.filter = "blur(1px) contrast(160%)";
  ctx.drawImage(
    canvas,
    x + pad,
    y + pad,
    w - 2 * pad,
    h - 2 * pad,
    12,
    12,
    (w - 2 * pad) * scale,
    (h - 2 * pad) * scale,
  );
  return cell;
}
export function withoutTables(input: HTMLCanvasElement, tables: Grid[]) {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = input.width),
    h = (canvas.height = input.height);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(input, 0, 0);
  ctx.fillStyle = "white";
  for (const { xs, ys } of tables)
    ctx.fillRect(
      xs[0] - 5,
      ys[0] - 5,
      xs.at(-1)! - xs[0] + 11,
      ys.at(-1)! - ys[0] + 11,
    );
  // Suppress long page borders and pale shading that confuse page segmentation.
  const data = ctx.getImageData(0, 0, w, h);
  const columns = new Uint32Array(w),
    rows = new Uint32Array(h);
  for (let i = 0; i < w * h; i++)
    if (data.data[i * 4 + 1] < 175) {
      columns[i % w]++;
      rows[Math.floor(i / w)]++;
    }
  for (let i = 0; i < w * h; i++) {
    const gray = data.data[i * 4 + 1];
    const value =
      columns[i % w] > h * 0.55 ||
      rows[Math.floor(i / w)] > w * 0.55 ||
      gray > 190
        ? 255
        : gray;
    data.data[i * 4] = data.data[i * 4 + 1] = data.data[i * 4 + 2] = value;
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}
