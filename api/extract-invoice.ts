import { GoogleGenAI } from "@google/genai";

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

interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (payload: unknown) => unknown;
  setHeader?: (name: string, value: string) => void;
  end?: () => unknown;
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

function formatDateDDMMYYYY(input?: string): string {
  if (!input || !input.trim()) return "";
  const trimmed = input.trim();

  const isoMatch = trimmed.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${d.padStart(2, "0")}/${m.padStart(2, "0")}/${y}`;
  }

  const namedMatch = trimmed.match(
    /^(\d{1,2})[\s\-/.]+([A-Za-z]+)[\s\-/.]+(\d{2,4})$/
  );
  if (namedMatch) {
    const [, d, mon, yRaw] = namedMatch;
    const mm = MONTH_MAP[mon.toLowerCase()];
    if (mm) {
      const y = yRaw.length === 2 ? `20${yRaw}` : yRaw;
      return `${d.padStart(2, "0")}/${mm}/${y}`;
    }
  }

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

function normalizeMimeType(
  mime: string
): "image/jpeg" | "image/png" | "application/pdf" {
  if (mime === "image/jpg") return "image/jpeg";
  if (mime === "image/png") return "image/png";
  if (mime === "application/pdf") return "application/pdf";
  return "image/jpeg";
}

function buildRows(
  parsed: RawExtractedInvoice,
  params: {
    purchaseBy: string;
    projectName: string;
    receivingDate: string;
    startSerial: number;
    gstMode: "auto" | "fixed";
    gstRateOverride: number | null;
  }
) {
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

    return {
      itemName,
      quantity,
      unit: (item.unit || "Pcs").trim(),
      unitPrice,
      totalPrice,
      rawGstAmount: round2(Math.max(0, toNumber(item.gstAmount, 0))),
      gstRate: Math.max(0, toNumber(item.gstRate, 0)),
    };
  });

  const subtotal = round2(
    intermediate.reduce((sum, row) => sum + row.totalPrice, 0)
  );

  let gstAmounts: number[] = [];
  let appliedRates: number[] = [];

  if (params.gstMode === "fixed" && params.gstRateOverride !== null) {
    const fixedRate = Math.max(0, Math.min(100, round2(params.gstRateOverride)));
    gstAmounts = intermediate.map((row) =>
      round2((row.totalPrice * fixedRate) / 100)
    );
    appliedRates = intermediate.map(() => fixedRate);
  } else {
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

  const rows = intermediate.map((item, idx) => {
    const gstAmount = round2(gstAmounts[idx] ?? 0);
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
      grandTotal: round2(item.totalPrice + gstAmount),
      gstRateApplied: appliedRates[idx] ?? 0,
    };
  });

  const totalGst = round2(rows.reduce((sum, r) => sum + r.gstAmount, 0));
  const grandTotal = round2(rows.reduce((sum, r) => sum + r.grandTotal, 0));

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

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method === "OPTIONS") {
    res.setHeader?.("Allow", "POST, OPTIONS");
    return res.status(200).end?.();
  }

  if (req.method !== "POST") {
    res.setHeader?.("Allow", "POST, OPTIONS");
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({
        error:
          "GEMINI_API_KEY is not configured on this deployment. Add GEMINI_API_KEY in Vercel Project Settings → Environment Variables and redeploy.",
      });
    }

    const body = (
      typeof req.body === "string" ? JSON.parse(req.body) : req.body ?? {}
    ) as Record<string, unknown>;

    const fileBase64 = typeof body.fileBase64 === "string" ? body.fileBase64 : "";
    if (!fileBase64.trim()) {
      return res.status(400).json({ error: "Please upload an invoice image or PDF." });
    }

    const rawMime = typeof body.mimeType === "string" ? body.mimeType.toLowerCase().trim() : "";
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
      typeof body.purchaseBy === "string" ? body.purchaseBy.trim() : "";
    const cleanProjectName =
      typeof body.projectName === "string" ? body.projectName.trim() : "";
    const cleanReceivingDate =
      typeof body.receivingDate === "string" ? body.receivingDate.trim() : "";
    const parsedSerial = Number(body.startSerial);
    const safeStartSerial =
      Number.isInteger(parsedSerial) && parsedSerial >= 1 ? parsedSerial : 1;

    const cleanGstMode: "auto" | "fixed" =
      body.gstMode === "fixed" ? "fixed" : "auto";
    let cleanGstRate: number | null = null;
    if (cleanGstMode === "fixed") {
      const parsedRate = Number(body.gstRate);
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
   - gstRate: Combined GST percentage rate for this item (e.g. if CGST 9% + SGST 9%, return 18; if IGST 5%, return 5). IMPORTANT: Also inspect any HSN/SAC tax summary table at the bottom of the bill and match each item's HSN code to its GST %. Return 0 if not shown anywhere.

Double-check every single digit of quantity, unitPrice, totalPrice, and GST against the printed bill before returning. All numeric values must be plain numbers without currency symbols or commas.`;

    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      store: false,
      system_instruction:
        "You are an expert Indian GST invoice OCR and accounting auditor. Accuracy of item names, quantities, rates, taxable amounts, HSN/SAC tax summaries, and final totals is critical. Output strictly valid JSON conforming to the requested schema.",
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
    const result = buildRows(parsedInvoice, {
      purchaseBy: cleanPurchaseBy,
      projectName: cleanProjectName,
      receivingDate: cleanReceivingDate,
      startSerial: safeStartSerial,
      gstMode: cleanGstMode,
      gstRateOverride: cleanGstRate,
    });

    return res.status(200).json({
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
    console.error("Vercel invoice extraction error:", err);
    const status = message.includes("API_KEY_INVALID")
      ? 400
      : message.includes("PERMISSION_DENIED")
      ? 403
      : message.includes("RESOURCE_EXHAUSTED")
      ? 429
      : 500;
    return res.status(status).json({ error: message });
  }
}
