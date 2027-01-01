import { LiveExtractorView } from "./components/LiveExtractorView";

export default function App() {
  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#f2fbf7] via-[#f7faf9] to-[#f3f6f4] text-[#34363A]">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm border-b border-[#d7ebe2]">
        <div className="h-[3px] w-full bg-gradient-to-r from-[#0b8a6b] via-[#36C592] to-[#C7D140]" />
        <div className="max-w-[1280px] mx-auto px-3 sm:px-6 min-h-[64px] sm:min-h-[72px] py-1.5 flex items-center justify-center gap-3 sm:gap-5">
          <img
            src="/assets/aistudio/bsl_logo_transparent.png"
            alt="BSL — Bhartiya Skills LLP"
            className="h-12 sm:h-14 w-auto object-contain select-none shrink-0"
          />
          <div className="h-7 sm:h-8 w-px bg-[#cfe6dc] shrink-0" aria-hidden="true" />
          <h1 className="text-base sm:text-xl font-bold tracking-tight text-[#34363A] whitespace-nowrap">
            Invoice Scanner
          </h1>
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-3 sm:px-6 pt-3 pb-6 sm:pt-4 sm:pb-8">
        <LiveExtractorView />
      </main>
    </div>
  );
}
