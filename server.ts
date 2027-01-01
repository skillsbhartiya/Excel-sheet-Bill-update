import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "application/pdf",
]);

interface RawExtractedItem {
  itemName?: string;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  totalPrice?: number;
  gstAmount?: number;
  gstRate?: number;
}

interface RawExtractedInvoice {
  billingDate?: string;
  invoiceNo?: string;
  vendorName?: string;
  billTaxableSubtotal?: number;
  totalGstAmount?: number;
  billGrandTotal?: number;
  items?: RawExtractedItem[];
}

export interface SheetRowItem {
  no: number;
  billingDate: string;
  receivingDate: string;
  invoiceNo: string;
  projectName: string;
  recievedFrom: string;
  itemName: string;
  purchaseBy: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  totalPrice: number;
  gstAmount: number;
  grandTotal: number;
  gstRateApplied: number;
}

function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function round3(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

function toNumber(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const cleaned = value
      .replace(/rs\.?|inr|[₹$,\s%]/gi, "")
      .replace(/\/-+$/g, "")
      .trim();
    if (!cleaned) return fallback;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

const MONTH_MAP: Record<string, string> = {
  jan: "01", january: "01",
  feb: "02", february: "02",
  mar: "03", march: "03",
  apr: "04", april: "04",
  may: "05",
  jun: "06", june: "06",
  jul: "07", july: "07",
  aug: "08", august: "08",
  sep: "09", sept: "09", september: "09",
  oct: "10", october: "10",
  nov: "11", november: "11",
  dec: "12", december: "12",
};

function formatDateDDMMYYYY(input?: string): string {
  if (!input || !input.trim()) return "";
  const trimmed = input.trim();

  // YYYY-MM-DD (HTML date picker)
  const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y}`;
  }

  // DD-MMM-YYYY or DD MMM YY (common on Indian GST invoices)
  const namedMatch = trimmed.match(/^(\d{1,2})[\s\-/.]+([A-Za-z]+)[\s\-/.]+(\d{2,4})$/);
  if (namedMatch) {
    const [, d, mon, yRaw] = namedMatch;
    const mm = MONTH_MAP[mon.toLowerCase()];
    if (mm) {
      const y = yRaw.length === 2 ? `20${yRaw}` : yRaw;
      return `${d.padStart(2, "0")}/${mm}/${y}`;
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (dmyMatch) {
    let [, d, m, y] = dmyMatch;
    if (y.length === 2) y = `20${y}`;
    return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y}`;
  }

  return trimmed;
}

function isLikelyGstSlab(ratePercent: number): boolean {
  const slabs = [0.25, 3, 5, 12, 18, 28];
  return slabs.some((slab) => Math.abs(ratePercent - slab) <= 0.4);
}

function normalizeMimeType(mime: string): "image/jpeg" | "image/png" | "application/pdf" {
  if (mime === "image/jpg") return "image/jpeg";
  if (mime === "image/png") return "image/png";
  if (mime === "application/pdf") return "application/pdf";
  return "image/jpeg";
}

function extractInvoiceRows(
  parsed: RawExtractedInvoice,
  params: {
    purchaseBy: string;
    projectName: string;
    receivingDate: string;
    startSerial: number;
    gstMode: "auto" | "fixed";
    gstRateOverride: number | null;
  }
): {
  rows: SheetRowItem[];
  invoiceNo: string;
  vendorName: string;
  billingDate: string;
  totalGst: number;
  grandTotal: number;
  billCheck: {
    extractedSubtotal: number;
    printedSubtotal: number;
    extractedGst: number;
    printedGst: number;
    extractedGrandTotal: number;
    printedGrandTotal: number;
  };
  verificationWarnings: string[];
} {
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
  if (rawItems.length === 0) {
    throw new Error(
      "No line items could be detected on this invoice. Please upload a clearer image or PDF."
    );
  }

  const billingDate = formatDateDDMMYYYY(parsed.billingDate);
  const receivingDate = formatDateDDMMYYYY(params.receivingDate);
  const invoiceNo = (parsed.invoiceNo || "").trim();
  const vendorName = (parsed.vendorName || "").trim();
  const printedSubtotal = Math.max(
    0,
    round2(toNumber(parsed.billTaxableSubtotal, 0))
  );
  const billTotalGst = Math.max(0, round2(toNumber(parsed.totalGstAmount, 0)));
  const billGrandTotal = Math.max(0, round2(toNumber(parsed.billGrandTotal, 0)));
  const verificationWarnings: string[] = [];

  // Step 1: normalize quantities (3 decimals safe), unit prices, and taxable line totals (respecting line discounts)
  const intermediate = rawItems.map((item, idx) => {
    const itemName = (item.itemName || "Unnamed Item").trim();
    const rawQty = toNumber(item.quantity, 0);
    const quantity = rawQty > 0 ? round3(rawQty) : 1;
    let unitPrice = round2(Math.max(0, toNumber(item.unitPrice, 0)));
    const rawTotalPrice = round2(Math.max(0, toNumber(item.totalPrice, 0)));

    if (unitPrice === 0 && rawTotalPrice > 0) {
      unitPrice = round2(rawTotalPrice / quantity);
    }

    const computedTotal = round2(quantity * unitPrice);
    let totalPrice = computedTotal;

    if (rawTotalPrice > 0) {
      // Trust the printed taxable amount when present (preserves line discounts & exact invoice rounding)
      totalPrice = rawTotalPrice;
      const diff = Math.abs(computedTotal - rawTotalPrice);
      if (computedTotal > 0 && diff > 1) {
        verificationWarnings.push(
          `Item ${idx + 1} (${itemName}): Qty × Rate (${computedTotal.toFixed(
            2
          )}) differs from printed amount (${rawTotalPrice.toFixed(
            2
          )}) — used printed amount (check discount or rate).`
        );
      }
    } else if (computedTotal <= 0) {
      verificationWarnings.push(
        `Item ${idx + 1} (${itemName}): Quantity or Rate appears to be 0. Please verify.`
      );
    }

    const rawGstAmount = round2(Math.max(0, toNumber(item.gstAmount, 0)));
    const gstRate = Math.max(0, toNumber(item.gstRate, 0));

    return {
      itemName,
      quantity,
      unit: (item.unit || "Pcs").trim(),
      unitPrice,
      totalPrice,
      rawGstAmount,
      gstRate,
    };
  });

  const subtotal = round2(
    intermediate.reduce((sum, row) => sum + row.totalPrice, 0)
  );

  let gstAmounts: number[] = [];
  let appliedRates: number[] = [];

  if (params.gstMode === "fixed" && params.gstRateOverride !== null) {
    // Explicit user-selected or custom GST percentage applies uniformly to every row
    const fixedRate = Math.max(0, Math.min(100, round2(params.gstRateOverride)));
    gstAmounts = intermediate.map((row) =>
      round2((row.totalPrice * fixedRate) / 100)
    );
    appliedRates = intermediate.map(() => fixedRate);
  } else {
    // Auto mode: calculate according to bill (item amount -> item/HSN rate -> total GST -> slab-checked grandTotal - taxable)
    const hasExplicitLineGst = intermediate.some((row) => row.rawGstAmount > 0);
    const hasLineGstRates = intermediate.some((row) => row.gstRate > 0);

    let effectiveBillGst = billTotalGst;
    if (effectiveBillGst === 0 && billGrandTotal > 0) {
      const base = printedSubtotal > 0 ? printedSubtotal : subtotal;
      if (base > 0 && billGrandTotal > base + 1) {
        const candidateGst = round2(billGrandTotal - base);
        const impliedRate = (candidateGst / base) * 100;
        if (isLikelyGstSlab(impliedRate)) {
          effectiveBillGst = candidateGst;
        }
      }
    }

    if (hasExplicitLineGst) {
      gstAmounts = intermediate.map((row) => {
        if (row.rawGstAmount > 0) return row.rawGstAmount;
        if (row.gstRate > 0) return round2((row.totalPrice * row.gstRate) / 100);
        return 0;
      });
      appliedRates = intermediate.map((row, idx) =>
        row.gstRate > 0
          ? round2(row.gstRate)
          : row.totalPrice > 0
          ? round2((gstAmounts[idx] / row.totalPrice) * 100)
          : 0
      );
    } else if (hasLineGstRates) {
      gstAmounts = intermediate.map((row) =>
        row.gstRate > 0 ? round2((row.totalPrice * row.gstRate) / 100) : 0
      );
      appliedRates = intermediate.map((row) => round2(row.gstRate));
    } else if (effectiveBillGst > 0 && subtotal > 0) {
      // Distribute bill-level GST proportionally across line items, reconciling rounding on last item
      let runningGst = 0;
      gstAmounts = intermediate.map((row, idx) => {
        if (idx === intermediate.length - 1) {
          return round2(Math.max(0, effectiveBillGst - runningGst));
        }
        const share = round2((effectiveBillGst * row.totalPrice) / subtotal);
        runningGst = round2(runningGst + share);
        return share;
      });
      const impliedRate = round2((effectiveBillGst / subtotal) * 100);
      appliedRates = intermediate.map(() => impliedRate);
    } else {
      gstAmounts = intermediate.map(() => 0);
      appliedRates = intermediate.map(() => 0);
    }
  }

  const rows: SheetRowItem[] = intermediate.map((item, idx) => {
    const gstAmount = round2(gstAmounts[idx] ?? 0);
    const grandTotal = round2(item.totalPrice + gstAmount);

    return {
      no: params.startSerial + idx,
      billingDate,
      receivingDate,
      invoiceNo,
      projectName: params.projectName,
      recievedFrom: vendorName,
      itemName: item.itemName,
      purchaseBy: params.purchaseBy,
      quantity: item.quantity,
      unit: item.unit,
      unitPrice: item.unitPrice,
      totalPrice: item.totalPrice,
      gstAmount,
      grandTotal,
      gstRateApplied: appliedRates[idx] ?? 0,
    };
  });

  const totalGst = round2(rows.reduce((sum, r) => sum + r.gstAmount, 0));
  const grandTotal = round2(rows.reduce((sum, r) => sum + r.grandTotal, 0));

  // Cross-verify extracted totals against printed bill totals
  if (printedSubtotal > 0 && Math.abs(subtotal - printedSubtotal) > 2) {
    verificationWarnings.push(
      `Taxable subtotal mismatch: extracted items sum to ${subtotal.toFixed(
        2
      )}, but bill shows ${printedSubtotal.toFixed(2)}.`
    );
  }
  if (
    params.gstMode === "auto" &&
    billTotalGst > 0 &&
    Math.abs(totalGst - billTotalGst) > 2
  ) {
    verificationWarnings.push(
      `GST mismatch: calculated GST is ${totalGst.toFixed(
        2
      )}, but bill prints ${billTotalGst.toFixed(2)}.`
    );
  }
  if (
    params.gstMode === "auto" &&
    billGrandTotal > 0 &&
    Math.abs(grandTotal - billGrandTotal) > 3
  ) {
    verificationWarnings.push(
      `Grand Total mismatch: calculated ${grandTotal.toFixed(
        2
      )}, but bill prints ${billGrandTotal.toFixed(2)} (check round-off, freight, or missed items).`
    );
  }

  return {
    rows,
    invoiceNo,
    vendorName,
    billingDate,
    totalGst,
    grandTotal,
    billCheck: {
      extractedSubtotal: subtotal,
      printedSubtotal,
      extractedGst: totalGst,
      printedGst: billTotalGst,
      extractedGrandTotal: grandTotal,
      printedGrandTotal: billGrandTotal,
    },
    verificationWarnings,
  };
}

const app = express();
app.use(express.json({ limit: "25mb" }));

app.post("/api/extract-invoice", async (req, res) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({
        error:
          "GEMINI_API_KEY is not configured in the server environment. Please check Settings > Secrets.",
      });
    }

    const {
      fileBase64,
      mimeType,
      purchaseBy,
      projectName,
      receivingDate,
      startSerial,
      gstMode,
      gstRate,
    } = req.body ?? {};

    if (typeof fileBase64 !== "string" || !fileBase64.trim()) {
      return res.status(400).json({ error: "Please upload an invoice image or PDF." });
    }

    const rawMime = typeof mimeType === "string" ? mimeType.toLowerCase().trim() : "";
    if (!ALLOWED_MIME_TYPES.has(rawMime)) {
      return res.status(400).json({
        error: "Unsupported file type. Please upload a JPG, PNG, or PDF invoice.",
      });
    }

    const normalizedMime = normalizeMimeType(rawMime);
    const cleanedBase64 = fileBase64.includes(",")
      ? fileBase64.split(",")[1].trim()
      : fileBase64.trim();

    const cleanPurchaseBy =
      typeof purchaseBy === "string" ? purchaseBy.trim() : "";
    const cleanProjectName =
      typeof projectName === "string" ? projectName.trim() : "";
    const cleanReceivingDate =
      typeof receivingDate === "string" ? receivingDate.trim() : "";
    const parsedSerial = Number(startSerial);
    const safeStartSerial =
      Number.isInteger(parsedSerial) && parsedSerial >= 1 ? parsedSerial : 1;

    const cleanGstMode: "auto" | "fixed" =
      gstMode === "fixed" ? "fixed" : "auto";
    let cleanGstRate: number | null = null;
    if (cleanGstMode === "fixed") {
      const parsedRate = Number(gstRate);
      if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 100) {
        return res.status(400).json({
          error: "Please enter a valid GST percentage between 0 and 100.",
        });
      }
      cleanGstRate = round2(parsedRate);
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });

    const contentBlock =
      normalizedMime === "application/pdf"
        ? {
            type: "document" as const,
            mime_type: "application/pdf",
            data: cleanedBase64,
          }
        : {
            type: "image" as const,
            mime_type: normalizedMime,
            data: cleanedBase64,
          };

    const promptText = `Extract all header details, printed totals, and EVERY individual line item from this invoice or tax bill with 100% numeric accuracy.

Rules:
1. billingDate: Return strictly in DD/MM/YYYY format (e.g. 28/12/2026). Leave empty string if missing.
2. invoiceNo: Exact invoice/bill number as printed (e.g. R-491/26-27).
3. vendorName: Supplier/Seller company name (NOT the buyer).
4. billTaxableSubtotal: Printed taxable subtotal BEFORE GST (sum of line amounts before tax). Return 0 if not printed.
5. totalGstAmount: Total GST/tax amount on the entire bill (sum of CGST + SGST + IGST, checking BOTH bottom totals and any HSN/SAC tax summary table). Return 0 if tax-free or not shown.
6. billGrandTotal: Final payable grand total amount printed at the bottom of the bill (including taxes, excluding unrelated prior balances). Return 0 if not visible.
7. items: Extract EVERY purchased item row in exact top-to-bottom order. Do NOT skip, merge, or duplicate rows. Do NOT include subtotal, CGST/SGST, round-off, freight, or grand total summary rows as items.
   - itemName: Exact item description/name as printed.
   - quantity: Exact numeric quantity (do NOT drop decimals like 2.5 or 1.255; never confuse serial number or HSN code with quantity).
   - unit: Exact unit of measure such as Pcs, Nos, Kg, Box, Set, Mtr, Ltr, Pkt.
   - unitPrice: Pre-tax rate per single unit as a plain number (do NOT confuse MRP with pre-tax Rate).
   - totalPrice: Pre-tax taxable line amount for that row after any line discount (printed Amount column before tax).
   - gstAmount: Specific GST amount for THIS item (sum of item CGST + SGST or IGST). Return 0 if not shown per item.
   - gstRate: Combined GST percentage rate for this item (e.g. if CGST 9% + SGST 9%, return 18; if IGST 5%, return 5). IMPORTANT: Also inspect any HSN/SAC tax summary table at the bottom of the bill and match each item's HSN code to find its GST %. Return 0 if not shown anywhere.

Return all numeric values as plain numbers without currency symbols or commas.`;

    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      store: false,
      generation_config: {
        thinking_level: "minimal",
      },
      system_instruction:
        "You are an expert Indian GST invoice OCR extractor. Output strictly valid JSON conforming to the requested schema with exact numeric values from the bill.",
      input: [contentBlock, { type: "text", text: promptText }],
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            billingDate: { type: "string" },
            invoiceNo: { type: "string" },
            vendorName: { type: "string" },
            billTaxableSubtotal: { type: "number" },
            totalGstAmount: { type: "number" },
            billGrandTotal: { type: "number" },
            items: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  itemName: { type: "string" },
                  quantity: { type: "number" },
                  unit: { type: "string" },
                  unitPrice: { type: "number" },
                  totalPrice: { type: "number" },
                  gstAmount: { type: "number" },
                  gstRate: { type: "number" },
                },
                required: [
                  "itemName",
                  "quantity",
                  "unit",
                  "unitPrice",
                  "totalPrice",
                  "gstAmount",
                  "gstRate",
                ],
              },
            },
          },
          required: [
            "billingDate",
            "invoiceNo",
            "vendorName",
            "billTaxableSubtotal",
            "totalGstAmount",
            "billGrandTotal",
            "items",
          ],
        },
      },
    });

    const jsonText = interaction.output_text?.trim();
    if (!jsonText) {
      return res.status(502).json({
        error: "Gemini returned an empty response. Please try uploading again.",
      });
    }

    const parsedInvoice = JSON.parse(jsonText) as RawExtractedInvoice;
    const result = extractInvoiceRows(parsedInvoice, {
      purchaseBy: cleanPurchaseBy,
      projectName: cleanProjectName,
      receivingDate: cleanReceivingDate,
      startSerial: safeStartSerial,
      gstMode: cleanGstMode,
      gstRateOverride: cleanGstRate,
    });

    return res.json({
      success: true,
      itemsAdded: result.rows.length,
      startSerial: result.rows[0].no,
      endSerial: result.rows[result.rows.length - 1].no,
      invoiceNo: result.invoiceNo,
      vendorName: result.vendorName,
      billingDate: result.billingDate,
      totalGst: result.totalGst,
      grandTotal: result.grandTotal,
      gstModeUsed: cleanGstMode,
      gstRateOverride: cleanGstRate,
      billCheck: result.billCheck,
      verificationWarnings: result.verificationWarnings,
      rows: result.rows,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to process invoice.";
    console.error("Invoice extraction error:", err);

    const status = message.includes("API_KEY_INVALID")
      ? 400
      : message.includes("PERMISSION_DENIED")
      ? 403
      : message.includes("RESOURCE_EXHAUSTED")
      ? 429
      : 500;

    return res.status(status).json({ error: message });
  }
});

const APPS_SCRIPT_URL_PATTERN =
  /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/;

app.get("/api/sheet-sync", (_req, res) => {
  const envUrl = (process.env.SHEET_WEBHOOK_URL || "").trim();
  const configured = APPS_SCRIPT_URL_PATTERN.test(envUrl);
  return res.json({ configured });
});

app.post("/api/sheet-sync", async (req, res) => {
  try {
    const { webhookUrl, action, rows, sheetName, autoSerial } = req.body ?? {};
    const requestedUrl =
      typeof webhookUrl === "string" ? webhookUrl.trim() : "";
    const envUrl = (process.env.SHEET_WEBHOOK_URL || "").trim();
    const cleanUrl =
      requestedUrl && requestedUrl !== "__SERVER_DEFAULT__"
        ? requestedUrl
        : envUrl;

    if (!APPS_SCRIPT_URL_PATTERN.test(cleanUrl)) {
      const isSheetLink = cleanUrl.includes("docs.google.com/spreadsheets");
      return res.status(400).json({
        error: isSheetLink
          ? "Yeh Google Sheet ka view link hai — isse direct save nahi hota. Apni Sheet mein Extensions → Apps Script → Deploy → Web app kholo aur '/exec' wala link paste karo (https://script.google.com/macros/s/.../exec)."
          : "Please paste a valid Apps Script Web App URL ending in /exec (https://script.google.com/macros/s/.../exec).",
      });
    }

    if (action !== "info" && action !== "append") {
      return res.status(400).json({ error: "Invalid sync action." });
    }

    if (action === "append" && (!Array.isArray(rows) || rows.length === 0)) {
      return res.status(400).json({ error: "No rows provided to save." });
    }

    const upstreamRes = await fetch(cleanUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action,
        sheetName: typeof sheetName === "string" ? sheetName.trim() : "",
        autoSerial: autoSerial !== false,
        rows: action === "append" ? rows : undefined,
      }),
      redirect: "follow",
    });

    const rawText = await upstreamRes.text();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      if (rawText.includes("accounts.google.com") || rawText.includes("<html") || rawText.includes("<!DOCTYPE")) {
        return res.status(403).json({
          error:
            "Apps Script returned a login/HTML page. In Google Apps Script → Deploy → Manage deployments → Edit, set 'Who has access' to 'Anyone' and deploy a New version (also ensure you pasted the updated Code.gs with doPost).",
        });
      }
      return res.status(502).json({
        error: `Unexpected response from Apps Script (HTTP ${upstreamRes.status}).`,
      });
    }

    if (!upstreamRes.ok || parsed.success === false) {
      return res.status(400).json({
        error: String(parsed.error || `Apps Script error (HTTP ${upstreamRes.status}).`),
      });
    }

    return res.json(parsed);
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to reach Apps Script Web App.";
    console.error("Sheet sync error:", err);
    return res.status(502).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV === "production") {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    }
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
