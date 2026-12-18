import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, Terminal, X } from 'lucide-react';
import { hashTerminalPasscode } from '../utils/adminPasscode';

interface AdminTerminalModalProps {
  isOpen: boolean;
  expectedHash: string;
  onClose: () => void;
  onUnlock: () => void;
}

export function AdminTerminalModal({
  isOpen,
  expectedHash,
  onClose,
  onUnlock,
}: AdminTerminalModalProps) {
  const [passcode, setPasscode] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPasscode('');
    setErrorMsg(null);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = passcode.trim();
    if (!cleaned) {
      setErrorMsg('ERR_EMPTY_PASSCODE: Input required to mount dispatch console.');
      return;
    }

    setVerifying(true);
    setErrorMsg(null);
    try {
      const candidateHash = await hashTerminalPasscode(cleaned);
      if (candidateHash === expectedHash) {
        setFailedCount(0);
        setPasscode('');
        onUnlock();
      } else {
        const nextFails = failedCount + 1;
        setFailedCount(nextFails);
        setErrorMsg(`ACCESS DENIED (${nextFails}): Invalid terminal passcode.`);
        setPasscode('');
      }
    } catch {
      setErrorMsg('TERMINAL_CRYPTO_ERR: WebCrypto unavailable in this browser context.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Dispatch Terminal Authentication"
    >
      <div
        className="w-full max-w-md bg-slate-950 border border-slate-800 rounded-xl shadow-2xl overflow-hidden text-slate-100 font-mono"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Terminal Title Bar */}
        <div className="px-4 py-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <Terminal className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-semibold tracking-wide">DISPATCH TERMINAL // AUTH</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close terminal modal"
            className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Terminal Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="space-y-1.5 text-slate-400 leading-relaxed">
            <p className="text-emerald-400">
              $ init --session=operator-console --gateway=verified
            </p>
            <p>
              Restricted dispatch customization environment. Enter operator passcode to continue.
            </p>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="admin-terminal-passcode"
              className="block text-[11px] uppercase tracking-wider text-slate-400"
            >
              root@dispatch:~$ passcode
            </label>
            <div className="relative">
              <Lock className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                id="admin-terminal-passcode"
                type="password"
                autoComplete="off"
                inputMode="numeric"
                maxLength={32}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter passcode..."
                className="w-full pl-9 pr-3 py-2.5 bg-slate-900 border border-slate-700 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
              />
            </div>
          </div>

          {errorMsg && (
            <div className="px-3 py-2 rounded-lg bg-red-950/60 border border-red-800/80 text-red-300 text-[11px]">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-slate-900 border border-slate-700 rounded-lg hover:text-white cursor-pointer"
            >
              Abort
            </button>
            <button
              type="submit"
              disabled={verifying}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 rounded-lg hover:bg-emerald-300 disabled:opacity-60 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {verifying ? 'Verifying...' : 'Unlock Console'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
