import { useState } from "react";
export type Item = {
  id: string;
  version: string;
  revision: number;
  name: string;
  size: number;
  sha256?: string;
  kind: "DOCUMENT" | "KNOWLEDGE";
  eligible?: boolean;
  private?: boolean;
  text?: string;
};
export const dateTime = (n: number) =>
  new Date(n).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
export async function sha256(bytes: ArrayBuffer) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function original(
  item: Item,
  role: "owner" | "restricted",
  onDenied: () => void,
) {
  const parts: ArrayBuffer[] = [];
  if (item.size < 1 || item.size > 10000000) throw Error();
  for (let offset = 0; offset < item.size; offset += 262144) {
    const res = await fetch(
      "/api/v1/" +
        role +
        "/documents/" +
        item.id +
        "/versions/" +
        item.version +
        "/chunks/" +
        parts.length,
      { cache: "no-store", redirect: "error" },
    );
    if (!res.ok) {
      if ([401, 403, 404].includes(res.status)) onDenied();
      throw Error();
    }
    const data = await res.arrayBuffer();
    if (
      data.byteLength !== Math.min(262144, item.size - offset) ||
      res.headers.get("content-type") !== "application/octet-stream"
    )
      throw Error();
    parts.push(data);
  }
  const blob = new Blob(parts, { type: "application/octet-stream" });
  if (!item.sha256 || (await sha256(await blob.arrayBuffer())) !== item.sha256)
    throw Error("File integrity verification failed.");
  return blob;
}
export function Download({
  item,
  role,
  onDenied,
}: {
  item: Item;
  role: "owner" | "restricted";
  onDenied: () => void;
}) {
  const [status, set] = useState("");
  async function get() {
    set("Downloading…");
    try {
      const file = await original(item, role, onDenied);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = item.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      set("Download started");
    } catch (error) {
      set(
        error instanceof Error && error.message.includes("integrity")
          ? error.message
          : "Download unavailable. Try again.",
      );
    }
  }
  return (
    <div>
      <button
        className="primary"
        disabled={status === "Downloading…"}
        onClick={get}
      >
        Download original
      </button>
      <small role="status">{status}</small>
    </div>
  );
}
