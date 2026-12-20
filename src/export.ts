export type Cell = string | number;

function unsafeCsvText(text: string): boolean {
  let i = 0;
  while (i < text.length && (text.charCodeAt(i) <= 32 || /\s/u.test(text[i]))) i++;
  return /^[=+@-]/u.test(text.slice(i)) || ["\t", "\r", "\n"].includes(text[0]);
}

function numberText(value: number): string {
  if (!Number.isFinite(value)) throw new Error("Export numbers must be finite.");
  return String(value);
}

/** CSV fields containing potential spreadsheet commands are stored as text. */
export function csv(rows: Cell[][]): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          if (typeof cell === "number") return numberText(cell);
          const safe = unsafeCsvText(cell) ? "'" + cell : cell;
          return /[",\r\n]/u.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
        })
        .join(","),
    )
    .join("\r\n");
}

export async function workbook(data: unknown): Promise<Uint8Array> {
  const payload = JSON.stringify(data, (_k, v) => {
    if (typeof v === "number" && !Number.isFinite(v)) throw Error("Numbers must be finite.");
    if (typeof v === "string" && v.length > 32767) throw Error("Excel cells cannot exceed 32767 characters.");
    return v;
  });
  if (window.fieldscale) return new Uint8Array(await window.fieldscale.workbook(payload));
  const response = await fetch("/__fieldscale/workbook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Fieldscale": "quantity-1" },
    body: payload,
    credentials: "omit",
  });
  if (!response.ok || !response.headers.get("content-type")?.includes("spreadsheetml"))
    throw Error("Local Excel export failed. Check Python setup, categories, text and units.");
  return new Uint8Array(await response.arrayBuffer());
}
