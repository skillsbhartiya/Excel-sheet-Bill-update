import { SheetRowItem } from "../types";

export class SheetAuthError extends Error {
  constructor(message = "Your Google session expired. Please sign in again.") {
    super(message);
    this.name = "SheetAuthError";
  }
}

export interface SpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  tabs: { sheetId: number; title: string }[];
}

export interface SheetEndInfo {
  lastSerial: number;
  nextSerial: number;
  lastDataRow: number;
  appendRow: number;
  existingInvoiceCounts: Record<string, number>;
  recentRows: SheetRowItem[];
}

/**
 * Extracts a Google Spreadsheet ID from either a full Sheets URL or a bare ID.
 */
export function parseSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }

  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

function escapeSheetTabName(tabName: string): string {
  return `'${tabName.replace(/'/g, "''")}'`;
}

async function handleSheetResponseError(res: Response): Promise<never> {
  if (res.status === 401) {
    throw new SheetAuthError();
  }
  let message = `Google Sheets error (HTTP ${res.status}).`;
  try {
    const data = await res.json();
    if (data?.error?.message) {
      message = data.error.message;
    }
  } catch {
    // ignore non-JSON body
  }
  if (res.status === 403) {
    throw new Error(
      `Permission denied for this spreadsheet. Make sure your signed-in Google account has Edit access. (${message})`
    );
  }
  if (res.status === 404) {
    throw new Error(
      "Spreadsheet not found. Double-check the Google Sheet URL or ID."
    );
  }
  throw new Error(message);
}

/**
 * Fetches spreadsheet title and tab names (never assumes "Sheet1").
 */
export async function fetchSpreadsheetMeta(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMeta> {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=properties.title,sheets(properties(sheetId,title))`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    await handleSheetResponseError(res);
  }

  const data = await res.json();
  const title = String(data?.properties?.title || "Untitled Spreadsheet");
  const tabs = Array.isArray(data?.sheets)
    ? data.sheets.map((s: { properties?: { sheetId?: number; title?: string } }) => ({
        sheetId: Number(s?.properties?.sheetId ?? 0),
        title: String(s?.properties?.title ?? "Sheet1"),
      }))
    : [];

  return { spreadsheetId, title, tabs };
}

function toSafeNumber(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  const cleaned = String(val ?? "").replace(/[,\s₹$]/g, "").trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Reads Columns A–N to find the true last populated data row, last integer serial in Column A,
 * existing Invoice No. counts for duplicate warning, and the last 5 rows for quick verification.
 */
export async function fetchSheetEndInfo(
  accessToken: string,
  spreadsheetId: string,
  tabName: string
): Promise<SheetEndInfo> {
  const range = `${escapeSheetTabName(tabName)}!A:N`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    await handleSheetResponseError(res);
  }

  const data = await res.json();
  const values: unknown[][] = Array.isArray(data?.values) ? data.values : [];

  let lastDataRow = 1;
  let lastSerial = 0;
  const existingInvoiceCounts: Record<string, number> = {};

  for (let i = 0; i < values.length; i++) {
    const row = values[i] || [];
    const hasAnyContent = row.some(
      (cell) => cell !== "" && cell !== null && String(cell).trim() !== ""
    );
    if (hasAnyContent) {
      lastDataRow = i + 1;
    }

    if (i >= 1) {
      const inv = String(row[3] ?? "").trim().toLowerCase();
      if (inv) {
        existingInvoiceCounts[inv] = (existingInvoiceCounts[inv] || 0) + 1;
      }
    }
  }

  // Find last positive integer serial in Column A scanning from the bottom
  for (let i = values.length - 1; i >= 0; i--) {
    const cell = String((values[i] && values[i][0]) ?? "").trim();
    if (!cell) continue;
    if (/^\d+$/.test(cell)) {
      const num = parseInt(cell, 10);
      if (num > 0) {
        lastSerial = num;
        break;
      }
    }
  }

  if (values.length === 0) {
    lastDataRow = 0;
  }

  // Collect last 5 populated item rows (skipping header row 1 when possible)
  const dataRows: SheetRowItem[] = [];
  const startIdx = values.length > 1 ? 1 : 0;
  for (let i = Math.max(startIdx, values.length - 10); i < values.length; i++) {
    const r = values[i] || [];
    const hasContent = r.some((c) => String(c ?? "").trim() !== "");
    if (!hasContent) continue;
    dataRows.push({
      no: toSafeNumber(r[0]),
      billingDate: String(r[1] ?? ""),
      receivingDate: String(r[2] ?? ""),
      invoiceNo: String(r[3] ?? ""),
      projectName: String(r[4] ?? ""),
      recievedFrom: String(r[5] ?? ""),
      itemName: String(r[6] ?? ""),
      purchaseBy: String(r[7] ?? ""),
      quantity: toSafeNumber(r[8]),
      unit: String(r[9] ?? ""),
      unitPrice: toSafeNumber(r[10]),
      totalPrice: toSafeNumber(r[11]),
      gstAmount: toSafeNumber(r[12]),
      grandTotal: toSafeNumber(r[13]),
    });
  }

  return {
    lastSerial,
    nextSerial: lastSerial + 1,
    lastDataRow,
    appendRow: lastDataRow + 1,
    existingInvoiceCounts,
    recentRows: dataRows.slice(-5),
  };
}

/**
 * Appends rows strictly to Columns A–N using valueInputOption=RAW so DD/MM/YYYY dates
 * and invoice numbers stay exact plain text and numeric columns remain pure numbers.
 * Never touches Columns O+ (Bill To, Remarks, Vehicle).
 */
export async function appendRowsToSheet(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  startRow: number,
  rows: SheetRowItem[]
): Promise<{ updatedRange: string; writeStartRow: number; writeEndRow: number }> {
  const endRow = startRow + rows.length - 1;
  const range = `${escapeSheetTabName(tabName)}!A${startRow}:N${endRow}`;

  const bodyValues = rows.map((r) => [
    r.no, // A: no
    r.billingDate, // B: Billing Date (DD/MM/YYYY text)
    r.receivingDate, // C: Receiving Date (DD/MM/YYYY text)
    r.invoiceNo, // D: Invoice No. (text)
    r.projectName, // E: Project Name
    r.recievedFrom, // F: Recieved From
    r.itemName, // G: Item Name
    r.purchaseBy, // H: Purchase by
    r.quantity, // I: Quantity (number)
    r.unit, // J: Unit
    Number(r.unitPrice.toFixed(2)), // K: Unit Price
    Number(r.totalPrice.toFixed(2)), // L: Total Price
    Number(r.gstAmount.toFixed(2)), // M: Gst Amount
    Number(r.grandTotal.toFixed(2)), // N: Grand Total
  ]);

  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${encodeURIComponent(range)}?valueInputOption=RAW`;

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      range,
      majorDimension: "ROWS",
      values: bodyValues,
    }),
  });

  if (!res.ok) {
    await handleSheetResponseError(res);
  }

  const data = await res.json();
  return {
    updatedRange: String(data?.updatedRange || range),
    writeStartRow: startRow,
    writeEndRow: endRow,
  };
}
