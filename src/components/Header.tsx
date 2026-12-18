import { Lock } from 'lucide-react';
import type { CarrierProfile } from '../types/shipment';

export type AppViewMode = 'tracking' | 'admin';

interface HeaderProps {
  carrierProfile: CarrierProfile;
  viewMode: AppViewMode;
  adminUnlocked: boolean;
  onExitAdmin: () => void;
  onJumpSection: (sectionId: string) => void;
}

export function Header({
  carrierProfile,
  viewMode,
  adminUnlocked,
  onExitAdmin,
  onJumpSection,
}: HeaderProps) {
  return (
    <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-[1280px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            if (viewMode === 'admin') {
              onExitAdmin();
            }
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-slate-700 transition-colors"
        >
          {carrierProfile.shortName}
        </a>

        {viewMode === 'tracking' ? (
          <>
            <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
              <button
                type="button"
                onClick={() => onJumpSection('track-overview')}
                className="whitespace-nowrap shrink-0 py-1 border-b-2 border-slate-900 text-slate-900 transition-colors cursor-pointer"
              >
                Track Shipment
              </button>
              <button
                type="button"
                onClick={() => onJumpSection('route-corridor')}
                className="whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:text-slate-900 transition-colors cursor-pointer"
              >
                Corridor Map
              </button>
              <button
                type="button"
                onClick={() => onJumpSection('consignee-portal')}
                className="whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:text-slate-900 transition-colors cursor-pointer"
              >
                Consignee Portal
              </button>
              <button
                type="button"
                onClick={() => onJumpSection('carrier-credentials')}
                className="whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:text-slate-900 transition-colors cursor-pointer"
              >
                Berlin & US Network
              </button>
            </nav>

            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={() => onJumpSection('consignee-portal')}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Client Portal
              </button>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline-block text-xs font-mono text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
              OPERATOR SESSION ACTIVE
            </span>
            {adminUnlocked && (
              <button
                type="button"
                onClick={onExitAdmin}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                Lock & Return to Tracking
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
