import { useState } from "react";
export type Item = {
  id: string;
  version: string;
  revision: number;
  name: string;
  size: number;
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
      const res = await fetch(
        "/api/v1/" +
          role +
          "/documents/" +
          item.id +
          "/versions/" +
          item.version +
          "/chunks/0",
        { cache: "no-store", redirect: "error" },
      );
      if (!res.ok) {
        if ([401, 403, 404].includes(res.status)) onDenied();
        throw Error();
      }
      const file = await res.blob();
      if (file.size !== item.size || file.type !== "application/octet-stream")
        throw Error();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = item.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      set("Download started");
    } catch {
      set("Download unavailable. Try again.");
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
