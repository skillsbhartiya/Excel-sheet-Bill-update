import React, { useMemo, useState } from "react";
import { Check, Copy, Download, Eye, Code2 } from "lucide-react";

interface CodeViewerPanelProps {
  filename: string;
  subtitle: string;
  code: string;
  downloadMime: string;
  sheetName?: string;
  onSheetNameChange?: (value: string) => void;
  modelName?: string;
  onModelNameChange?: (value: string) => void;
  enableMobilePreview?: boolean;
}

export function CodeViewerPanel({
  filename,
  subtitle,
  code,
  downloadMime,
  sheetName,
  onSheetNameChange,
  modelName,
  onModelNameChange,
  enableMobilePreview = false,
}: CodeViewerPanelProps) {
  const [copied, setCopied] = useState(false);
  const [mode, setMode] = useState<"source" | "preview">("source");

  const lines = useMemo(() => code.split("\n"), [code]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    const blob = new Blob([code], { type: `${downloadMime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Toolbar */}
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold font-mono text-slate-900">
              {filename}
            </h1>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {lines.length} lines
            </span>
          </div>
          <p className="text-xs text-slate-600 mt-0.5">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {enableMobilePreview && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setMode("source")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === "source"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                Source
              </button>
              <button
                type="button"
                onClick={() => setMode("preview")}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === "preview"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                UI Preview
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-700" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-slate-500" />
            )}
            {copied ? "Copied" : `Copy ${filename}`}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download
          </button>
        </div>
      </div>

      {/* Optional Code.gs Generator Settings */}
      {onSheetNameChange && onModelNameChange && (
        <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-end gap-4">
          <div className="flex-1 max-w-xs">
            <label
              htmlFor="cfg-sheet-name"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Target Sheet Tab Name (optional)
            </label>
            <input
              id="cfg-sheet-name"
              type="text"
              value={sheetName ?? ""}
              onChange={(e) => onSheetNameChange(e.target.value)}
              placeholder="Leave blank for active sheet"
              className="w-full h-9 px-3 text-xs text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 focus:outline-none"
            />
          </div>
          <div className="flex-1 max-w-xs">
            <label
              htmlFor="cfg-model-name"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Gemini Model in Code.gs
            </label>
            <input
              id="cfg-model-name"
              type="text"
              value={modelName ?? "gemini-3.5-flash-lite"}
              onChange={(e) => onModelNameChange(e.target.value)}
              placeholder="gemini-3.5-flash-lite"
              className="w-full h-9 px-3 text-xs font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 focus:outline-none"
            />
          </div>
          <p className="text-xs text-slate-500 pb-1.5">
            Changes update <span className="font-mono">{filename}</span> live below.
          </p>
        </div>
      )}

      {/* Body */}
      {enableMobilePreview && mode === "preview" ? (
        <div className="p-6 bg-slate-100 flex flex-col items-center">
          <p className="text-xs text-slate-600 mb-4 text-center max-w-md">
            Live rendered preview of the exact <span className="font-mono">Index.html</span> template you will paste into Google Apps Script. Submitting works once deployed inside Google Sheets.
          </p>
          <div className="w-full max-w-[420px] border border-slate-300 rounded-2xl overflow-hidden bg-slate-50 shadow-sm">
            <iframe
              title="Index.html live preview"
              srcDoc={code}
              className="w-full h-[640px] border-0 bg-[#f8fafc]"
              sandbox="allow-scripts allow-forms"
            />
          </div>
        </div>
      ) : (
        <div className="bg-slate-950 text-slate-100 overflow-x-auto max-h-[68vh] overflow-y-auto">
          <pre className="p-5 text-[12.5px] leading-6 font-mono">
            <code>
              {lines.map((line, idx) => (
                <div key={idx} className="flex">
                  <span className="select-none text-slate-500 text-right w-10 pr-4 shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="whitespace-pre text-slate-100 flex-1">
                    {line || " "}
                  </span>
                </div>
              ))}
            </code>
          </pre>
        </div>
      )}
    </div>
  );
}
