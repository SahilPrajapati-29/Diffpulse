import React from 'react';
import { navigate } from '../../lib/router.ts';

export function Footer() {
  const go = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(href);
  };

  return (
    <footer className="border-t border-[#1A2630] bg-[#090F14] mt-20">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="text-xs text-[#7B90A0]">
          <span className="font-display font-semibold text-[#C3D1DC]">DiffPulse</span>
          <span className="mx-2" aria-hidden="true">·</span>
          <span>Public GitHub PR Blast-Radius &amp; Security Analyzer</span>
          <span className="mx-2 hidden sm:inline" aria-hidden="true">·</span>
          <span className="block sm:inline mt-1 sm:mt-0">
            Static and optional AI analysis; human review remains required.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-5 text-xs text-[#8DA2B2]">
          <a href="/demo" onClick={(e) => go(e, '/demo')} className="hover:text-[#E6EDF3]">
            Demo
          </a>
          <a href="/docs" onClick={(e) => go(e, '/docs')} className="hover:text-[#E6EDF3]">
            Methodology
          </a>
          <a href="/install" onClick={(e) => go(e, '/install')} className="hover:text-[#E6EDF3]">
            GitHub App
          </a>
          <a href="/privacy" onClick={(e) => go(e, '/privacy')} className="hover:text-[#E6EDF3]">
            Privacy
          </a>
          <a href="/changelog" onClick={(e) => go(e, '/changelog')} className="hover:text-[#E6EDF3]">
            Changelog
          </a>
        </div>
      </div>
    </footer>
  );
}
