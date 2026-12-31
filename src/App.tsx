import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { LiveExtractorView } from "./components/LiveExtractorView";
import { CodeViewerPanel } from "./components/CodeViewerPanel";
import { SetupGuideView } from "./components/SetupGuideView";
import {
  buildCodeGs,
  buildIndexHtml,
} from "./templates/appsScriptTemplates";
import { ActiveTab } from "./types";

const NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: "extractor", label: "Live Extractor" },
  { id: "codegs", label: "Code.gs" },
  { id: "indexhtml", label: "Index.html" },
  { id: "setup", label: "Setup Guide" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("extractor");
  const [sheetName, setSheetName] = useState<string>("");
  const [modelName, setModelName] = useState<string>("gemini-3.5-flash-lite");

  const codeGs = useMemo(
    () => buildCodeGs({ sheetName, modelName }),
    [sheetName, modelName]
  );
  const indexHtml = useMemo(() => buildIndexHtml(), []);

  const handleDownloadBundle = () => {
    const triggerDownload = (content: string, filename: string, mime: string) => {
      const blob = new Blob([content], { type: `${mime};charset=utf-8` });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    };

    triggerDownload(codeGs, "Code.gs", "text/javascript");
    window.setTimeout(() => {
      triggerDownload(indexHtml, "Index.html", "text/html");
    }, 250);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Three-Zone Top Bar Contract */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab("extractor")}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            SheetLedger
          </button>

          {/* Zone 2: 4 clean single-line text nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                    isActive
                      ? "text-teal-800 border-teal-700"
                      : "text-slate-600 border-transparent hover:text-slate-900 hover:border-slate-300"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary download action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleDownloadBundle}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download Files
            </button>
          </div>
        </div>

        {/* Compact mobile tab strip */}
        <nav
          aria-label="Mobile navigation"
          className="md:hidden flex items-center gap-4 px-4 overflow-x-auto border-t border-slate-100 bg-white"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-2.5 text-xs font-semibold whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                  isActive
                    ? "text-teal-800 border-teal-700"
                    : "text-slate-600 border-transparent"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8">
        {activeTab === "extractor" && (
          <LiveExtractorView
            onOpenCodeGs={() => setActiveTab("codegs")}
            onOpenIndexHtml={() => setActiveTab("indexhtml")}
          />
        )}

        {activeTab === "codegs" && (
          <CodeViewerPanel
            filename="Code.gs"
            subtitle="Complete Google Apps Script backend with direct Web App sync (doPost), Gemini API extraction, auto-incrementing Column A, proportional GST, and Columns A–N mapping."
            code={codeGs}
            downloadMime="text/javascript"
            sheetName={sheetName}
            onSheetNameChange={setSheetName}
            modelName={modelName}
            onModelNameChange={setModelName}
          />
        )}

        {activeTab === "indexhtml" && (
          <CodeViewerPanel
            filename="Index.html"
            subtitle="Mobile-friendly Web App interface with file upload, phone camera capture, photo optimization, manual fields, and status summary."
            code={indexHtml}
            downloadMime="text/html"
            enableMobilePreview
          />
        )}

        {activeTab === "setup" && (
          <SetupGuideView
            onOpenCodeGs={() => setActiveTab("codegs")}
            onOpenIndexHtml={() => setActiveTab("indexhtml")}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>SheetLedger · Invoice to Google Sheets</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveTab("codegs")}
              className="hover:text-slate-800 transition-colors cursor-pointer"
            >
              Code.gs
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("indexhtml")}
              className="hover:text-slate-800 transition-colors cursor-pointer"
            >
              Index.html
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("setup")}
              className="hover:text-slate-800 transition-colors cursor-pointer"
            >
              Setup Guide
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
