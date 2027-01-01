import { unzipSync } from "fflate";
import { createWorker, OEM, PSM } from "tesseract.js";

export type Section = {
  source: string;
  text: string;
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
  if (type === "docx")
    return [
      {
        source: "Document body",
        text: nodes(xml("word/document.xml"), "p").map(text).join("\n"),
      },
    ];
  const names = nodes(xml("xl/workbook.xml"), "sheet");
  const links = nodes(xml("xl/_rels/workbook.xml.rels"), "Relationship");
  const strings = files["xl/sharedStrings.xml"]
    ? nodes(xml("xl/sharedStrings.xml"), "si").map(text)
    : [];
  if (names.length > 40) reject("Limit");
  let chars = 0;
  return names.map((sheet, i) => {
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
        const cell = nodes(c, "f").length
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
    return {
      source: sheet.getAttribute("name") || "Sheet " + (i + 1),
      rows,
      text: rows.map((r) => r.join("\t")).join("\n"),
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
      ? Math.min(300 / 72, 3600 / longest, Math.sqrt(9000000 / (view.width * view.height)))
      : Math.min(2, 2500 / longest),
  });
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvas, viewport }).promise;
  return canvas;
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
  const recognize = async (image: Blob | HTMLCanvasElement, source: string) => {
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
      signal.throwIfAborted();
      // Let Tesseract find columns instead of treating the page as one block.
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
      let { data } = await worker.recognize(
        image,
        {},
        { text: true, blocks: true },
      );
      if (!data.text.trim()) {
        signal.throwIfAborted();
        await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK });
        ({ data } = await worker.recognize(image, {}, { text: true, blocks: true }));
      }
      const regions = data.blocks?.flatMap((b) =>
        b.paragraphs.flatMap((p) =>
          p.lines.map((l) => ({
            text: l.text.trim(),
            confidence: Math.round(l.confidence),
          })),
        ),
      );
      return {
        source,
        text: data.text,
        confidence: data.confidence,
        ocr: true,
        regions,
      };
    } catch {
      return reject("OCR failed");
    }
  };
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
          const content = mode === "OCR" ? null : await page.getTextContent();
          const text =
            content?.items
              .map(
                (item: { str: string; hasEOL: boolean }) =>
                  (item.str || "") + (item.hasEOL ? "\n" : " "),
              )
              .join("")
              .trim() || "";
          sections.push(
            text || mode === "Text"
              ? { source, text }
              : await recognize(await raster(page, true), source),
          );
          page.cleanup();
        }
        return sections;
      } finally {
        await doc.loadingTask.destroy();
      }
    }
    if (["jpg", "jpeg", "png"].includes(type)) {
      const img = await createImageBitmap(file);
      const pixels = img.width * img.height;
      img.close();
      if (pixels > 16000000) reject("Limit");
      return [await recognize(file, "Image 1")];
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    return type === "txt"
      ? [{ source: "Text file", text: decode(bytes) }]
      : office(bytes, type);
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}
