import { FileSpreadsheet, Lock, ArrowRight } from "lucide-react";
import { GoogleSignInButton } from "./GoogleSignInButton";
import { SHEET_COLUMNS } from "../types";

interface SignedOutScreenProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
  onOpenScripts: () => void;
}

export function SignedOutScreen({
  onSignIn,
  isSigningIn,
  notice,
  onOpenScripts,
}: SignedOutScreenProps) {
  return (
    <div className="min-h-[calc(100vh-140px)] flex items-center justify-center py-8">
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl p-6 sm:p-10">
        <div className="w-11 h-11 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center mb-5">
          <FileSpreadsheet className="w-5 h-5" />
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 [text-wrap:balance]">
          Connect Google Sheets to save bills automatically
        </h1>
        <p className="text-sm sm:text-base text-slate-600 mt-2.5 leading-relaxed">
          Sign in with your Google account so SheetLedger can read your
          spreadsheet&apos;s tab names and last serial number in Column A, then
          append extracted invoice line items directly into Columns A–N — no
          copy-paste required.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-4">
          <GoogleSignInButton onClick={onSignIn} isSigningIn={isSigningIn} />
          <button
            type="button"
            onClick={onOpenScripts}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
          >
            View Apps Script files
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {notice && (
          <div
            role="alert"
            className="mt-5 p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800"
          >
            {notice}
          </div>
        )}

        <div className="mt-8 pt-6 border-t border-slate-200">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-3">
            <Lock className="w-3.5 h-3.5 text-slate-500" />
            <span>Writes only Columns A–N (Columns O+ stay untouched)</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2 gap-x-3 text-xs">
            {SHEET_COLUMNS.map((col) => (
              <div key={col.letter} className="flex items-baseline gap-1.5 min-w-0">
                <span className="font-mono text-[11px] font-semibold text-teal-700 shrink-0">
                  {col.letter}
                </span>
                <span className="text-slate-700 truncate">{col.header}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
