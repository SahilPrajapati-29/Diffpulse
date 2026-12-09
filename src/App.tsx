import { AuthProvider } from './context/AuthContext.tsx';
import { usePathname } from './lib/router.ts';
import { TopNav } from './components/layout/TopNav.tsx';
import { Footer } from './components/layout/Footer.tsx';
import { LandingPage } from './components/landing/LandingPage.tsx';
import { ReportPage } from './components/reports/ReportPage.tsx';
import { DocsPage } from './components/pages/DocsPage.tsx';
import { InstallPage } from './components/pages/InstallPage.tsx';
import { PrivacyPage } from './components/pages/PrivacyPage.tsx';
import { ChangelogPage } from './components/pages/ChangelogPage.tsx';
import { HistoryPage } from './components/pages/HistoryPage.tsx';

function AppShell() {
  const pathname = usePathname();

  let content = <LandingPage />;
  if (pathname === '/demo') {
    content = <ReportPage reportId="demo" />;
  } else if (pathname.startsWith('/report/')) {
    const id = pathname.slice('/report/'.length).split('/')[0];
    content = <ReportPage reportId={id || 'demo'} />;
  } else if (pathname === '/docs') {
    content = <DocsPage />;
  } else if (pathname === '/install') {
    content = <InstallPage />;
  } else if (pathname === '/privacy') {
    content = <PrivacyPage />;
  } else if (pathname === '/changelog') {
    content = <ChangelogPage />;
  } else if (pathname === '/history') {
    content = <HistoryPage />;
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#0B1217] text-[#E6EDF3]">
      <TopNav currentPath={pathname} />
      <div className="flex-1">{content}</div>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
