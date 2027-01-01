import { LiveExtractorView } from "./components/LiveExtractorView";

export default function App() {
  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-14 flex items-center">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            SheetLedger
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <LiveExtractorView />
      </main>
    </div>
  );
}
