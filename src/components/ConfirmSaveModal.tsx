import { AlertTriangle, FileSpreadsheet, Loader2, X } from "lucide-react";
import { SheetRowItem } from "../types";

interface ConfirmSaveModalProps {
  open: boolean;
  sheetTitle: string;
  tabName: string;
  startRow: number;
  rows: SheetRowItem[];
  warnings?: string[];
  isSaving: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

function formatMoney(v: number): string {
  return Number.isFinite(v) ? v.toFixed(2) : "0.00";
}

export function ConfirmSaveModal({
  open,
  sheetTitle,
  tabName,
  startRow,
  rows,
  warnings = [],
  isSaving,
  error = null,
  onConfirm,
  onCancel,
}: ConfirmSaveModalProps) {
  if (!open || rows.length === 0) return null;

  const endRow = startRow + rows.length - 1;
  const startSerial = rows[0].no;
  const endSerial = rows[rows.length - 1].no;
  const taxableSum = rows.reduce((s, r) => s + r.totalPrice, 0);
  const gstSum = rows.reduce((s, r) => s + r.gstAmount, 0);
  const grandTotalSum = rows.reduce((s, r) => s + r.grandTotal, 0);
  const rowLabel =
    startRow === endRow ? `Row ${startRow}` : `Rows ${startRow}–${endRow}`;
  const serialLabel =
    startSerial === endSerial
      ? `#${startSerial}`
      : `#${startSerial}–#${endSerial}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-save-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0 mt-0.5">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h2
                id="confirm-save-title"
                className="text-base font-bold text-slate-900"
              >
                Save {rows.length} {rows.length === 1 ? "row" : "rows"} to Google
                Sheet?
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {sheetTitle} · Tab <span className="font-semibold">{tabName}</span>{" "}
                · {rowLabel} (Columns A–N) · Serial {serialLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-40"
            aria-label="Close confirmation dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          <div className="grid grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-slate-500">Taxable (Col L)</p>
              <p className="font-mono font-semibold text-slate-900 text-sm mt-0.5 tabular-nums">
                {formatMoney(taxableSum)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-slate-500">GST (Col M)</p>
              <p className="font-mono font-semibold text-slate-900 text-sm mt-0.5 tabular-nums">
                {formatMoney(gstSum)}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-teal-50/60 border border-teal-200">
              <p className="text-teal-800">Grand Total (Col N)</p>
              <p className="font-mono font-bold text-teal-900 text-sm mt-0.5 tabular-nums">
                {formatMoney(grandTotalSum)}
              </p>
            </div>
          </div>

          {warnings.length > 0 && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <div className="flex items-center gap-1.5 font-semibold mb-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>Please double-check before saving</span>
              </div>
              <ul className="list-disc pl-4 space-y-0.5">
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto max-h-56">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                  <tr>
                    <th className="py-2 px-2.5 text-right font-semibold">No</th>
                    <th className="py-2 px-2.5 font-semibold">Item Name</th>
                    <th className="py-2 px-2.5 text-right font-semibold">Qty</th>
                    <th className="py-2 px-2.5 text-right font-semibold">Rate</th>
                    <th className="py-2 px-2.5 text-right font-semibold">GST</th>
                    <th className="py-2 px-2.5 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r, i) => (
                    <tr key={`${r.no}-${i}`}>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-600">
                        {r.no}
                      </td>
                      <td
                        className="py-2 px-2.5 text-slate-900 font-medium max-w-[220px] truncate"
                        title={r.itemName}
                      >
                        {r.itemName}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {r.quantity} {r.unit}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-700">
                        {formatMoney(r.unitPrice)}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatMoney(r.gstAmount)}
                        {typeof r.gstRateApplied === "number" && (
                          <span className="ml-1 text-[10px] text-slate-400">
                            {r.gstRateApplied}%
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatMoney(r.grandTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            Columns O and beyond (such as Bill To, Remarks, and Vehicle) will
            not be modified.
          </p>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onConfirm}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors cursor-pointer disabled:opacity-65"
          >
            {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {isSaving
              ? "Saving to Sheet..."
              : `Confirm & Save ${rows.length} ${rows.length === 1 ? "Row" : "Rows"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
