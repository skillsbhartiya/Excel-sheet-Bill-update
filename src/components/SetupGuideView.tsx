import React from "react";
import { SHEET_COLUMNS } from "../types";

interface SetupGuideViewProps {
  onOpenCodeGs: () => void;
  onOpenIndexHtml: () => void;
}

const STEPS = [
  {
    number: "01",
    title: "Open Apps Script from your Google Sheet",
    body: (
      <>
        Open your target Google Sheet (the one with columns{" "}
        <span className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
          A–N
        </span>
        ), then click <strong>Extensions → Apps Script</strong> in the top menu bar.
      </>
    ),
  },
  {
    number: "02",
    title: "Paste Code.gs",
    body: (
      <>
        In the Apps Script editor, open the default{" "}
        <span className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
          Code.gs
        </span>{" "}
        file, delete any starter code, and paste the full code from the{" "}
        <strong>Code.gs</strong> tab in this app. Click Save (Ctrl/Cmd + S).
      </>
    ),
  },
  {
    number: "03",
    title: "Create Index.html",
    body: (
      <>
        Click the <strong>+</strong> icon next to <strong>Files</strong>, choose{" "}
        <strong>HTML</strong>, and name the file exactly{" "}
        <span className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
          Index
        </span>{" "}
        (capital <strong>I</strong>; Apps Script adds{" "}
        <span className="font-mono text-xs">.html</span> automatically). Delete
        the default HTML and paste the full code from the{" "}
        <strong>Index.html</strong> tab. Save.
      </>
    ),
  },
  {
    number: "04",
    title: "Add your Gemini API Key",
    body: (
      <div className="space-y-2">
        <p>
          <strong>Recommended:</strong> Click{" "}
          <strong>Project Settings</strong> (gear icon on the left sidebar) →
          scroll to <strong>Script Properties</strong> → click{" "}
          <strong>Add script property</strong>:
        </p>
        <div className="font-mono text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-slate-800">
          Property: <strong>GEMINI_API_KEY</strong> · Value: your key from Google AI Studio
        </div>
        <p className="text-xs text-slate-600">
          Alternative: paste your key directly into line{" "}
          <span className="font-mono">GEMINI_API_KEY_FALLBACK</span> near the top of{" "}
          <span className="font-mono">Code.gs</span>. Script Properties takes
          priority automatically.
        </p>
      </div>
    ),
  },
  {
    number: "05",
    title: "Optional: Create Headers on a Blank Sheet",
    body: (
      <>
        If your sheet already has Row 1 headers and existing rows (e.g., ending at{" "}
        <span className="font-mono text-xs">3217</span>), skip this step—the
        script automatically continues from{" "}
        <span className="font-mono text-xs">3218</span>. For a brand-new empty
        sheet, select{" "}
        <span className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">
          setupSheetHeaders
        </span>{" "}
        in the top function dropdown and click <strong>Run</strong> once.
      </>
    ),
  },
  {
    number: "06",
    title: "Deploy as a Web App",
    body: (
      <ul className="list-disc pl-5 space-y-1">
        <li>
          Click <strong>Deploy → New deployment</strong>.
        </li>
        <li>
          Click the gear icon next to <em>Select type</em> and choose{" "}
          <strong>Web app</strong>.
        </li>
        <li>
          Set <strong>Execute as:</strong> <em>Me (your email)</em>.
        </li>
        <li>
          Set <strong>Who has access:</strong> <em>Anyone</em> (or{" "}
          <em>Only myself</em> / <em>Anyone with Google account</em> if private).
        </li>
        <li>
          Click <strong>Deploy</strong>, authorize access when prompted, and
          copy the <strong>Web app URL</strong>. Open it on your phone and tap{" "}
          <em>Add to Home Screen</em> for one-tap camera scanning.
        </li>
      </ul>
    ),
  },
];

export function SetupGuideView({
  onOpenCodeGs,
  onOpenIndexHtml,
}: SetupGuideViewProps) {
  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-slate-500 mb-1">
              Deployment &amp; Configuration
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Setup &amp; Deployment Instructions
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
              Follow these six steps to connect your Google Sheet, store your Gemini API key securely in Apps Script, and publish the mobile Web App URL.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenCodeGs}
              className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              View Code.gs
            </button>
            <button
              type="button"
              onClick={onOpenIndexHtml}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              View Index.html
            </button>
          </div>
        </div>

        <ol className="divide-y divide-slate-100 mt-2">
          {STEPS.map((step) => (
            <li
              key={step.number}
              className="py-5 grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-6 items-start"
            >
              <div className="sm:col-span-4 flex items-baseline gap-3">
                <span className="font-mono text-xs font-semibold text-teal-700 tabular-nums">
                  {step.number}.
                </span>
                <h2 className="text-sm font-bold text-slate-900">
                  {step.title}
                </h2>
              </div>
              <div className="sm:col-span-8 text-sm text-slate-700 leading-relaxed">
                {step.body}
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Column Mapping Reference Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">
            Exact Column Mapping (Columns A to N)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Every invoice line item appends one new row following this exact 14-column layout.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4 font-semibold">Col</th>
                <th className="py-2.5 px-4 font-semibold">Header Name</th>
                <th className="py-2.5 px-4 font-semibold">Source</th>
                <th className="py-2.5 px-4 font-semibold">Format</th>
                <th className="py-2.5 px-4 font-semibold">Behavior</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {SHEET_COLUMNS.map((col) => (
                <tr key={col.letter} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono font-semibold text-teal-700">
                    {col.letter}
                  </td>
                  <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                    {col.header}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                    {col.source}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                    {col.format}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600">{col.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Practical Notes */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-1.5">
            Updating after code edits
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Whenever you edit <span className="font-mono">Code.gs</span> or{" "}
            <span className="font-mono">Index.html</span> later, go to{" "}
            <strong>Deploy → Manage deployments → Edit (pencil) → Version: New version → Deploy</strong>. Saving alone does not update the live Web App URL.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-1.5">
            DD/MM/YYYY date protection
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            <span className="font-mono">Code.gs</span> applies plain-text format (
            <span className="font-mono">@</span>) to Columns B, C, and D before
            writing values so Google Sheets never flips{" "}
            <span className="font-mono">05/03/2026</span> into March 5 vs May 3.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 mb-1.5">
            Auto &amp; manual GST calculation
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            In <strong>Calculate according to bill</strong> mode, the script
            checks per-item GST, HSN/SAC tax summaries, total GST, and final
            grand total difference. Or pick <strong>5%, 10%, 12%, 18%, 28%, 0%</strong>, or{" "}
            <strong>Custom %</strong> (e.g. 15%) directly in the upload form.
          </p>
        </div>
      </section>
    </div>
  );
}
