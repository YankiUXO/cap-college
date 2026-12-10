import React from 'react';
import { useApp } from '../state/AppContext';
import type { AppRoute } from '../state/AppContext';

interface AppShellProps {
  children: React.ReactNode;
}

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const { route, navigate, isOffline, db } = useApp();

  const isSessionGroup = route === '#/' || route === '#/session';
  const isExplorerGroup =
    route === '#/explorer' || route === '#/langues' || route === '#/controle-blanc';
  const isProgress = route === '#/progress';
  const isParent = route === '#/parent';
  const isSettings = route === '#/settings';

  const go = (target: AppRoute) => {
    navigate(target);
  };

  const inFocusSession = route === '#/session';

  return (
    <div
      data-testid="app-shell"
      className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)]"
    >
      {/* Clean top bar — minimal on desktop, hidden/ultra-slim in focused card session */}
      <header
        className={`sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg)]/90 backdrop-blur-md no-print ${
          inFocusSession ? 'hidden sm:block' : ''
        }`}
      >
        <div className="max-w-5xl mx-auto px-3 sm:px-4 h-15 flex items-center justify-between gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => go('#/')}
            className="flex items-center gap-2.5 text-left rounded-xl px-1.5 py-1 hover:bg-[var(--surface-2)] transition-colors cursor-pointer border-0 bg-transparent text-[var(--ink)] min-w-0 shrink-0"
            aria-label="Accueil Cap 4e"
          >
            <span className="w-8 h-8 rounded-xl bg-[var(--accent)] text-[var(--accent-ink)] font-extrabold text-sm flex items-center justify-center shadow-sm shrink-0">
              4e
            </span>
            <span className="leading-tight">
              <span className="block font-extrabold text-base tracking-tight whitespace-nowrap">Cap 4e</span>
              <span className="hidden sm:block text-[11px] text-[var(--muted)] whitespace-nowrap">Compagnon hors-ligne</span>
            </span>
          </button>

          {/* Primary 3-tab desktop nav */}
          <nav
            aria-label="Navigation principale"
            className="hidden md:flex items-center gap-1 p-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)]"
          >
            <button
              type="button"
              data-testid="nav-session"
              onClick={() => go('#/')}
              aria-current={isSessionGroup ? 'page' : undefined}
              className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-all cursor-pointer border-0 ${
                isSessionGroup
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'bg-transparent text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Ma séance
            </button>
            <button
              type="button"
              data-testid="nav-explorer"
              onClick={() => go('#/explorer')}
              aria-current={isExplorerGroup ? 'page' : undefined}
              className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-all cursor-pointer border-0 ${
                isExplorerGroup
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'bg-transparent text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Explorer
            </button>
            <button
              type="button"
              data-testid="nav-progress"
              onClick={() => go('#/progress')}
              aria-current={isProgress ? 'page' : undefined}
              className={`px-4 py-1.5 rounded-full text-sm font-semibold transition-all cursor-pointer border-0 ${
                isProgress
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                  : 'bg-transparent text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              Mes progrès
            </button>
          </nav>

          {/* Discreet right controls: Parent Space + Settings */}
          <div className="flex items-center gap-1.5 shrink-0">
            {db.streak.current > 0 && (
              <span
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--amber-soft)] text-[var(--amber)]"
                title="Jours de régularité"
              >
                🔥 {db.streak.current}j
              </span>
            )}
            <button
              type="button"
              data-testid="nav-parent"
              onClick={() => go('#/parent')}
              aria-current={isParent ? 'page' : undefined}
              className={`px-2.5 sm:px-3 py-1.5 rounded-full text-xs sm:text-sm font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                isParent
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]'
                  : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] hover:bg-[var(--surface-2)]'
              }`}
            >
              Parents
            </button>
            <button
              type="button"
              data-testid="nav-settings"
              onClick={() => go('#/settings')}
              aria-current={isSettings ? 'page' : undefined}
              aria-label="Réglages"
              className={`px-2.5 sm:px-3 py-1.5 rounded-full text-xs sm:text-sm font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                isSettings
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]'
                  : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] hover:bg-[var(--surface-2)]'
              }`}
            >
              Réglages
            </button>
          </div>
        </div>
      </header>

      {isOffline && (
        <div
          role="status"
          className="bg-[var(--emerald-soft)] text-[var(--emerald)] text-xs font-semibold text-center py-1.5 px-3 border-b border-[var(--border)] no-print"
        >
          Mode hors-ligne actif — tout continue de fonctionner localement sur ton appareil.
        </div>
      )}

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-5 pb-24 md:pb-12">
        {children}
      </main>

      {/* Mobile bottom tab bar */}
      {!inFocusSession && (
        <nav
          data-testid="mobile-bottom-nav"
          aria-label="Navigation mobile"
          className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md grid grid-cols-3 py-1.5 px-2 no-print"
        >
          <button
            type="button"
            data-testid="nav-session"
            onClick={() => go('#/')}
            className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-xs font-semibold border-0 bg-transparent cursor-pointer ${
              isSessionGroup ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
            }`}
          >
            <span className="text-base leading-none mb-0.5">⚡</span>
            <span>Ma séance</span>
          </button>
          <button
            type="button"
            data-testid="nav-explorer"
            onClick={() => go('#/explorer')}
            className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-xs font-semibold border-0 bg-transparent cursor-pointer ${
              isExplorerGroup ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
            }`}
          >
            <span className="text-base leading-none mb-0.5">🧭</span>
            <span>Explorer</span>
          </button>
          <button
            type="button"
            data-testid="nav-progress"
            onClick={() => go('#/progress')}
            className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-xs font-semibold border-0 bg-transparent cursor-pointer ${
              isProgress ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
            }`}
          >
            <span className="text-base leading-none mb-0.5">✨</span>
            <span>Progrès</span>
          </button>
        </nav>
      )}
    </div>
  );
};
