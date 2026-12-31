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
  gstRateApplied?: number;
  savedToSheet?: boolean;
}

export interface ColumnDefinition {
  letter: string;
  header: string;
  source: string;
  type: string;
  format: string;
  notes: string;
}

export const SHEET_COLUMNS: ColumnDefinition[] = [
  {
    letter: "A",
    header: "no",
    source: "Auto-increment",
    type: "Integer",
    format: "0",
    notes: "Reads last numeric value in Column A (e.g., 3217 → 3218).",
  },
  {
    letter: "B",
    header: "Billing Date",
    source: "Invoice OCR",
    type: "Text Date",
    format: "DD/MM/YYYY",
    notes: "Formatted as plain text so Sheets never swaps day and month.",
  },
  {
    letter: "C",
    header: "Receiving Date",
    source: "Web App Input",
    type: "Text Date",
    format: "DD/MM/YYYY",
    notes: "Converted from the date picker (defaults to today's date).",
  },
  {
    letter: "D",
    header: "Invoice No.",
    source: "Invoice OCR",
    type: "Text",
    format: "@",
    notes: "Preserves leading zeros and alphanumeric prefixes.",
  },
  {
    letter: "E",
    header: "Project Name",
    source: "Web App Input",
    type: "Text",
    format: "Plain text",
    notes: "Manual entry (e.g., VE), applied to every row from this bill.",
  },
  {
    letter: "F",
    header: "Recieved From",
    source: "Invoice OCR",
    type: "Text",
    format: "Plain text",
    notes: "Vendor / supplier company name printed on the bill.",
  },
  {
    letter: "G",
    header: "Item Name",
    source: "Invoice OCR",
    type: "Text",
    format: "Plain text",
    notes: "One row appended per individual line item on the invoice.",
  },
  {
    letter: "H",
    header: "Purchase by",
    source: "Web App Input",
    type: "Text",
    format: "Plain text",
    notes: "Manual entry (e.g., Virendra), applied to every row.",
  },
  {
    letter: "I",
    header: "Quantity",
    source: "Invoice OCR",
    type: "Number",
    format: "0.##",
    notes: "Numeric item quantity (defaults to 1 if omitted on bill).",
  },
  {
    letter: "J",
    header: "Unit",
    source: "Invoice OCR",
    type: "Text",
    format: "Plain text",
    notes: "Unit of measure (e.g., Pcs, Kg, Box, Set, Mtr).",
  },
  {
    letter: "K",
    header: "Unit Price",
    source: "Invoice OCR",
    type: "Number",
    format: "0.00",
    notes: "Rate per unit before GST / tax.",
  },
  {
    letter: "L",
    header: "Total Price",
    source: "Calculated",
    type: "Number",
    format: "0.00",
    notes: "Taxable line amount (Quantity × Unit Price).",
  },
  {
    letter: "M",
    header: "Gst Amount",
    source: "Auto / Manual %",
    type: "Number",
    format: "0.00",
    notes: "Uses bill GST/HSN summary (Auto), or your selected preset/custom % (e.g. 5%, 10%, 15%, 18%).",
  },
  {
    letter: "N",
    header: "Grand Total",
    source: "Calculated",
    type: "Number",
    format: "0.00",
    notes: "Total Price + Gst Amount for that specific item.",
  },
];

export type ActiveTab = "extractor" | "codegs" | "indexhtml" | "setup";

export interface ExtractionResponse {
  success: boolean;
  itemsAdded: number;
  startSerial: number;
  endSerial: number;
  invoiceNo: string;
  vendorName: string;
  billingDate: string;
  totalGst: number;
  grandTotal: number;
  gstModeUsed?: string;
  gstRateOverride?: number | null;
  billCheck?: {
    extractedSubtotal: number;
    printedSubtotal: number;
    extractedGst: number;
    printedGst: number;
    extractedGrandTotal: number;
    printedGrandTotal: number;
  };
  verificationWarnings?: string[];
  rows: SheetRowItem[];
  error?: string;
}
