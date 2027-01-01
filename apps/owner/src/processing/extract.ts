import { unzipSync } from "fflate";
import { createWorker, OEM, PSM } from "tesseract.js";
import { grids, cellImage, withoutTables, punctuation } from "./grid";
import {
  nativePage,
  prepareImage,
  quality,
  removeNative,
  type Line,
  assemble,
  contrast,
} from "./layout";

export type Section = {
  source: string;
  text: string;
  method?: "Native" | "OCR" | "Mixed" | "Text" | "Word" | "Spreadsheet";
  warnings?: string[];
  nativeText?: string;
  ocr?: boolean;
  confidence?: number;
  regions?: { text: string; confidence: number }[];
  rows?: string[][];
};
const reject = (reason: string): never => {
  throw Error(reason);
};
const decode = (bytes: Uint8Array) =>
  new TextDecoder("utf-8", { fatal: true }).decode(bytes);
function office(bytes: Uint8Array, type: string): Section[] {
  let total = 0,
    entries = 0;
  if (!bytes.length) reject("Malformed");
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (
        ++entries > 1500 ||
        (total += f.originalSize) > 20000000 ||
        f.originalSize > 8000000
      )
        reject("Limit");
      if (
        /macro|vbaProject|activex|embeddings|externalLinks|\.\.\//i.test(f.name)
      )
        reject("Unsafe");
      return /(\.rels|\.xml)$/i.test(f.name);
    },
  });
  const xml = (name: string) => {
    const s = decode(files[name] || new Uint8Array());
    if (
      /<!DOCTYPE|<!ENTITY|TargetMode\s*=\s*["']External|macroEnabled|<w:altChunk|DDEAUTO/i.test(
        s,
      )
    )
      reject("Unsafe");
    const doc = new DOMParser().parseFromString(s, "application/xml");
    if (doc.querySelector("parsererror")) reject("Malformed");
    return doc;
  };
  for (const name of Object.keys(files))
    if (name.endsWith(".rels") || name === "[Content_Types].xml") xml(name);
  const nodes = (parent: Document | Element, n: string) =>
    Array.from(parent.getElementsByTagNameNS("*", n));
  const text = (parent: Element) =>
    nodes(parent, "t")
      .map((t) => t.textContent)
      .join("");
  if (type === "docx") {
    const document = xml("word/document.xml");
    const body = nodes(document, "body")[0];
    if (!body) return reject("Malformed");
    const paragraph = (p: Element) =>
      Array.from(p.getElementsByTagNameNS("*", "*"))
        .map((n) =>
          n.localName === "t"
            ? n.textContent
            : n.localName === "tab"
              ? "\t"
              : ["br", "cr"].includes(n.localName)
                ? "\n"
                : "",
        )
        .join("");
    const blocks = Array.from(body.children).map((n) => {
      if (n.localName === "p") return paragraph(n);
      if (n.localName === "tbl")
        return nodes(n, "tr")
          .map((row) =>
            nodes(row, "tc")
              .map((cell) => nodes(cell, "p").map(paragraph).join(" "))
              .join("\t"),
          )
          .join("\n");
      return nodes(n, "p").map(paragraph).join("\n");
    });
    const value = blocks.join("\n");
    const warnings = quality(value);
    if (nodes(body, "drawing").length || nodes(body, "pict").length)
      warnings.push(
        "Embedded pictures are not transcribed. Check the original.",
      );
    return [{ source: "Document body", method: "Word", text: value, warnings }];
  }
  const names = nodes(xml("xl/workbook.xml"), "sheet");
  const links = nodes(xml("xl/_rels/workbook.xml.rels"), "Relationship");
  const strings = files["xl/sharedStrings.xml"]
    ? nodes(xml("xl/sharedStrings.xml"), "si").map(text)
    : [];
  if (names.length > 40) reject("Limit");
  let chars = 0;
  return names.map((sheet, i): Section => {
    let formulas = false;
    const id = sheet.getAttribute("r:id");
    const target =
      links.find((l) => l.getAttribute("Id") === id)?.getAttribute("Target") ||
      "";
    const path = target.startsWith("/") ? target.slice(1) : "xl/" + target;
    if (!/^xl\/worksheets\/[^/]+\.xml$/.test(path)) reject("Unsupported");
    const rows = nodes(xml(path), "row").map((row, r) => {
      const result = [row.getAttribute("r") || String(r + 1)];
      for (const c of nodes(row, "c")) {
        let col = 0;
        for (const ch of c.getAttribute("r")?.match(/^[A-Z]+/)?.[0] || "")
          col = 26 * col + ch.charCodeAt(0) - 64;
        if (col > 100 || result.length > 101) reject("Limit");
        const value = nodes(c, "v")[0]?.textContent || "";
        const formula = nodes(c, "f").length > 0;
        formulas ||= formula;
        const cell = formula
          ? "[Formula omitted]"
          : c.getAttribute("t") === "s"
            ? strings[Number(value)] || ""
            : value || text(c);
        if ((chars += cell.length) > 3000000) reject("Limit");
        while (result.length < col) result.push("");
        result.push(cell);
      }
      return result;
    });
    if (rows.length > 10000) reject("Limit");
    const value = rows.map((r) => r.join("\t")).join("\n");
    const warnings = quality(value);
    if (formulas)
      warnings.push("Formulas omitted. Check values against the workbook.");
    return {
      method: "Spreadsheet",
      warnings,
      source: sheet.getAttribute("name") || "Sheet " + (i + 1),
      rows,
      text: value,
    };
  });
}
const pdfModule = "/pdf.mjs";
export async function pdfFile(file: Blob) {
  const pdf = await import(pdfModule);
  pdf.GlobalWorkerOptions.workerSrc = "/pdf-worker.mjs";
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (
    /\/(?:JavaScript|JS|Launch|RichMedia|OpenAction|EmbeddedFile|XFA)\b/.test(
      new TextDecoder("latin1").decode(bytes),
    )
  )
    reject("Unsafe");
  const task = pdf.getDocument({
    data: bytes,
    stopAtErrors: true,
    useWasm: false,
    useWorkerFetch: false,
    maxImageSize: 16000000,
    isEvalSupported: false,
  });
  try {
    const doc = await task.promise;
    if (doc.numPages > 80) reject("Limit");
    if ((await doc.getJSActions()) || (await doc.getAttachments())?.size)
      reject("Unsafe");
    return doc;
  } catch (err) {
    await task.destroy();
    if (err instanceof Error && err.name === "PasswordException")
      reject("Protected");
    if (err instanceof Error && err.name === "InvalidPDFException")
      reject("Malformed");
    throw err;
  }
}
export async function raster(page: any, forOcr = false) {
  const view = page.getViewport({ scale: 1 });
  // Render small print at up to 300 dpi without enlarging the UI preview.
  const longest = Math.max(view.width, view.height);
  const viewport = page.getViewport({
    scale: forOcr
      ? Math.min(
          300 / 72,
          3600 / longest,
          Math.sqrt(9000000 / (view.width * view.height)),
        )
      : Math.min(
          2,
          2500 / longest,
          Math.sqrt(5000000 / (view.width * view.height)),
        ),
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas;
}
function paragraphs(lines: Line[]) {
  const result: { text: string; confidence: number }[] = [];
  for (const [i, line] of lines.entries()) {
    const prev = lines[i - 1],
      last = result.at(-1);
    if (
      last &&
      prev &&
      !line.text.includes("\t") &&
      !prev.text.includes("\t") &&
      line.y > prev.y &&
      line.y - prev.y < 2.1 * Math.max(line.h, prev.h) &&
      Math.abs(line.x - prev.x) < 0.035 &&
      !prev.text.endsWith(":")
    ) {
      last.text += "\n" + line.text;
      last.confidence = Math.min(last.confidence, line.confidence ?? 0);
    } else result.push({ text: line.text, confidence: line.confidence ?? 0 });
  }
  return result;
}
export async function extract(
  file: Blob,
  type: string,
  mode: string,
  signal: AbortSignal,
  progress: (page: number, total: number) => void,
) {
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  const stop = () => {
    void worker?.terminate();
  };
  signal.addEventListener("abort", stop);
  const recognize = async (
    image: HTMLCanvasElement,
    source: string,
    allowTurn = true,
  ) => {
    signal.throwIfAborted();
    try {
      worker ??= await createWorker(["eng", "tel"], OEM.LSTM_ONLY, {
        workerPath: "/ocr.js",
        workerBlobURL: false,
        corePath: location.origin + "/ocr-core.js",
        langPath: location.origin,
        cacheMethod: "none",
        errorHandler: () => {},
      });
      const pass = async (canvas: HTMLCanvasElement, mode: PSM) => {
        signal.throwIfAborted();
        await worker!.setParameters({ tessedit_pageseg_mode: mode });
        const { data } = await worker!.recognize(
          canvas,
          { rotateAuto: true },
          { text: true, blocks: true },
        );
        const lines: Line[] = [];
        for (const block of data.blocks || [])
          for (const para of block.paragraphs)
            for (const l of para.lines) {
              const { x0, x1, y0, y1 } = l.bbox;
              if (l.text.trim())
                lines.push({
                  text: l.text.trim(),
                  confidence: Math.max(
                    0,
                    Math.min(100, Math.round(l.confidence)),
                  ),
                  x: x0 / canvas.width,
                  y: (y0 + y1) / 2 / canvas.height,
                  w: (x1 - x0) / canvas.width,
                  h: (y1 - y0) / canvas.height,
                });
            }
        const confidence = Math.max(
          0,
          Math.min(100, Math.round(data.confidence) || 0),
        );
        const letters = data.text.match(/[\p{L}\p{N}]/gu)?.length || 0;
        const score = letters
          ? confidence * Math.log2(1 + Math.min(letters, 150))
          : -1;
        return { lines, confidence, text: data.text.trim(), score };
      };
      const detected = grids(image);
      const cellCount = detected.reduce(
        (n, g) => n + (g.xs.length - 1) * (g.ys.length - 1),
        0,
      );
      const tables = cellCount <= 120 ? detected : [];
      const body = tables.length ? withoutTables(image, tables) : image;
      let best = await pass(body, PSM.AUTO);
      const retryAt = async (turn: number, mode: PSM) => {
        const copy = contrast(body, turn);
        try {
          return await pass(copy, mode);
        } finally {
          copy.width = copy.height = 0;
        }
      };
      const weakLine = best.lines.some((l) => l.confidence! < 60);
      if (best.score < 0 || best.confidence < 80 || weakLine) {
        const retry = await retryAt(
          0,
          best.lines.length > 3 ? PSM.AUTO : PSM.SINGLE_BLOCK,
        );
        if (
          retry.score > best.score &&
          retry.text.length >= best.text.length * 0.7
        )
          best = retry;
      }
      let turned = false;
      if (
        !tables.length &&
        allowTurn &&
        (best.score < 0 || best.confidence < 55)
      ) {
        for (const turn of [1, -1, 2]) {
          const retry = await retryAt(turn, PSM.AUTO);
          if (retry.score > best.score) {
            best = retry;
            turned = true;
            if (best.confidence >= 90) break;
          }
        }
      }
      if (tables.length) {
        const latinOnly =
          /[a-z]{3}/i.test(best.text) && !/[\u0c00-\u0c7f]/u.test(best.text);
        if (latinOnly) {
          await worker.reinitialize("eng", OEM.LSTM_ONLY);
          const smooth = document.createElement("canvas");
          smooth.width = body.width;
          smooth.height = body.height;
          const ctx = smooth.getContext("2d")!;
          ctx.filter = "blur(1px) contrast(135%)";
          ctx.drawImage(body, 0, 0);
          const prose = await pass(smooth, PSM.AUTO);
          smooth.width = smooth.height = 0;
          if (
            prose.score > best.score &&
            prose.text.length >= best.text.length * 0.9
          ) {
            best = prose;
          }
        }
        const pageLines = best.lines;
        await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
        for (const g of tables) {
          const rows: string[] = [];
          let lowest = 100;
          for (let r = 0; r < g.ys.length - 1; r++) {
            const cells: string[] = [];
            for (let c = 0; c < g.xs.length - 1; c++) {
              signal.throwIfAborted();
              const cell = cellImage(image, g, r, c);
              const { data } = await worker.recognize(cell);
              cell.width = cell.height = 0;
              const value = data.text.replace(/\s+/g, " ").trim();
              const numeric =
                /(?:%|percentage|amount|price|cost|rate|score|marks)/i.test(
                  rows[0]?.split("\t")[c] || "",
                );
              const read = numeric ? punctuation(image, g, r, c, value) : value;
              if (read !== value) lowest = 0;
              cells.push(read);
              lowest = Math.min(
                lowest,
                Math.max(0, Math.round(data.confidence) || 0),
              );
            }
            rows.push(cells.join("\t"));
          }
          pageLines.push({
            text: rows.join("\n"),
            x: g.xs[0] / image.width,
            y: g.ys[0] / image.height,
            w: (g.xs.at(-1)! - g.xs[0]) / image.width,
            h: 0.001,
            confidence: lowest,
          });
        }
        if (latinOnly) await worker.reinitialize("eng+tel", OEM.LSTM_ONLY);
        pageLines.sort((a, b) => a.y - b.y);
        best.text = paragraphs(pageLines)
          .map((p) => p.text)
          .join("\n\n");
      }
      const warnings = quality(best.text);
      if (tables.length)
        warnings.push(
          "Scanned table detected. Check headings, dates and decimal points against the original. Empty cells may be unreadable.",
        );
      if (cellCount > 120)
        warnings.push(
          "Large table detected. Individual cells were not processed. Verify the complete table.",
        );
      if (turned)
        warnings.push("OCR used a rotated copy. Check reading order.");
      if (
        weakLine ||
        best.confidence < 90 ||
        best.lines.some((l) => l.confidence! < 90)
      )
        warnings.push(
          "Low OCR confidence. Compare the text with the original.",
        );
      const section: Section = {
        source,
        method: "OCR",
        ocr: true,
        confidence: best.confidence,
        text: best.text,
        warnings,
        regions: paragraphs(best.lines),
      };
      return { section, lines: best.lines };
    } catch {
      signal.throwIfAborted();
      return reject("OCR failed");
    }
  };
  async function readPage(page: any, source: string): Promise<Section> {
    if (mode === "OCR")
      return (await recognize(await raster(page, true), source)).section;
    const native = await nativePage(page);
    const warnings = quality(native.text);
    const damaged = warnings.length > 0 || native.rotated;
    if (native.rotated) warnings.push("Rotated text detected. Verify layout.");
    if (native.cols)
      warnings.push("Multiple columns detected. Check reading order.");
    const { OPS } = await import(pdfModule);
    const images = new Set([
      OPS.paintImageXObject,
      OPS.paintInlineImageXObject,
      OPS.paintImageXObjectRepeat,
      OPS.paintImageMaskXObject,
      OPS.paintInlineImageXObjectGroup,
    ]);
    const hasImage = (await page.getOperatorList()).fnArray.some((op: number) =>
      images.has(op),
    );
    const sparse = (native.text.match(/[\p{L}\p{N}]/gu)?.length || 0) < 24;
    const original: Section = {
      source,
      method: "Native",
      text: native.text,
      warnings,
    };
    if (mode === "Text") {
      if (hasImage)
        warnings.push(
          "Text mode skips embedded images. Use Automatic detection to include scans.",
        );
      return original;
    }
    if (!native.text)
      return (await recognize(await raster(page, true), source)).section;
    if (!hasImage && !damaged && !sparse) return original;
    const canvas = await raster(page, true);
    // Mask trusted glyphs so the same words aren't transcribed twice.
    if (!damaged) removeNative(canvas, native.lines);
    if (!damaged && !hasImage) {
      const probe = document.createElement("canvas");
      probe.width = probe.height = 256;
      const ctx = probe.getContext("2d")!;
      ctx.drawImage(canvas, 0, 0, 256, 256);
      if (
        !ctx
          .getImageData(0, 0, 256, 256)
          .data.some((value, i) => i % 4 !== 3 && value < 235)
      ) {
        warnings.push(
          "Very little text found. Check that the page is complete.",
        );
        return original;
      }
    }
    const { section, lines } = await recognize(canvas, source, damaged);
    if (!section.text) {
      if (hasImage || damaged || sparse)
        warnings.push(
          "No additional readable text found. Check the page for missing content.",
        );
      return original;
    }
    if (damaged) {
      if ((section.confidence || 0) < 65) {
        warnings.push(
          "OCR alternative was uncertain. Check the original or retry OCR.",
        );
        return original;
      }
      section.nativeText = native.text;
      section.warnings!.push(
        "Native text was unreliable. Compare the OCR result and the original.",
      );
      return section;
    }
    const extra = lines.filter(
      (l) =>
        !native.lines.some(
          (n) =>
            Math.abs(n.y - l.y) < Math.max(l.h, n.h) &&
            n.text.trim().toLowerCase() === l.text.toLowerCase(),
        ),
    );
    if (lines.length && !extra.length) return original;
    const mixed = assemble([...native.lines, ...extra]);
    return {
      source,
      method: "Mixed",
      nativeText: native.text,
      ocr: true,
      confidence: section.confidence,
      text: extra.length ? mixed.text : native.text + "\n" + section.text,
      regions: paragraphs(extra),
      warnings: [
        ...warnings,
        ...section.warnings!,
        "Native and scanned text combined. Check reading order and any duplicate lines.",
      ],
    };
  }
  try {
    progress(1, 1);
    if (type === "pdf") {
      const doc = await pdfFile(file);
      const sections: Section[] = [];
      try {
        for (let i = 1; i <= doc.numPages; i++) {
          signal.throwIfAborted();
          progress(i, doc.numPages);
          const page = await doc.getPage(i),
            source = "Page " + i;
          if (await page.getJSActions()) reject("Unsafe");
          try {
            sections.push(await readPage(page, source));
          } finally {
            page.cleanup();
          }
        }
        return sections;
      } finally {
        await doc.loadingTask.destroy();
      }
    }
    if (["jpg", "jpeg", "png"].includes(type)) {
      return [(await recognize(await prepareImage(file), "Image 1")).section];
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (type === "txt") {
      const text = decode(bytes).replace(/\r\n?/g, "\n");
      return [
        {
          source: "Text file",
          method: "Text",
          text,
          warnings: quality(text),
        } satisfies Section,
      ];
    }
    if (type !== "docx" && type !== "xlsx") return reject("Unsupported");
    return office(bytes, type);
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}
