import React, { useEffect, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  Briefcase,
  Crown,
  Globe,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Moon,
  Radio,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { db } from './lib/firebase';
import { useRealtimeSocket } from './lib/realtime';
import type { AppView } from './lib/types';
import { AdminView } from './components/admin/AdminView';
import { AuthModal } from './components/auth/AuthModal';
import { CheckoutModal, type CheckoutItem } from './components/checkout/CheckoutModal';
import { CoursesView } from './components/courses/CoursesView';
import { DashboardView } from './components/dashboard/DashboardView';
import { FeedView } from './components/feed/FeedView';
import { LandingPage, type SearchIntent } from './components/landing/LandingPage';
import { LivesView } from './components/lives/LivesView';
import { MessagesView } from './components/messages/MessagesView';
import { NotificationsView } from './components/notifications/NotificationsView';
import { PlansView } from './components/plans/PlansView';
import { PortfolioView } from './components/portfolio/PortfolioView';
import { ProductsView } from './components/marketplace/ProductsView';
import { ServicesView } from './components/services/ServicesView';
import { BrandLogo } from './components/ui/BrandLogo';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { WhatsAppFloat } from './components/ui/WhatsAppFloat';
import { WalletView } from './components/wallet/WalletView';

interface ActiveAnnouncement {
  id: string;
  title: string;
  body: string;
}

const AppShell: React.FC = () => {
  const { publicProfile, isAdmin, openAuthModal, logout } = useAuth();
  const [darkMode, setDarkMode] = useState(false);
  const [view, setView] = useState<AppView>('landing');
  const [viewHistory, setViewHistory] = useState<{ view: AppView; portfolioUsername: string | null }[]>([]);
  const [searchIntent, setSearchIntent] = useState<SearchIntent | null>(null);
  const [portfolioUsername, setPortfolioUsername] = useState<string | null>(null);
  const [contactTarget, setContactTarget] = useState<{ uid: string; name: string } | null>(null);
  const [checkoutItem, setCheckoutItem] = useState<CheckoutItem | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [liveAlert, setLiveAlert] = useState<string | null>(null);
  const [msgAlert, setMsgAlert] = useState<{ fromName: string; fromUserId: string } | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [announcement, setAnnouncement] = useState<ActiveAnnouncement | null>(null);
  const [dismissedAnnId, setDismissedAnnId] = useState<string | null>(null);

  const { onlineUserIds, send: wsSend, subscribe: wsSubscribe } = useRealtimeSocket(
    publicProfile?.uid,
    publicProfile?.displayName
  );

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
  }, [darkMode]);

  // Handle shared portfolio URL query param (?profil=username)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const prof = params.get('profil');
    if (prof) {
      setPortfolioUsername(prof);
      setView('portfolio');
    }
  }, []);

  // Listen for real-time live stream & direct message alerts via WebSocket
  useEffect(() => {
    return wsSubscribe((msg) => {
      if (msg.type === 'live:started') {
        setLiveAlert(`${String(msg.hostName || 'Un créateur')} vient de lancer un direct : « ${String(msg.title || '')} »`);
        window.setTimeout(() => setLiveAlert(null), 6000);
      } else if (msg.type === 'chat:new-message' && view !== 'messages') {
        const fromName = String(msg.fromName || 'Un membre');
        const fromUserId = String(msg.fromUserId || '');
        if (fromUserId && fromUserId !== publicProfile?.uid) {
          setMsgAlert({ fromName, fromUserId });
          window.setTimeout(() => setMsgAlert(null), 5500);
        }
      }
    });
  }, [wsSubscribe, view, publicProfile?.uid]);

  // Live unread notifications count
  useEffect(() => {
    if (!publicProfile) {
      setUnreadCount(0);
      return;
    }
    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', publicProfile.uid),
      where('read', '==', false),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => setUnreadCount(snap.size),
      () => setUnreadCount(0)
    );
    return () => unsub();
  }, [publicProfile]);

  // Load latest active admin announcement
  useEffect(() => {
    let active = true;
    async function loadAnnouncement() {
      try {
        const snap = await getDocs(
          query(collection(db, 'announcements'), where('active', '==', true), limit(1))
        );
        if (!active) return;
        if (!snap.empty) {
          const d = snap.docs[0];
          const data = d.data() as { title?: string; body?: string };
          setAnnouncement({ id: d.id, title: data.title || '', body: data.body || '' });
        } else {
          setAnnouncement(null);
        }
      } catch {
        // ignore if none
      }
    }
    void loadAnnouncement();
    return () => {
      active = false;
    };
  }, [view]);

  const pushHistory = (prevView: AppView, prevUsername: string | null) => {
    setViewHistory((prev) => [...prev.slice(-19), { view: prevView, portfolioUsername: prevUsername }]);
    try {
      window.history.pushState({ kdView: prevView }, '');
    } catch {
      // ignore sandboxed iframe history restrictions
    }
  };

  useEffect(() => {
    const onPopState = () => {
      setViewHistory((prev) => {
        if (prev.length === 0) return prev;
        const previous = prev[prev.length - 1];
        setPortfolioUsername(previous.portfolioUsername);
        setView(previous.view);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return prev.slice(0, -1);
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (next: AppView, intent?: SearchIntent) => {
    if (next !== view) {
      pushHistory(view, portfolioUsername);
    }
    setView(next);
    setSearchIntent(intent || null);
    setMobileMenuOpen(false);
    if (next !== 'portfolio') setPortfolioUsername(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const goBack = () => {
    setMobileMenuOpen(false);
    if (viewHistory.length === 0) {
      setView('landing');
      setPortfolioUsername(null);
      setSearchIntent(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const previous = viewHistory[viewHistory.length - 1];
    setViewHistory((prev) => prev.slice(0, -1));
    setPortfolioUsername(previous.portfolioUsername);
    setView(previous.view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openPortfolio = (username: string) => {
    if (view !== 'portfolio' || portfolioUsername !== username) {
      pushHistory(view, portfolioUsername);
    }
    setPortfolioUsername(username);
    setView('portfolio');
    setMobileMenuOpen(false);
  };

  const contactUser = (uid: string, name: string) => {
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    if (view !== 'messages') {
      pushHistory(view, portfolioUsername);
    }
    setContactTarget({ uid, name });
    setView('messages');
  };

  const navItems: { id: AppView; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
    { id: 'feed', label: 'Réseau social', icon: Users },
    { id: 'products', label: 'Produits', icon: ShoppingBag },
    { id: 'courses', label: 'Formations', icon: BookOpen },
    { id: 'services', label: 'Services', icon: Briefcase },
    { id: 'portfolio', label: 'Portfolio', icon: Globe },
    { id: 'messages', label: 'Messagerie', icon: MessageSquare },
    { id: 'lives', label: 'Directs', icon: Radio },
    { id: 'wallet', label: 'Portefeuille', icon: Wallet },
    { id: 'plans', label: 'Abonnements', icon: Crown },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
  ];

  if (isAdmin) {
    navItems.push({ id: 'admin', label: 'Administration', icon: ShieldCheck });
  }

  return (
    <>
      {liveAlert && (
        <div className="no-print fixed top-4 left-1/2 -translate-x-1/2 z-50 rounded-full border border-[#FFC400]/60 bg-[#191E3B] px-5 py-3 text-xs font-semibold text-white shadow-xl flex items-center gap-3">
          <Radio className="h-4 w-4 text-red-500 animate-pulse" />
          <span>{liveAlert}</span>
          <button
            type="button"
            onClick={() => {
              setLiveAlert(null);
              navigate('lives');
            }}
            className="underline text-[#FFD43B]"
          >
            Rejoindre
          </button>
        </div>
      )}

      {msgAlert && !liveAlert && (
        <div className="no-print fixed top-4 left-1/2 -translate-x-1/2 z-50 rounded-full border border-[#FFC400]/70 bg-[#191E3B] px-5 py-3 text-xs font-semibold text-white shadow-xl flex items-center gap-3">
          <MessageSquare className="h-4 w-4 text-[#FFD43B]" />
          <span>Nouveau message de {msgAlert.fromName}</span>
          <button
            type="button"
            onClick={() => {
              const target = msgAlert;
              setMsgAlert(null);
              contactUser(target.fromUserId, target.fromName);
            }}
            className="underline text-[#FFD43B]"
          >
            Ouvrir
          </button>
        </div>
      )}

      {view === 'landing' ? (
        <LandingPage
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onNavigate={navigate}
          onOpenPortfolio={openPortfolio}
        />
      ) : (
        <div className="min-h-screen flex bg-[#F7F7F7] dark:bg-[#0C0E14] text-[#222222] dark:text-[#F5F5F7]">
          {/* Desktop Sidebar */}
          <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col border-r border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#11131B] sticky top-0 h-screen">
            <div className="p-5 border-b border-[#EBEBEB] dark:border-slate-800">
              <button type="button" onClick={() => navigate('landing')}>
                <BrandLogo />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto kd-scrollbar p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`w-full flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#FFC400]/22 text-[#191E3B] dark:bg-[#FFC400]/18 dark:text-[#FFD43B] font-semibold'
                        : 'text-[#4A4A4A] dark:text-slate-400 hover:bg-[#FFF8DC]/70 dark:hover:bg-slate-800/60 hover:text-[#191E3B] dark:hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="font-mono text-[11px] font-bold tabular-nums text-[#C98E00] dark:text-[#FFD43B]">
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <div className="p-4 border-t border-[#EBEBEB] dark:border-slate-800 space-y-2">
              <button
                type="button"
                onClick={() => setDarkMode((d) => !d)}
                className="w-full flex items-center justify-between rounded-xl border border-[#DDDDDD] dark:border-slate-800 px-3 py-2 text-xs font-medium text-[#4A4A4A] dark:text-slate-300 hover:bg-[#F7F7F7] dark:hover:bg-slate-800/60"
              >
                <span>Thème {darkMode ? 'sombre' : 'clair'}</span>
                {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </button>

              {publicProfile ? (
                <button
                  type="button"
                  onClick={async () => {
                    await logout();
                    navigate('landing');
                  }}
                  className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Se déconnecter
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuthModal('signin')}
                  className="w-full rounded-full kd-yellow-cta py-2.5 text-xs font-bold"
                >
                  Connexion
                </button>
              )}
            </div>
          </aside>

          {/* Mobile Drawer */}
          {mobileMenuOpen && (
            <div className="fixed inset-0 z-50 lg:hidden flex">
              <div className="fixed inset-0 bg-black/60" onClick={() => setMobileMenuOpen(false)} />
              <div className="relative w-72 max-w-[85vw] bg-white dark:bg-[#11131B] h-full flex flex-col p-4 z-10">
                <div className="flex items-center justify-between pb-4 border-b border-[#EBEBEB] dark:border-slate-800">
                  <BrandLogo />
                  <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1.5">
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <nav className="flex-1 overflow-y-auto py-3 space-y-1">
                  {navItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigate(item.id)}
                        className={`w-full flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-medium ${
                          view === item.id ? 'bg-[#FF385C]/10 text-[#FF385C] dark:text-[#FF5A78]' : 'text-[#4A4A4A] dark:text-slate-400'
                        }`}
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {typeof item.badge === 'number' && item.badge > 0 && (
                          <span className="font-mono text-[11px] font-bold tabular-nums text-[#FF385C] dark:text-[#FF5A78]">
                            {item.badge > 99 ? '99+' : item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>
            </div>
          )}

          {/* Main Workspace Area */}
          <div className="flex-1 flex flex-col min-w-0">
            <header className="no-print sticky top-0 z-30 border-b border-[#EBEBEB] dark:border-slate-800 kd-glass px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label="Ouvrir le menu"
                  className="lg:hidden rounded-lg p-2 text-[#4A4A4A] dark:text-slate-300"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={goBack}
                  aria-label="Retour à la page précédente"
                  title="Retour à la page précédente"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#FFC400]/60 bg-[#FFF8DC] dark:bg-[#FFC400]/15 px-3 py-1.5 text-xs font-bold text-[#191E3B] dark:text-[#FFD43B] hover:bg-[#FFE98A] dark:hover:bg-[#FFC400]/25 transition-colors shrink-0 shadow-xs"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Retour</span>
                </button>
                <span className="text-sm font-semibold text-[#222222] dark:text-white truncate">
                  {navItems.find((i) => i.id === view)?.label || 'KONGO DIGITAL'}
                </span>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  aria-label="Changer le thème"
                  className="rounded-full border border-[#DDDDDD] dark:border-slate-700 p-2 text-[#4A4A4A] dark:text-slate-300 hover:bg-[#F7F7F7] dark:hover:bg-slate-800"
                >
                  {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
                {publicProfile ? (
                  <button
                    type="button"
                    onClick={() => navigate('portfolio')}
                    className="flex items-center gap-2 rounded-full border border-[#DDDDDD] dark:border-slate-700 bg-white dark:bg-[#141722] px-4 py-1.5 text-xs font-semibold hover:shadow-sm transition-shadow"
                  >
                    <span className="max-w-[140px] truncate">{publicProfile.displayName}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openAuthModal('signup')}
                    className="rounded-full kd-yellow-cta px-4 py-2 text-xs font-bold whitespace-nowrap"
                  >
                    Rejoindre
                  </button>
                )}
              </div>
            </header>

            {announcement && dismissedAnnId !== announcement.id && (
              <div className="no-print border-b border-[#1668E3]/25 bg-[#191E3B] text-white px-4 sm:px-8 py-2.5 flex items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Megaphone className="h-4 w-4 text-[#FFD166] shrink-0" />
                  <p className="truncate">
                    <strong className="font-semibold">{announcement.title}</strong>
                    {announcement.body ? ` — ${announcement.body}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDismissedAnnId(announcement.id)}
                  aria-label="Fermer l’annonce"
                  className="text-white/70 hover:text-white shrink-0"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-8 py-8 pb-24">
              {view === 'dashboard' && <DashboardView onNavigate={navigate} />}
              {view === 'feed' && (
                <FeedView onOpenPortfolio={openPortfolio} onContactUser={contactUser} />
              )}
              {view === 'products' && (
                <ProductsView
                  onCheckout={setCheckoutItem}
                  initialSearch={searchIntent?.query}
                  initialCategory={searchIntent?.category}
                  initialMaxPrice={searchIntent?.maxPrice}
                />
              )}
              {view === 'courses' && (
                <CoursesView
                  onCheckout={setCheckoutItem}
                  initialSearch={searchIntent?.query}
                />
              )}
              {view === 'services' && (
                <ServicesView
                  onCheckout={setCheckoutItem}
                  onContactUser={contactUser}
                  onOpenPortfolio={openPortfolio}
                  initialSearch={searchIntent?.query}
                  initialCategory={searchIntent?.category}
                  initialMaxPrice={searchIntent?.maxPrice}
                />
              )}
              {view === 'portfolio' && (
                <PortfolioView
                  targetUsername={portfolioUsername}
                  onContactUser={contactUser}
                />
              )}
              {view === 'messages' && (
                <MessagesView
                  onlineUserIds={onlineUserIds}
                  initialRecipient={contactTarget}
                  onClearRecipient={() => setContactTarget(null)}
                  onWsSend={wsSend}
                  wsSubscribe={wsSubscribe}
                  onOpenPortfolio={openPortfolio}
                />
              )}
              {view === 'lives' && <LivesView wsSend={wsSend} wsSubscribe={wsSubscribe} />}
              {view === 'wallet' && <WalletView />}
              {view === 'plans' && <PlansView onCheckout={setCheckoutItem} />}
              {view === 'notifications' && <NotificationsView onNavigate={navigate} />}
              {view === 'admin' && <AdminView />}
            </main>
          </div>
        </div>
      )}

      {view !== 'landing' && (
        <button
          type="button"
          onClick={goBack}
          aria-label="Retourner à la page précédente"
          title="Page précédente"
          className="no-print fixed bottom-5 left-5 z-40 inline-flex items-center gap-1.5 rounded-full border border-[#FFC400]/70 bg-white/95 dark:bg-[#191E3B]/95 backdrop-blur-md px-3.5 py-2 text-xs font-bold text-[#191E3B] dark:text-[#FFD43B] shadow-lg hover:bg-[#FFF6CC] dark:hover:bg-[#191E3B] transition-all active:scale-95"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Page précédente</span>
        </button>
      )}

      <AuthModal onSuccess={() => navigate('dashboard')} />
      <CheckoutModal item={checkoutItem} onClose={() => setCheckoutItem(null)} />
      <WhatsAppFloat />
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
