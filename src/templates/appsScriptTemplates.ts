export interface CodeGsConfig {
  sheetName: string;
  modelName: string;
}

export function buildCodeGs(config: CodeGsConfig): string {
  const safeSheetName = config.sheetName.trim().replace(/'/g, "\\'");
  const safeModelName = (config.modelName.trim() || "gemini-3.5-flash-lite").replace(
    /'/g,
    "\\'"
  );

  return `/**
 * Invoice Line-Item Extractor -> Google Sheets Web App
 * Uses Gemini API (${safeModelName}) to parse JPG, PNG, and PDF invoices
 * and appends one row per item to Columns A through N.
 *
 * SETUP:
 *   1. Open Project Settings (gear icon) -> Script Properties.
 *   2. Add property: GEMINI_API_KEY = <your Gemini API key>
 *      (Or paste directly into GEMINI_API_KEY_FALLBACK below.)
 *   3. Optional: Run setupSheetHeaders() once if starting on a blank sheet.
 *   4. Deploy -> New deployment -> Web app (Execute as: Me).
 */

const GEMINI_API_KEY_FALLBACK = 'PASTE_YOUR_GEMINI_API_KEY_HERE';
const GEMINI_MODEL = '${safeModelName}';

// Leave empty ('') to write to the currently active sheet tab.
// Or set a specific tab name, e.g. 'Purchases' or 'Sheet1'.
const TARGET_SHEET_NAME = '${safeSheetName}';

const HEADERS = [
  'no',
  'Billing Date',
  'Receiving Date',
  'Invoice No.',
  'Project Name',
  'Recieved From',
  'Item Name',
  'Purchase by',
  'Quantity',
  'Unit',
  'Unit Price',
  'Total Price',
  'Gst Amount',
  'Grand Total'
];

/**
 * Serves the mobile-friendly Web App interface (Index.html).
 */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Invoice Scanner to Google Sheet')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1');
}

/**
 * Direct sync endpoint for SheetLedger Web App (no Google Sign-In needed on phones).
 * Accepts POST JSON: { action: 'info' | 'append', sheetName?: string, rows?: Array }
 * Deploy with: Execute as "Me", Who has access "Anyone".
 */
function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? String(e.postData.contents) : '{}';
    const body = JSON.parse(raw);
    const action = String(body.action || 'info').trim();
    const requestedSheet = String(body.sheetName || '').trim();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = requestedSheet
      ? (ss.getSheetByName(requestedSheet) || null)
      : getTargetSheet_();

    if (!sheet) {
      return jsonResponse_({
        success: false,
        error: 'Sheet tab "' + requestedSheet + '" was not found.'
      });
    }

    const tabs = ss.getSheets().map(function (s) {
      return s.getName();
    });

    if (action === 'info') {
      const info = getSheetSyncInfo_(sheet);
      return jsonResponse_({
        success: true,
        spreadsheetName: ss.getName(),
        spreadsheetUrl: ss.getUrl(),
        sheetName: sheet.getName(),
        tabs: tabs,
        lastSerial: info.lastSerial,
        nextSerial: info.lastSerial + 1,
        lastDataRow: info.lastDataRow,
        appendRow: info.appendRow,
        existingInvoiceCounts: info.existingInvoiceCounts,
        recentRows: info.recentRows
      });
    }

    if (action === 'append') {
      const incoming = Array.isArray(body.rows) ? body.rows : [];
      if (incoming.length === 0) {
        return jsonResponse_({ success: false, error: 'No rows provided to save.' });
      }

      const lock = LockService.getScriptLock();
      lock.waitLock(30000);
      try {
        const info = getSheetSyncInfo_(sheet);
        const writeStartRow = info.appendRow;
        const numRows = incoming.length;
        const useAutoSerial = body.autoSerial !== false;

        const rowsToWrite = incoming.map(function (r, idx) {
          const serialNum = useAutoSerial
            ? info.lastSerial + 1 + idx
            : toNumber_(r.no, info.lastSerial + 1 + idx);
          const qty = round3_(Math.max(0, toNumber_(r.quantity, 0)));
          const unitPrice = round2_(Math.max(0, toNumber_(r.unitPrice, 0)));
          const totalPrice = round2_(Math.max(0, toNumber_(r.totalPrice, 0)));
          const gstAmount = round2_(Math.max(0, toNumber_(r.gstAmount, 0)));
          const grandTotal = round2_(toNumber_(r.grandTotal, totalPrice + gstAmount));

          return [
            Math.round(serialNum),
            formatDateDDMMYYYY_(r.billingDate),
            formatDateDDMMYYYY_(r.receivingDate),
            String(r.invoiceNo || '').trim(),
            String(r.projectName || '').trim(),
            String(r.recievedFrom || '').trim(),
            String(r.itemName || '').trim(),
            String(r.purchaseBy || '').trim(),
            qty,
            String(r.unit || 'Pcs').trim(),
            unitPrice,
            totalPrice,
            gstAmount,
            grandTotal
          ];
        });

        sheet.getRange(writeStartRow, 2, numRows, 3).setNumberFormat('@');
        sheet.getRange(writeStartRow, 1, numRows, HEADERS.length).setValues(rowsToWrite);
        sheet.getRange(writeStartRow, 1, numRows, 1).setNumberFormat('0');
        sheet.getRange(writeStartRow, 9, numRows, 1).setNumberFormat('0.###');
        sheet.getRange(writeStartRow, 11, numRows, 4).setNumberFormat('0.00');

        const startSerial = rowsToWrite[0][0];
        const endSerial = rowsToWrite[numRows - 1][0];

        return jsonResponse_({
          success: true,
          spreadsheetName: ss.getName(),
          spreadsheetUrl: ss.getUrl(),
          sheetName: sheet.getName(),
          tabs: tabs,
          itemsAdded: numRows,
          writeStartRow: writeStartRow,
          writeEndRow: writeStartRow + numRows - 1,
          startSerial: startSerial,
          endSerial: endSerial,
          lastSerial: endSerial,
          nextSerial: endSerial + 1,
          appendRow: writeStartRow + numRows
        });
      } finally {
        lock.releaseLock();
      }
    }

    return jsonResponse_({ success: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonResponse_({
      success: false,
      error: (err && err.message) ? err.message : String(err)
    });
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSheetSyncInfo_(sheet) {
  const lastSerialInfo = getLastSerialAndRow_(sheet);
  return {
    lastSerial: lastSerialInfo.lastSerial,
    lastDataRow: lastSerialInfo.appendRow - 1,
    appendRow: lastSerialInfo.appendRow,
    existingInvoiceCounts: {},
    recentRows: []
  };
}

/**
 * Optional helper: run manually once from the Apps Script editor
 * to create and format Row 1 headers (Columns A to N) on a blank sheet.
 */
function setupSheetHeaders() {
  const sheet = getTargetSheet_();
  const headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
  headerRange.setValues([HEADERS]);
  headerRange
    .setFontWeight('bold')
    .setBackground('#0f766e')
    .setFontColor('#ffffff')
    .setHorizontalAlignment('left')
    .setVerticalAlignment('middle');
  sheet.setFrozenRows(1);
  sheet.setRowHeight(1, 32);
}

/**
 * Called by Index.html via google.script.run.processInvoice(payload).
 *
 * @param {Object} payload
 * @param {string} payload.fileBase64     Raw base64 file bytes (or data URL)
 * @param {string} payload.mimeType       image/jpeg, image/png, or application/pdf
 * @param {string} payload.purchaseBy     Manual "Purchase by" field
 * @param {string} payload.projectName    Manual "Project Name" field
 * @param {string} payload.receivingDate  YYYY-MM-DD or DD/MM/YYYY date string
 * @param {string} payload.gstMode        'auto' (calculate according to bill) or 'fixed'
 * @param {number|string} payload.gstRate Manual GST % when gstMode is 'fixed' (e.g. 5, 10, 15, 18, 28, 0)
 * @param {number|string} payload.startSerial Optional manual starting serial (blank = auto from last serial + 1)
 * @return {Object} Result summary for the Web App UI
 */
function processInvoice(payload) {
  if (!payload || !payload.fileBase64) {
    throw new Error('No invoice file received. Please select a JPG, PNG, or PDF.');
  }

  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
  let mimeType = String(payload.mimeType || '').toLowerCase().trim();
  if (mimeType === 'image/jpg') mimeType = 'image/jpeg';

  if (allowedTypes.indexOf(mimeType) === -1) {
    throw new Error('Unsupported file format. Please upload a JPG, PNG, or PDF invoice.');
  }

  const purchaseBy = String(payload.purchaseBy || '').trim();
  const projectName = String(payload.projectName || '').trim();
  const receivingDate = formatDateDDMMYYYY_(payload.receivingDate);
  const gstMode = String(payload.gstMode || 'auto').toLowerCase().trim() === 'fixed' ? 'fixed' : 'auto';
  let gstRateOverride = null;

  if (gstMode === 'fixed') {
    const parsedOverride = toNumber_(payload.gstRate, NaN);
    if (!isFinite(parsedOverride) || parsedOverride < 0 || parsedOverride > 100) {
      throw new Error('Please enter a valid GST percentage between 0 and 100.');
    }
    gstRateOverride = round2_(parsedOverride);
  }

  if (!purchaseBy) {
    throw new Error('Please enter "Purchase by" before saving.');
  }
  if (!projectName) {
    throw new Error('Please enter "Project Name" before saving.');
  }
  if (!receivingDate) {
    throw new Error('Please select a valid "Receiving Date".');
  }

  // Strip data URL prefix if present
  const rawBase64 = String(payload.fileBase64).trim();
  const cleanBase64 = rawBase64.indexOf(',') !== -1
    ? rawBase64.split(',')[1].trim()
    : rawBase64;

  // 1. Extract structured invoice JSON using Gemini outside the lock
  const extracted = callGeminiForInvoice_(cleanBase64, mimeType);
  const items = Array.isArray(extracted.items) ? extracted.items : [];

  if (items.length === 0) {
    throw new Error('No line items were found in this invoice. Try a clearer photo or PDF.');
  }

  const billingDate = formatDateDDMMYYYY_(extracted.billingDate);
  const invoiceNo = String(extracted.invoiceNo || '').trim();
  const vendorName = String(extracted.vendorName || '').trim();
  const printedSubtotal = Math.max(0, round2_(toNumber_(extracted.billTaxableSubtotal, 0)));
  const billTotalGst = Math.max(0, round2_(toNumber_(extracted.totalGstAmount, 0)));
  const billGrandTotal = Math.max(0, round2_(toNumber_(extracted.billGrandTotal, 0)));
  const verificationWarnings = [];

  // 2. Compute numeric columns (3-decimal safe qty, discount-preserving taxable amount) and GST
  const normalized = items.map(function (item, idx) {
    const itemName = String(item.itemName || 'Unnamed Item').trim();
    const rawQty = toNumber_(item.quantity, 0);
    const quantity = rawQty > 0 ? round3_(rawQty) : 1;
    let unitPrice = round2_(Math.max(0, toNumber_(item.unitPrice, 0)));
    const rawTotalPrice = round2_(Math.max(0, toNumber_(item.totalPrice, 0)));

    if (unitPrice === 0 && rawTotalPrice > 0) {
      unitPrice = round2_(rawTotalPrice / quantity);
    }

    const computedTotal = round2_(quantity * unitPrice);
    let totalPrice = computedTotal;

    if (rawTotalPrice > 0) {
      // Trust printed taxable amount when present (preserves line discounts & exact rounding)
      totalPrice = rawTotalPrice;
      if (computedTotal > 0 && Math.abs(computedTotal - rawTotalPrice) > 1) {
        verificationWarnings.push(
          'Item ' + (idx + 1) + ' (' + itemName + '): Qty × Rate (' + computedTotal.toFixed(2)
          + ') differs from printed amount (' + rawTotalPrice.toFixed(2)
          + ') — used printed amount. Please check discount or rate.'
        );
      }
    } else if (computedTotal <= 0) {
      verificationWarnings.push(
        'Item ' + (idx + 1) + ' (' + itemName + '): Quantity or Rate appears to be 0. Please verify.'
      );
    }

    const rawGstAmount = round2_(Math.max(0, toNumber_(item.gstAmount, 0)));
    const gstRate = Math.max(0, toNumber_(item.gstRate, 0));

    return {
      itemName: itemName,
      quantity: quantity,
      unit: String(item.unit || 'Pcs').trim(),
      unitPrice: unitPrice,
      totalPrice: totalPrice,
      rawGstAmount: rawGstAmount,
      gstRate: gstRate
    };
  });

  const subtotal = round2_(normalized.reduce(function (sum, row) {
    return sum + row.totalPrice;
  }, 0));

  let gstAmounts;
  let appliedRates;

  if (gstMode === 'fixed' && gstRateOverride !== null) {
    // User chose a preset (5%, 10%, 12%, 18%, 28%, 0%) or custom GST % in the form
    gstAmounts = normalized.map(function (row) {
      return round2_(row.totalPrice * (gstRateOverride / 100));
    });
    appliedRates = normalized.map(function () {
      return gstRateOverride;
    });
  } else {
    // "Calculate according to bill" mode
    const hasExplicitItemGst = normalized.some(function (row) {
      return row.rawGstAmount > 0;
    });
    const hasItemGstRates = normalized.some(function (row) {
      return row.gstRate > 0;
    });

    // Only infer GST from (grandTotal - taxable) when implied rate matches a real GST slab
    // so freight/packing/previous balance are never mistakenly treated as GST.
    let effectiveBillGst = billTotalGst;
    if (effectiveBillGst === 0 && billGrandTotal > 0) {
      const base = printedSubtotal > 0 ? printedSubtotal : subtotal;
      if (base > 0 && billGrandTotal > base + 1) {
        const candidateGst = round2_(billGrandTotal - base);
        const impliedPct = (candidateGst / base) * 100;
        if (isLikelyGstSlab_(impliedPct)) {
          effectiveBillGst = candidateGst;
        }
      }
    }

    if (hasExplicitItemGst) {
      gstAmounts = normalized.map(function (row) {
        if (row.rawGstAmount > 0) return row.rawGstAmount;
        if (row.gstRate > 0) return round2_(row.totalPrice * (row.gstRate / 100));
        return 0;
      });
      appliedRates = normalized.map(function (row, idx) {
        if (row.gstRate > 0) return round2_(row.gstRate);
        return row.totalPrice > 0 ? round2_((gstAmounts[idx] / row.totalPrice) * 100) : 0;
      });
    } else if (hasItemGstRates) {
      gstAmounts = normalized.map(function (row) {
        return row.gstRate > 0 ? round2_(row.totalPrice * (row.gstRate / 100)) : 0;
      });
      appliedRates = normalized.map(function (row) {
        return round2_(row.gstRate);
      });
    } else if (effectiveBillGst > 0 && subtotal > 0) {
      // Distribute overall invoice GST proportionally across line items
      let runningGst = 0;
      gstAmounts = normalized.map(function (row, idx) {
        if (idx === normalized.length - 1) {
          return round2_(Math.max(0, effectiveBillGst - runningGst));
        }
        const share = round2_(effectiveBillGst * (row.totalPrice / subtotal));
        runningGst = round2_(runningGst + share);
        return share;
      });
      const impliedRate = round2_((effectiveBillGst / subtotal) * 100);
      appliedRates = normalized.map(function () {
        return impliedRate;
      });
    } else {
      gstAmounts = normalized.map(function () {
        return 0;
      });
      appliedRates = normalized.map(function () {
        return 0;
      });
    }
  }

  // 3. Acquire Script Lock so concurrent uploads never duplicate serial numbers
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);

  try {
    const sheet = getTargetSheet_();
    const lastSerialInfo = getLastSerialAndRow_(sheet);
    const manualSerialRaw = payload.startSerial !== undefined && payload.startSerial !== null
      ? String(payload.startSerial).trim()
      : '';
    const manualSerial = manualSerialRaw ? parseInt(manualSerialRaw, 10) : NaN;
    const nextStartSerial = isFinite(manualSerial) && manualSerial > 0
      ? manualSerial
      : lastSerialInfo.lastSerial + 1;
    const writeStartRow = lastSerialInfo.appendRow;

    // Fast non-blocking duplicate Invoice No. check in Column D (recent 500 rows with getValues)
    if (invoiceNo && lastSerialInfo.appendRow > 2) {
      const checkStartRow = Math.max(2, lastSerialInfo.appendRow - 500);
      const checkRowCount = lastSerialInfo.appendRow - checkStartRow;
      const existingInvoices = sheet.getRange(checkStartRow, 4, checkRowCount, 1).getValues();
      const targetInv = invoiceNo.toLowerCase();
      let dupCount = 0;
      for (let d = 0; d < existingInvoices.length; d++) {
        if (String(existingInvoices[d][0] || '').trim().toLowerCase() === targetInv) {
          dupCount++;
        }
      }
      if (dupCount > 0) {
        verificationWarnings.push(
          'Invoice "' + invoiceNo + '" already exists in ' + dupCount + ' earlier row(s) of this sheet. Please confirm this is not a duplicate upload.'
        );
      }
    }

    const rowsToWrite = normalized.map(function (row, idx) {
      const serialNo = nextStartSerial + idx;
      const gstAmount = round2_(gstAmounts[idx] || 0);
      const grandTotal = round2_(row.totalPrice + gstAmount);

      // Exact Column Order: A through N
      return [
        serialNo,       // A: no
        billingDate,    // B: Billing Date (DD/MM/YYYY)
        receivingDate,  // C: Receiving Date (DD/MM/YYYY)
        invoiceNo,      // D: Invoice No.
        projectName,    // E: Project Name
        vendorName,     // F: Recieved From
        row.itemName,   // G: Item Name
        purchaseBy,     // H: Purchase by
        row.quantity,   // I: Quantity
        row.unit,       // J: Unit
        row.unitPrice,  // K: Unit Price
        row.totalPrice, // L: Total Price
        gstAmount,      // M: Gst Amount
        grandTotal      // N: Grand Total
      ];
    });

    const numRows = rowsToWrite.length;

    // Force plain-text format on B (Billing Date), C (Receiving Date), D (Invoice No.)
    // so Google Sheets never converts DD/MM/YYYY into US MM/DD/YYYY dates or strips leading zeros.
    sheet.getRange(writeStartRow, 2, numRows, 3).setNumberFormat('@');

    // Write all extracted line items in a single batch call (Columns A-N only; O+ untouched)
    sheet.getRange(writeStartRow, 1, numRows, HEADERS.length).setValues(rowsToWrite);

    // Format numeric columns cleanly (3 decimals preserved on Quantity)
    sheet.getRange(writeStartRow, 1, numRows, 1).setNumberFormat('0');     // A: no
    sheet.getRange(writeStartRow, 9, numRows, 1).setNumberFormat('0.###'); // I: Quantity
    sheet.getRange(writeStartRow, 11, numRows, 4).setNumberFormat('0.00'); // K-N: amounts

    const totalGstSum = round2_(rowsToWrite.reduce(function (sum, r) {
      return sum + Number(r[12] || 0);
    }, 0));

    const grandTotalSum = round2_(rowsToWrite.reduce(function (sum, r) {
      return sum + Number(r[13] || 0);
    }, 0));

    // Cross-verify extracted sums against printed bill totals
    if (printedSubtotal > 0 && Math.abs(subtotal - printedSubtotal) > 2) {
      verificationWarnings.push(
        'Taxable subtotal mismatch: saved items sum to ' + subtotal.toFixed(2)
        + ', but bill prints ' + printedSubtotal.toFixed(2) + '.'
      );
    }
    if (gstMode === 'auto' && billTotalGst > 0 && Math.abs(totalGstSum - billTotalGst) > 2) {
      verificationWarnings.push(
        'GST mismatch: saved GST is ' + totalGstSum.toFixed(2)
        + ', but bill prints ' + billTotalGst.toFixed(2) + '.'
      );
    }
    if (gstMode === 'auto' && billGrandTotal > 0 && Math.abs(grandTotalSum - billGrandTotal) > 3) {
      verificationWarnings.push(
        'Grand Total mismatch: saved total is ' + grandTotalSum.toFixed(2)
        + ', but bill prints ' + billGrandTotal.toFixed(2) + ' (check round-off, freight, or missed rows).'
      );
    }

    return {
      success: true,
      itemsAdded: numRows,
      sheetName: sheet.getName(),
      writeStartRow: writeStartRow,
      writeEndRow: writeStartRow + numRows - 1,
      startSerial: nextStartSerial,
      endSerial: nextStartSerial + numRows - 1,
      billingDate: billingDate,
      invoiceNo: invoiceNo,
      vendorName: vendorName,
      totalGst: totalGstSum,
      grandTotal: grandTotalSum,
      gstMode: gstMode,
      gstRateOverride: gstRateOverride,
      billCheck: {
        extractedSubtotal: subtotal,
        printedSubtotal: printedSubtotal,
        extractedGst: totalGstSum,
        printedGst: billTotalGst,
        extractedGrandTotal: grandTotalSum,
        printedGrandTotal: billGrandTotal
      },
      verificationWarnings: verificationWarnings,
      items: rowsToWrite.map(function (r, idx) {
        return {
          no: r[0],
          itemName: r[6],
          quantity: r[8],
          unit: r[9],
          unitPrice: r[10],
          totalPrice: r[11],
          gstAmount: r[12],
          gstRate: appliedRates[idx] || 0,
          grandTotal: r[13]
        };
      })
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Calls the Gemini API (${safeModelName}) with inline JPG/PNG/PDF bytes
 * and requests a strict JSON extraction object.
 */
function callGeminiForInvoice_(base64Data, mimeType) {
  const apiKey = getGeminiApiKey_();
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/'
    + encodeURIComponent(GEMINI_MODEL)
    + ':generateContent';

  const extractionPrompt = [
    'Extract all invoice metadata, printed totals, and EVERY individual line item from this bill/invoice with 100% numeric accuracy.',
    'Return ONLY a valid JSON object matching this exact structure:',
    '{',
    '  "billingDate": "DD/MM/YYYY",',
    '  "invoiceNo": "string",',
    '  "vendorName": "Supplier/Seller company name (NOT the buyer)",',
    '  "billTaxableSubtotal": 0,',
    '  "totalGstAmount": 0,',
    '  "billGrandTotal": 0,',
    '  "items": [',
    '    {',
    '      "itemName": "Exact item description as printed",',
    '      "quantity": 0,',
    '      "unit": "Pcs | Kg | Box | Nos | Mtr | Set | Ltr | Pkt",',
    '      "unitPrice": 0,',
    '      "totalPrice": 0,',
    '      "gstAmount": 0,',
    '      "gstRate": 0',
    '    }',
    '  ]',
    '}',
    'Rules:',
    '1. billingDate must be in DD/MM/YYYY format. Empty string if not printed.',
    '2. billTaxableSubtotal is the printed taxable subtotal BEFORE GST. Use 0 if not printed.',
    '3. totalGstAmount is the total bill GST (sum of CGST + SGST + IGST, checking both bottom totals AND any HSN/SAC tax summary table). Use 0 if tax-free.',
    '4. billGrandTotal is the final payable invoice total printed at the bottom (including taxes, excluding unrelated previous balances). Use 0 if not visible.',
    '5. Extract EVERY purchased item in exact top-to-bottom order. Do NOT skip, merge, or duplicate rows. Do NOT include subtotal, tax, round-off, freight, or grand total summary rows as items.',
    '6. quantity must keep exact decimals (e.g. 2.5 or 1.255). Never confuse serial number or HSN code with quantity.',
    '7. unitPrice is the pre-tax rate per unit (do NOT confuse MRP with pre-tax Rate). totalPrice is the printed pre-tax taxable amount for that row after any line discount.',
    '8. If each item displays its own GST amount (or CGST+SGST), put the combined GST in gstAmount.',
    '9. For gstRate, return the combined GST percentage (e.g. CGST 9% + SGST 9% => 18, IGST 5% => 5). IMPORTANT: Also inspect any HSN/SAC tax summary table at the bottom and match each item HSN code to its GST %.',
    '10. If only a single bill-level GST total is shown, leave item gstAmount as 0 and set totalGstAmount accurately so the script splits it proportionally.',
    '11. All numeric values must be plain JSON numbers (no currency symbols or commas).'
  ].join('\\n');

  const requestBody = {
    contents: [
      {
        parts: [
          {
            inline_data: {
              mime_type: mimeType,
              data: base64Data
            }
          },
          {
            text: extractionPrompt
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: 8192,
      responseMimeType: 'application/json'
    }
  };

  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-goog-api-key': apiKey
    },
    payload: JSON.stringify(requestBody),
    muteHttpExceptions: true
  };

  let response;
  let statusCode;
  let bodyText;

  // Retry once on transient rate limit or server errors
  for (let attempt = 0; attempt < 2; attempt++) {
    response = UrlFetchApp.fetch(url, options);
    statusCode = response.getResponseCode();
    bodyText = response.getContentText();

    if (statusCode >= 200 && statusCode < 300) {
      break;
    }

    if ((statusCode === 429 || statusCode >= 500) && attempt === 0) {
      Utilities.sleep(1500);
      continue;
    }

    let apiErr = 'Gemini API error (HTTP ' + statusCode + ').';
    try {
      const errJson = JSON.parse(bodyText);
      if (errJson.error && errJson.error.message) {
        apiErr += ' ' + errJson.error.message;
      }
    } catch (ignore) {}
    throw new Error(apiErr);
  }

  const parsedResponse = JSON.parse(bodyText);
  const candidate = parsedResponse.candidates && parsedResponse.candidates[0];
  if (candidate && candidate.finishReason === 'MAX_TOKENS') {
    throw new Error('This invoice has too many items and the response was cut off. Please upload one page at a time.');
  }
  const parts = (candidate && candidate.content && candidate.content.parts) || [];
  const textOutput = parts
    .filter(function (p) { return p && p.text && !p.thought; })
    .map(function (p) { return String(p.text); })
    .join('')
    .trim();

  if (!textOutput) {
    throw new Error('Gemini returned an empty extraction result. Please try again.');
  }

  // Safely strip accidental markdown fences if any
  const cleanedJson = textOutput
    .replace(/^\`\`\`json\\s*/i, '')
    .replace(/^\`\`\`\\s*/, '')
    .replace(/\\s*\`\`\`$/, '')
    .trim();

  return JSON.parse(cleanedJson);
}

/**
 * Resolves the Gemini API key from Script Properties (recommended)
 * or falls back to GEMINI_API_KEY_FALLBACK at the top of Code.gs.
 */
function getGeminiApiKey_() {
  const fromProps = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  const key = (fromProps && fromProps.trim())
    ? fromProps.trim()
    : GEMINI_API_KEY_FALLBACK.trim();

  if (!key || key === 'PASTE_YOUR_GEMINI_API_KEY_HERE') {
    throw new Error(
      'Gemini API key not set. Open Project Settings -> Script Properties and add GEMINI_API_KEY, '
      + 'or paste your key into GEMINI_API_KEY_FALLBACK in Code.gs.'
    );
  }
  return key;
}

/**
 * Returns the configured target sheet or the active sheet.
 */
function getTargetSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (TARGET_SHEET_NAME) {
    const named = ss.getSheetByName(TARGET_SHEET_NAME);
    if (!named) {
      throw new Error('Sheet tab "' + TARGET_SHEET_NAME + '" was not found.');
    }
    return named;
  }
  return ss.getActiveSheet();
}

/**
 * Finds the last numeric serial number in Column A and the next empty row to append to.
 * Scans Columns A–N from the bottom so trailing blank/formatted rows never leave gaps.
 * Example: if the last serial in Column A is 3217, returns { lastSerial: 3217, appendRow: lastDataRow + 1 }.
 */
function getLastSerialAndRow_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    if (lastRow === 1) {
      const firstVal = Number(sheet.getRange(1, 1).getValue());
      if (isFinite(firstVal) && firstVal > 0 && Math.floor(firstVal) === firstVal) {
        return { lastSerial: firstVal, appendRow: 2 };
      }
    }
    return { lastSerial: 0, appendRow: lastRow + 1 };
  }

  // Fast path: scan only the last 50 rows (Columns A-N) instead of the entire sheet
  const tailWindow = 50;
  const startRow = Math.max(1, lastRow - tailWindow + 1);
  const numTailRows = lastRow - startRow + 1;
  const tailValues = sheet.getRange(startRow, 1, numTailRows, HEADERS.length).getValues();
  let lastDataRow = 0;
  let lastSerial = 0;

  for (let i = tailValues.length - 1; i >= 0; i--) {
    const row = tailValues[i];
    if (lastDataRow === 0) {
      const hasAnyContent = row.some(function (c) {
        return c !== '' && c !== null && String(c).trim() !== '';
      });
      if (hasAnyContent) {
        lastDataRow = startRow + i;
      }
    }

    if (lastSerial === 0) {
      const cell = row[0];
      if (cell !== '' && cell !== null && !(cell instanceof Date)) {
        const num = Number(String(cell).trim());
        if (isFinite(num) && num > 0 && Math.floor(num) === num) {
          lastSerial = num;
        }
      }
    }

    if (lastDataRow > 0 && lastSerial > 0) {
      return { lastSerial: lastSerial, appendRow: lastDataRow + 1 };
    }
  }

  // Fallback for sheets with >50 trailing blank/formatted rows: scan Column A only
  if (startRow > 1) {
    const colA = sheet.getRange(1, 1, startRow - 1, 1).getValues();
    for (let i = colA.length - 1; i >= 0; i--) {
      const cell = colA[i][0];
      if (cell === '' || cell === null || cell instanceof Date) continue;
      if (lastDataRow === 0) lastDataRow = i + 1;
      const num = Number(String(cell).trim());
      if (isFinite(num) && num > 0 && Math.floor(num) === num) {
        lastSerial = num;
        break;
      }
    }
  }

  if (lastDataRow === 0) lastDataRow = 1;
  return { lastSerial: lastSerial, appendRow: lastDataRow + 1 };
}

/**
 * Converts YYYY-MM-DD, DD-MMM-YYYY (e.g. 28-Dec-26), or DD-MM-YYYY strings to DD/MM/YYYY format.
 */
function formatDateDDMMYYYY_(input) {
  if (!input) return '';
  if (input instanceof Date && !isNaN(input.getTime())) {
    const d = String(input.getDate()).padStart(2, '0');
    const m = String(input.getMonth() + 1).padStart(2, '0');
    const y = input.getFullYear();
    return d + '/' + m + '/' + y;
  }

  const months = {
    jan: '01', january: '01',
    feb: '02', february: '02',
    mar: '03', march: '03',
    apr: '04', april: '04',
    may: '05',
    jun: '06', june: '06',
    jul: '07', july: '07',
    aug: '08', august: '08',
    sep: '09', sept: '09', september: '09',
    oct: '10', october: '10',
    nov: '11', november: '11',
    dec: '12', december: '12'
  };

  const trimmed = String(input).trim();
  const isoMatch = trimmed.match(/^(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})$/);
  if (isoMatch) {
    return isoMatch[3].padStart(2, '0') + '/' + isoMatch[2].padStart(2, '0') + '/' + isoMatch[1];
  }

  const namedMatch = trimmed.match(/^(\\d{1,2})[\\s\\-/.]+([A-Za-z]+)[\\s\\-/.]+(\\d{2,4})$/);
  if (namedMatch) {
    const mm = months[namedMatch[2].toLowerCase()];
    if (mm) {
      const yr = namedMatch[3].length === 2 ? '20' + namedMatch[3] : namedMatch[3];
      return namedMatch[1].padStart(2, '0') + '/' + mm + '/' + yr;
    }
  }

  const dmyMatch = trimmed.match(/^(\\d{1,2})[-/.](\\d{1,2})[-/.](\\d{2,4})$/);
  if (dmyMatch) {
    const yr = dmyMatch[3].length === 2 ? '20' + dmyMatch[3] : dmyMatch[3];
    return dmyMatch[1].padStart(2, '0') + '/' + dmyMatch[2].padStart(2, '0') + '/' + yr;
  }

  return trimmed;
}

function isLikelyGstSlab_(ratePercent) {
  const slabs = [0.25, 3, 5, 12, 18, 28];
  for (let i = 0; i < slabs.length; i++) {
    if (Math.abs(ratePercent - slabs[i]) <= 0.4) return true;
  }
  return false;
}

function toNumber_(value, fallback) {
  if (typeof value === 'number' && isFinite(value)) return value;
  if (typeof value === 'string') {
    const cleaned = value
      .replace(/rs\\.?|inr|[₹$,\\s%]/gi, '')
      .replace(/\\/-+$/g, '')
      .trim();
    if (!cleaned) return fallback;
    const parsed = Number(cleaned);
    return isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

function round2_(value) {
  if (!isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function round3_(value) {
  if (!isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}
`;
}

export function buildIndexHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
  <title>Invoice Scanner to Google Sheet</title>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #475569;
      --subtle: #64748b;
      --accent: #0f766e;
      --accent-hover: #0d5d57;
      --accent-soft: #f0fdfa;
      --danger: #b91c1c;
      --danger-bg: #fef2f2;
      --danger-border: #fecaca;
      --success: #166534;
      --success-bg: #f0fdf4;
      --success-border: #bbf7d0;
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      background-color: var(--bg);
      color: var(--text);
      line-height: 1.5;
      padding: 16px;
      -webkit-font-smoothing: antialiased;
    }

    .container {
      max-width: 520px;
      margin: 0 auto;
    }

    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 20px;
    }

    .header {
      margin-bottom: 20px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border);
    }

    .header h1 {
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--text);
    }

    .header p {
      font-size: 13px;
      color: var(--muted);
      margin-top: 2px;
    }

    .field {
      margin-bottom: 16px;
    }

    .label {
      display: block;
      font-size: 13px;
      font-weight: 600;
      color: var(--text);
      margin-bottom: 6px;
    }

    .input {
      width: 100%;
      height: 46px;
      padding: 0 14px;
      font-size: 15px;
      color: var(--text);
      background: var(--surface);
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }

    .input:focus {
      outline: none;
      border-color: var(--accent);
      box-shadow: 0 0 0 3px rgba(15, 118, 110, 0.14);
    }

    .upload-box {
      border: 1.5px dashed #cbd5e1;
      border-radius: 10px;
      padding: 18px 16px;
      background: #f8fafc;
      text-align: center;
      transition: border-color 0.15s ease, background-color 0.15s ease;
    }

    .upload-box.dragover {
      border-color: var(--accent);
      background: var(--accent-soft);
    }

    .upload-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--text);
      margin-bottom: 4px;
    }

    .upload-hint {
      font-size: 12px;
      color: var(--subtle);
      margin-bottom: 14px;
    }

    .upload-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .btn-secondary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      height: 44px;
      padding: 0 12px;
      font-size: 13px;
      font-weight: 600;
      color: var(--text);
      background: var(--surface);
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      cursor: pointer;
      user-select: none;
      transition: background-color 0.15s ease, border-color 0.15s ease;
    }

    .btn-secondary:hover {
      background: #f1f5f9;
      border-color: #94a3b8;
    }

    .file-input {
      display: none;
    }

    .preview {
      margin-top: 12px;
      display: none;
      align-items: center;
      gap: 12px;
      padding: 10px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      text-align: left;
    }

    .preview.visible {
      display: flex;
    }

    .preview-thumb {
      width: 52px;
      height: 52px;
      border-radius: 6px;
      object-fit: cover;
      border: 1px solid var(--border);
      flex-shrink: 0;
      background: #f1f5f9;
    }

    .preview-pdf {
      width: 52px;
      height: 52px;
      border-radius: 6px;
      background: #fee2e2;
      color: #991b1b;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      font-weight: 700;
      flex-shrink: 0;
    }

    .preview-meta {
      flex: 1;
      min-width: 0;
    }

    .preview-name {
      font-size: 13px;
      font-weight: 600;
      color: var(--text);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .preview-size {
      font-size: 12px;
      color: var(--subtle);
      font-variant-numeric: tabular-nums;
    }

    .btn-remove {
      background: transparent;
      border: 1px solid var(--border);
      color: var(--muted);
      font-size: 12px;
      font-weight: 600;
      padding: 6px 10px;
      border-radius: 6px;
      cursor: pointer;
      flex-shrink: 0;
    }

    .btn-remove:hover {
      background: #f1f5f9;
      color: var(--text);
    }

    .btn-primary {
      width: 100%;
      height: 48px;
      margin-top: 6px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      font-size: 15px;
      font-weight: 600;
      color: #ffffff;
      background: var(--accent);
      border: none;
      border-radius: 8px;
      cursor: pointer;
      transition: background-color 0.15s ease, opacity 0.15s ease;
    }

    .btn-primary:hover:not(:disabled) {
      background: var(--accent-hover);
    }

    .btn-primary:disabled {
      opacity: 0.65;
      cursor: not-allowed;
    }

    .spinner {
      width: 18px;
      height: 18px;
      border: 2.5px solid rgba(255, 255, 255, 0.35);
      border-top-color: #ffffff;
      border-radius: 50%;
      animation: spin 0.75s linear infinite;
      display: none;
    }

    .spinner.active {
      display: inline-block;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .status {
      margin-top: 16px;
      padding: 14px;
      border-radius: 8px;
      font-size: 13px;
      display: none;
    }

    .status.visible {
      display: block;
    }

    .status.success {
      background: var(--success-bg);
      border: 1px solid var(--success-border);
      color: var(--success);
    }

    .status.error {
      background: var(--danger-bg);
      border: 1px solid var(--danger-border);
      color: var(--danger);
    }

    .status-title {
      font-weight: 700;
      font-size: 14px;
      margin-bottom: 4px;
    }

    .status-meta {
      font-size: 12px;
      color: var(--text);
      opacity: 0.85;
      font-variant-numeric: tabular-nums;
      margin-bottom: 8px;
    }

    .items-summary {
      margin-top: 10px;
      border-top: 1px solid var(--success-border);
      padding-top: 8px;
      font-size: 12px;
      color: var(--text);
    }

    .item-row {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      padding: 4px 0;
      border-bottom: 1px solid rgba(22, 101, 52, 0.1);
      font-variant-numeric: tabular-nums;
    }

    .item-row:last-child {
      border-bottom: none;
    }

    .item-name {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .item-amt {
      font-weight: 600;
      white-space: nowrap;
    }

    .btn-another {
      margin-top: 12px;
      width: 100%;
      height: 40px;
      background: var(--surface);
      color: var(--success);
      border: 1px solid var(--success-border);
      border-radius: 6px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }

    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }

    .hint-text {
      font-size: 12px;
      color: var(--subtle);
      margin-top: 5px;
    }

    .gst-warning {
      margin-top: 8px;
      padding: 8px 10px;
      background: #fffbeb;
      border: 1px solid #fde68a;
      border-radius: 6px;
      font-size: 12px;
      color: #92400e;
    }

    .item-gst-tag {
      font-size: 11px;
      color: var(--subtle);
      margin-left: 4px;
      font-weight: 500;
    }

    .item-calc {
      font-size: 11px;
      color: var(--muted);
      margin-top: 1px;
      font-variant-numeric: tabular-nums;
    }

    .bill-check {
      margin-top: 8px;
      padding-top: 6px;
      border-top: 1px dashed rgba(22, 101, 52, 0.25);
      font-size: 11px;
      color: var(--text);
      font-variant-numeric: tabular-nums;
    }

    .items-scroll {
      max-height: 260px;
      overflow-y: auto;
    }

    .custom-gst-wrap {
      display: none;
    }

    .custom-gst-wrap.visible {
      display: block;
    }

    @media (max-width: 440px) {
      .grid-2,
      .upload-actions {
        grid-template-columns: 1fr;
      }
      body {
        padding: 12px;
      }
      .card {
        padding: 16px;
      }
    }
  </style>
</head>
<body>
  <div class="container">
    <main class="card">
      <div class="header">
        <h1>Invoice Scanner</h1>
        <p>Upload a bill photo or PDF to extract all items into Google Sheet (Columns A–N).</p>
      </div>

      <form id="invoiceForm" novalidate>
        <!-- File Upload & Camera Capture -->
        <div class="field">
          <label class="label">Invoice File (JPG, PNG, or PDF)</label>
          <div class="upload-box" id="dropZone">
            <div class="upload-title">Upload invoice or snap a clear photo</div>
            <div class="upload-hint">Supports JPG, PNG, and PDF bills up to 18 MB</div>
            <div class="upload-actions">
              <button type="button" class="btn-secondary" id="btnChooseFile">
                Choose File / PDF
              </button>
              <button type="button" class="btn-secondary" id="btnTakePhoto">
                Take Photo
              </button>
            </div>
            <input
              type="file"
              id="fileInput"
              class="file-input"
              accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
            />
            <input
              type="file"
              id="cameraInput"
              class="file-input"
              accept="image/*"
              capture="environment"
            />
          </div>

          <div class="preview" id="filePreview">
            <img id="previewImg" class="preview-thumb" alt="Invoice preview" />
            <div id="previewPdf" class="preview-pdf" style="display:none;">PDF</div>
            <div class="preview-meta">
              <div class="preview-name" id="previewName"></div>
              <div class="preview-size" id="previewSize"></div>
            </div>
            <button type="button" class="btn-remove" id="btnRemoveFile">Remove</button>
          </div>
        </div>

        <!-- Manual Fields -->
        <div class="grid-2">
          <div class="field">
            <label class="label" for="purchaseBy">Purchase by</label>
            <input
              type="text"
              id="purchaseBy"
              class="input"
              placeholder="e.g., Virendra"
              required
              autocomplete="name"
            />
          </div>

          <div class="field">
            <label class="label" for="projectName">Project Name</label>
            <input
              type="text"
              id="projectName"
              class="input"
              placeholder="e.g., VE"
              required
              autocomplete="off"
            />
          </div>
        </div>

        <div class="grid-2">
          <div class="field">
            <label class="label" for="receivingDate">Receiving Date</label>
            <input
              type="date"
              id="receivingDate"
              class="input"
              required
            />
          </div>

          <div class="field">
            <label class="label" for="startSerial">Start Serial (Optional)</label>
            <input
              type="number"
              id="startSerial"
              class="input"
              min="1"
              step="1"
              placeholder="Auto from last row"
              inputmode="numeric"
            />
          </div>
        </div>

        <div class="field">
          <label class="label" for="gstRateSelect">GST Rate</label>
          <select id="gstRateSelect" class="input">
            <option value="auto">Calculate according to bill (Auto)</option>
            <option value="5">5% GST</option>
            <option value="10">10% GST</option>
            <option value="12">12% GST</option>
            <option value="18">18% GST</option>
            <option value="28">28% GST</option>
            <option value="0">0% GST (Exempt)</option>
            <option value="custom">Custom % (Manual entry)</option>
          </select>

          <div class="custom-gst-wrap" id="customGstWrap" style="margin-top: 10px;">
            <label class="label" for="customGstInput">Enter Custom GST (%)</label>
            <input
              type="number"
              id="customGstInput"
              class="input"
              placeholder="e.g., 15 or 18"
              min="0"
              max="100"
              step="0.01"
              inputmode="decimal"
            />
          </div>

          <div class="hint-text" id="gstHint">
            Reads per-item GST, HSN/SAC tax summary, or total bill GST automatically.
          </div>
        </div>

        <button type="submit" class="btn-primary" id="submitBtn">
          <span class="spinner" id="spinner"></span>
          <span id="submitLabel">Process &amp; Save to Sheet</span>
        </button>
      </form>

      <div class="status" id="statusBox" role="status" aria-live="polite"></div>
    </main>
  </div>

  <script>
    (function () {
      var form = document.getElementById('invoiceForm');
      var fileInput = document.getElementById('fileInput');
      var cameraInput = document.getElementById('cameraInput');
      var dropZone = document.getElementById('dropZone');
      var btnChooseFile = document.getElementById('btnChooseFile');
      var btnTakePhoto = document.getElementById('btnTakePhoto');
      var btnRemoveFile = document.getElementById('btnRemoveFile');
      var filePreview = document.getElementById('filePreview');
      var previewImg = document.getElementById('previewImg');
      var previewPdf = document.getElementById('previewPdf');
      var previewName = document.getElementById('previewName');
      var previewSize = document.getElementById('previewSize');
      var purchaseByInput = document.getElementById('purchaseBy');
      var projectNameInput = document.getElementById('projectName');
      var receivingDateInput = document.getElementById('receivingDate');
      var startSerialInput = document.getElementById('startSerial');
      var gstRateSelect = document.getElementById('gstRateSelect');
      var customGstWrap = document.getElementById('customGstWrap');
      var customGstInput = document.getElementById('customGstInput');
      var gstHint = document.getElementById('gstHint');
      var submitBtn = document.getElementById('submitBtn');
      var submitLabel = document.getElementById('submitLabel');
      var spinner = document.getElementById('spinner');
      var statusBox = document.getElementById('statusBox');

      var selectedFilePayload = null;
      var MAX_BYTES = 18 * 1024 * 1024; // 18 MB before base64 encoding

      // Default Receiving Date to today in local timezone
      function setTodayDate() {
        var now = new Date();
        var y = now.getFullYear();
        var m = String(now.getMonth() + 1).padStart(2, '0');
        var d = String(now.getDate()).padStart(2, '0');
        receivingDateInput.value = y + '-' + m + '-' + d;
      }

      setTodayDate();

      function updateGstUi() {
        var val = gstRateSelect.value;
        if (val === 'custom') {
          customGstWrap.classList.add('visible');
          gstHint.textContent = 'Applies your entered GST % to every line item (Total Price × %).';
        } else if (val === 'auto') {
          customGstWrap.classList.remove('visible');
          gstHint.textContent = 'Reads per-item GST, HSN/SAC tax summary, or total bill GST automatically.';
        } else {
          customGstWrap.classList.remove('visible');
          gstHint.textContent = 'Applies ' + val + '% GST to every line item (Total Price × ' + val + '%).';
        }
      }

      gstRateSelect.addEventListener('change', updateGstUi);

      // Restore last used manual values for fast repeat entry
      try {
        var savedPurchaser = localStorage.getItem('inv_purchase_by');
        var savedProject = localStorage.getItem('inv_project_name');
        var savedGstSelect = localStorage.getItem('inv_gst_select');
        var savedCustomGst = localStorage.getItem('inv_gst_custom');
        if (savedPurchaser) purchaseByInput.value = savedPurchaser;
        if (savedProject) projectNameInput.value = savedProject;
        if (savedGstSelect) gstRateSelect.value = savedGstSelect;
        if (savedCustomGst) customGstInput.value = savedCustomGst;
      } catch (e) {}

      updateGstUi();

      btnChooseFile.addEventListener('click', function () {
        fileInput.click();
      });

      btnTakePhoto.addEventListener('click', function () {
        cameraInput.click();
      });

      fileInput.addEventListener('change', function (e) {
        if (e.target.files && e.target.files[0]) {
          handleSelectedFile(e.target.files[0]);
        }
      });

      cameraInput.addEventListener('change', function (e) {
        if (e.target.files && e.target.files[0]) {
          handleSelectedFile(e.target.files[0]);
        }
      });

      btnRemoveFile.addEventListener('click', clearFile);

      // Drag and drop on desktop
      ['dragenter', 'dragover'].forEach(function (evt) {
        dropZone.addEventListener(evt, function (e) {
          e.preventDefault();
          e.stopPropagation();
          dropZone.classList.add('dragover');
        });
      });

      ['dragleave', 'drop'].forEach(function (evt) {
        dropZone.addEventListener(evt, function (e) {
          e.preventDefault();
          e.stopPropagation();
          dropZone.classList.remove('dragover');
        });
      });

      dropZone.addEventListener('drop', function (e) {
        var files = e.dataTransfer && e.dataTransfer.files;
        if (files && files[0]) {
          handleSelectedFile(files[0]);
        }
      });

      function formatBytes(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
      }

      function clearFile() {
        selectedFilePayload = null;
        fileInput.value = '';
        cameraInput.value = '';
        filePreview.classList.remove('visible');
        previewImg.removeAttribute('src');
        previewImg.style.display = 'block';
        previewPdf.style.display = 'none';
      }

      function clearStatus() {
        statusBox.className = 'status';
        statusBox.innerHTML = '';
      }

      function showError(message) {
        statusBox.className = 'status visible error';
        statusBox.innerHTML =
          '<div class="status-title">Could not save invoice</div>' +
          '<div>' + escapeHtml(message) + '</div>';
      }

      function showSuccess(res) {
        var count = res.itemsAdded || 0;
        var itemWord = count === 1 ? 'item' : 'items';
        var serialText = res.startSerial === res.endSerial
          ? '#' + res.startSerial
          : '#' + res.startSerial + ' – #' + res.endSerial;

        var rowsHtml = '';
        if (Array.isArray(res.items) && res.items.length > 0) {
          rowsHtml = '<div class="items-summary items-scroll">';
          res.items.forEach(function (it) {
            var rateText = typeof it.gstRate === 'number'
              ? '(' + it.gstRate + '% GST)'
              : '';
            rowsHtml +=
              '<div class="item-row">' +
                '<div style="flex:1;min-width:0;">' +
                  '<div class="item-name">' + escapeHtml(it.no + '. ' + it.itemName) + '</div>' +
                  '<div class="item-calc">' +
                    escapeHtml(it.quantity + ' ' + it.unit) +
                    ' × ' + Number(it.unitPrice || 0).toFixed(2) +
                    ' = ' + Number(it.totalPrice || 0).toFixed(2) +
                    ' + GST ' + Number(it.gstAmount || 0).toFixed(2) +
                    (rateText ? ' ' + escapeHtml(rateText) : '') +
                  '</div>' +
                '</div>' +
                '<span class="item-amt">' + Number(it.grandTotal || 0).toFixed(2) + '</span>' +
              '</div>';
          });
          rowsHtml += '</div>';
        }

        var billCheckHtml = '';
        if (res.billCheck) {
          var bc = res.billCheck;
          billCheckHtml =
            '<div class="bill-check">' +
              'Bill Check — Taxable: ' + Number(bc.extractedSubtotal || 0).toFixed(2) +
              (bc.printedSubtotal > 0 ? ' (Bill: ' + Number(bc.printedSubtotal).toFixed(2) + ')' : '') +
              ' · GST: ' + Number(bc.extractedGst || 0).toFixed(2) +
              (bc.printedGst > 0 ? ' (Bill: ' + Number(bc.printedGst).toFixed(2) + ')' : '') +
              ' · Total: ' + Number(bc.extractedGrandTotal || 0).toFixed(2) +
              (bc.printedGrandTotal > 0 ? ' (Bill: ' + Number(bc.printedGrandTotal).toFixed(2) + ')' : '') +
            '</div>';
        }

        var warningsHtml = '';
        if (Array.isArray(res.verificationWarnings) && res.verificationWarnings.length > 0) {
          warningsHtml = '<div class="gst-warning"><strong>Please verify:</strong><ul style="margin:4px 0 0 16px;">';
          res.verificationWarnings.forEach(function (w) {
            warningsHtml += '<li>' + escapeHtml(w) + '</li>';
          });
          warningsHtml += '</ul></div>';
        }

        var zeroGstNote = '';
        if (res.gstMode === 'auto' && Number(res.totalGst || 0) === 0) {
          zeroGstNote =
            '<div class="gst-warning">' +
              'No GST amount was detected on this bill (saved as 0.00). If this bill includes GST, select 5%, 10%, 18%, or Custom % in the GST Rate dropdown.' +
            '</div>';
        }

        var gstMeta = res.gstMode === 'fixed' && res.gstRateOverride !== null
          ? ' · GST ' + res.gstRateOverride + '% (' + Number(res.totalGst || 0).toFixed(2) + ')'
          : ' · GST ' + Number(res.totalGst || 0).toFixed(2);

        var locationText = '';
        if (res.sheetName) {
          locationText = ' · Tab "' + res.sheetName + '"';
          if (res.writeStartRow) {
            locationText += res.writeStartRow === res.writeEndRow
              ? ' (Row ' + res.writeStartRow + ')'
              : ' (Rows ' + res.writeStartRow + '–' + res.writeEndRow + ')';
          }
        }

        if (startSerialInput) {
          startSerialInput.value = '';
          if (res.endSerial) {
            startSerialInput.placeholder = 'Auto: #' + (Number(res.endSerial) + 1);
          }
        }

        statusBox.className = 'status visible success';
        statusBox.innerHTML =
          '<div class="status-title">' + count + ' ' + itemWord + ' added to Google Sheet</div>' +
          '<div class="status-meta">' +
            'Serial ' + escapeHtml(serialText) +
            escapeHtml(locationText) +
            (res.invoiceNo ? ' · Invoice ' + escapeHtml(res.invoiceNo) : '') +
            (res.vendorName ? ' · ' + escapeHtml(res.vendorName) : '') +
            gstMeta +
            ' · Total ' + Number(res.grandTotal || 0).toFixed(2) +
          '</div>' +
          warningsHtml +
          zeroGstNote +
          rowsHtml +
          billCheckHtml +
          '<button type="button" class="btn-another" id="btnAnother">Upload Another Invoice</button>';

        var btnAnother = document.getElementById('btnAnother');
        if (btnAnother) {
          btnAnother.addEventListener('click', function () {
            clearFile();
            clearStatus();
          });
        }
      }

      function escapeHtml(str) {
        return String(str || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function setLoading(isLoading) {
        submitBtn.disabled = isLoading;
        spinner.className = isLoading ? 'spinner active' : 'spinner';
        submitLabel.textContent = isLoading
          ? 'Extracting & Saving...'
          : 'Process & Save to Sheet';
      }

      function handleSelectedFile(file) {
        clearStatus();

        var mime = (file.type || '').toLowerCase();
        var nameLower = (file.name || '').toLowerCase();
        if (!mime && nameLower.endsWith('.pdf')) mime = 'application/pdf';
        if (!mime && (nameLower.endsWith('.jpg') || nameLower.endsWith('.jpeg'))) mime = 'image/jpeg';
        if (!mime && nameLower.endsWith('.png')) mime = 'image/png';

        var valid = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
        if (valid.indexOf(mime) === -1) {
          showError('Unsupported file format. Please choose a JPG, PNG, or PDF file.');
          return;
        }

        if (file.size > MAX_BYTES) {
          showError('File is too large (' + formatBytes(file.size) + '). Please use a file under 18 MB.');
          return;
        }

        if (mime === 'application/pdf') {
          var reader = new FileReader();
          reader.onload = function (evt) {
            selectedFilePayload = {
              fileBase64: evt.target.result,
              mimeType: 'application/pdf',
              fileName: file.name
            };
            previewImg.style.display = 'none';
            previewPdf.style.display = 'flex';
            previewName.textContent = file.name;
            previewSize.textContent = 'PDF · ' + formatBytes(file.size);
            filePreview.classList.add('visible');
          };
          reader.readAsDataURL(file);
        } else {
          // Optimize large phone camera photos for faster upload & Gemini extraction
          prepareImageDataUrl(file, function (dataUrl, outMime, outBytes) {
            selectedFilePayload = {
              fileBase64: dataUrl,
              mimeType: outMime,
              fileName: file.name
            };
            previewImg.src = dataUrl;
            previewImg.style.display = 'block';
            previewPdf.style.display = 'none';
            previewName.textContent = file.name;
            previewSize.textContent = formatBytes(outBytes);
            filePreview.classList.add('visible');
          });
        }
      }

      function prepareImageDataUrl(file, callback) {
        var reader = new FileReader();
        reader.onload = function (evt) {
          var rawDataUrl = evt.target.result;
          // Keep small images untouched; compress larger phone photos for faster upload & extraction
          if (file.size <= 450 * 1024) {
            callback(rawDataUrl, file.type === 'image/png' ? 'image/png' : 'image/jpeg', file.size);
            return;
          }

          var img = new Image();
          img.onload = function () {
            var maxEdge = 1600;
            var w = img.width;
            var h = img.height;
            if (w > maxEdge || h > maxEdge) {
              var scale = maxEdge / Math.max(w, h);
              w = Math.round(w * scale);
              h = Math.round(h * scale);
            }
            var canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            var ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);
            var resized = canvas.toDataURL('image/jpeg', 0.82);
            var estBytes = Math.round((resized.length * 3) / 4);
            callback(resized, 'image/jpeg', estBytes);
          };
          img.onerror = function () {
            callback(rawDataUrl, file.type === 'image/png' ? 'image/png' : 'image/jpeg', file.size);
          };
          img.src = rawDataUrl;
        };
        reader.readAsDataURL(file);
      }

      form.addEventListener('submit', function (e) {
        e.preventDefault();
        clearStatus();

        if (!selectedFilePayload) {
          showError('Please upload an invoice image or PDF, or take a photo first.');
          return;
        }

        var purchaseBy = purchaseByInput.value.trim();
        var projectName = projectNameInput.value.trim();
        var receivingDate = receivingDateInput.value;

        if (!purchaseBy) {
          showError('Please enter who purchased this invoice ("Purchase by").');
          purchaseByInput.focus();
          return;
        }
        if (!projectName) {
          showError('Please enter the "Project Name".');
          projectNameInput.focus();
          return;
        }
        if (!receivingDate) {
          showError('Please select a "Receiving Date".');
          receivingDateInput.focus();
          return;
        }

        var gstChoice = gstRateSelect.value;
        var gstMode = gstChoice === 'auto' ? 'auto' : 'fixed';
        var gstRate = null;

        if (gstChoice === 'custom') {
          var parsedCustom = parseFloat(customGstInput.value);
          if (!isFinite(parsedCustom) || parsedCustom < 0 || parsedCustom > 100) {
            showError('Please enter a valid custom GST % between 0 and 100 (e.g., 15 or 18).');
            customGstInput.focus();
            return;
          }
          gstRate = parsedCustom;
        } else if (gstMode === 'fixed') {
          gstRate = parseFloat(gstChoice);
        }

        // Remember manual inputs for next bill
        try {
          localStorage.setItem('inv_purchase_by', purchaseBy);
          localStorage.setItem('inv_project_name', projectName);
          localStorage.setItem('inv_gst_select', gstChoice);
          if (gstChoice === 'custom') {
            localStorage.setItem('inv_gst_custom', customGstInput.value.trim());
          }
        } catch (err) {}

        var payload = {
          fileBase64: selectedFilePayload.fileBase64,
          mimeType: selectedFilePayload.mimeType,
          purchaseBy: purchaseBy,
          projectName: projectName,
          receivingDate: receivingDate,
          gstMode: gstMode,
          gstRate: gstRate,
          startSerial: startSerialInput ? startSerialInput.value.trim() : ''
        };

        setLoading(true);

        google.script.run
          .withSuccessHandler(function (res) {
            setLoading(false);
            if (res && res.success) {
              showSuccess(res);
            } else {
              showError((res && res.error) || 'Unexpected response from Google Sheet.');
            }
          })
          .withFailureHandler(function (err) {
            setLoading(false);
            var msg = (err && err.message) ? err.message : String(err || 'Unknown error.');
            showError(msg);
          })
          .processInvoice(payload);
      });
    })();
  </script>
</body>
</html>`;
}
