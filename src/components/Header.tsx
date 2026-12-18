import { LayoutDashboard, Lock, LogIn } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { CarrierProfile } from '../types/shipment';

export type AppViewMode = 'tracking' | 'admin';
export type CustomerPageMode = 'homepage' | 'dashboard';

interface HeaderProps {
  carrierProfile: CarrierProfile;
  viewMode: AppViewMode;
  customerPage: CustomerPageMode;
  adminUnlocked: boolean;
  user: User | null;
  savedCount: number;
  onChangeCustomerPage: (page: CustomerPageMode) => void;
  onTriggerSignIn: () => void;
  onExitAdmin: () => void;
  onJumpSection: (sectionId: string) => void;
}

export function Header({
  carrierProfile,
  viewMode,
  customerPage,
  adminUnlocked,
  user,
  savedCount,
  onChangeCustomerPage,
  onTriggerSignIn,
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
            } else {
              onChangeCustomerPage('homepage');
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
                onClick={() => {
                  onChangeCustomerPage('homepage');
                  onJumpSection('track-overview');
                }}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  customerPage === 'homepage'
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                Track Shipment
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeCustomerPage('homepage');
                  onJumpSection('route-corridor');
                }}
                className="whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:text-slate-900 transition-colors cursor-pointer"
              >
                Corridor Map
              </button>
              <button
                type="button"
                onClick={() => {
                  if (user && user.emailVerified) {
                    onChangeCustomerPage('dashboard');
                  } else {
                    onJumpSection('consignee-portal');
                  }
                }}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors cursor-pointer ${
                  customerPage === 'dashboard'
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                Client Dashboard
              </button>
              <button
                type="button"
                onClick={() => {
                  onChangeCustomerPage('homepage');
                  onJumpSection('carrier-credentials');
                }}
                className="whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:text-slate-900 transition-colors cursor-pointer"
              >
                Berlin & US Network
              </button>
            </nav>

            <div className="flex items-center shrink-0">
              {user && user.emailVerified ? (
                <button
                  type="button"
                  onClick={() =>
                    onChangeCustomerPage(customerPage === 'dashboard' ? 'homepage' : 'dashboard')
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  {customerPage === 'dashboard'
                    ? 'Public Lookup'
                    : `My Dashboard (${savedCount})`}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onTriggerSignIn}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  Client Sign In
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3 shrink-0">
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
