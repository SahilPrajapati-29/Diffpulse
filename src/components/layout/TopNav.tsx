import React, { useState } from 'react';
import { Menu, X, LogOut, History } from 'lucide-react';
import { navigate } from '../../lib/router.ts';
import { useAuth } from '../../context/AuthContext.tsx';

interface TopNavProps {
  currentPath: string;
}

const NAV_LINKS = [
  { href: '/demo', label: 'Demo' },
  { href: '/docs', label: 'Docs' },
  { href: '/install', label: 'Install' },
  { href: '/privacy', label: 'Privacy' },
  { href: '/changelog', label: 'Changelog' },
];

export function TopNav({ currentPath }: TopNavProps) {
  const { user, signInWithGoogle, signOut } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    setMobileOpen(false);
    setAccountMenuOpen(false);
    navigate(href);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#1A2630] bg-[#0B1217]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <a
          href="/"
          onClick={(e) => handleLinkClick(e, '/')}
          className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#E6EDF3] hover:text-teal-300 transition-colors whitespace-nowrap shrink-0"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
            className="text-teal-400 shrink-0"
          >
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.2" />
            <circle cx="12" cy="12" r="3.5" fill="currentColor" />
          </svg>
          DiffPulse
        </a>

        {/* Zone 2: Clean Single-Line Nav Links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#9FB1BE]"
        >
          {NAV_LINKS.map((item) => {
            const active = currentPath === item.href;
            return (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => handleLinkClick(e, item.href)}
                className={`whitespace-nowrap shrink-0 transition-colors py-1 border-b-2 ${
                  active
                    ? 'text-[#E6EDF3] border-teal-400'
                    : 'border-transparent hover:text-[#E6EDF3] hover:border-[#2C3F4E]'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((o) => !o)}
                aria-expanded={accountMenuOpen}
                aria-label="Account menu"
                className="inline-flex items-center gap-2 rounded-lg border border-[#243644] bg-[#111B22] px-3.5 py-2 text-xs font-medium text-[#E6EDF3] hover:border-teal-500/60 transition-colors whitespace-nowrap shrink-0"
              >
                <span className="max-w-[140px] truncate">
                  {user.displayName || user.email || 'Account'}
                </span>
              </button>
              {accountMenuOpen && (
                <div className="absolute right-0 mt-2 w-52 rounded-lg border border-[#243644] bg-[#111B22] py-1.5 shadow-xl">
                  <a
                    href="/history"
                    onClick={(e) => handleLinkClick(e, '/history')}
                    className="flex items-center gap-2.5 px-3.5 py-2 text-sm text-[#D0DCE4] hover:bg-[#18252E]"
                  >
                    <History className="h-4 w-4 text-teal-400" />
                    My Saved Reports
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      void signOut();
                    }}
                    className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-sm text-[#D0DCE4] hover:bg-[#18252E]"
                  >
                    <LogOut className="h-4 w-4 text-[#8DA2B2]" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="rounded-lg border border-[#243644] bg-[#111B22] px-4 py-2 text-xs font-semibold text-[#E6EDF3] hover:border-teal-400/70 hover:text-teal-200 transition-colors whitespace-nowrap shrink-0"
            >
              Sign in
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="inline-flex md:hidden items-center justify-center rounded-lg border border-[#243644] p-2 text-[#9FB1BE] hover:text-[#E6EDF3]"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="border-t border-[#1A2630] bg-[#0E171D] px-4 py-3 md:hidden"
        >
          <div className="flex flex-col gap-1">
            {NAV_LINKS.map((item) => {
              const active = currentPath === item.href;
              return (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={(e) => handleLinkClick(e, item.href)}
                  className={`rounded-md px-3 py-2.5 text-sm font-medium ${
                    active
                      ? 'bg-[#16232C] text-teal-300'
                      : 'text-[#9FB1BE] hover:bg-[#131F27] hover:text-[#E6EDF3]'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
            {user && (
              <a
                href="/history"
                onClick={(e) => handleLinkClick(e, '/history')}
                className="rounded-md px-3 py-2.5 text-sm font-medium text-[#9FB1BE] hover:bg-[#131F27] hover:text-[#E6EDF3]"
              >
                My Saved Reports
              </a>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
