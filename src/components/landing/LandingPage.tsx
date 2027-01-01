import React, { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Camera,
  Code2,
  Compass,
  Globe,
  Heart,
  Layers,
  Megaphone,
  Moon,
  Palette,
  Radio,
  Search,
  ShieldCheck,
  ShoppingBag,
  Star,
  Sun,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../lib/firebase';
import {
  type AppView,
  type CourseDoc,
  type PostDoc,
  type ProductDoc,
  PROFESSIONAL_CATEGORIES,
  type PublicProfile,
  type ServiceDoc,
  WHATSAPP_LINK,
  WHATSAPP_NUMBER,
} from '../../lib/types';
import { formatUsd, GENERATED_ASSETS } from '../../lib/utils';
import { BrandLogo } from '../ui/BrandLogo';

export interface SearchIntent {
  query: string;
  category: string;
  maxPrice?: number;
}

interface LandingPageProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onNavigate: (view: AppView, search?: SearchIntent) => void;
  onOpenPortfolio: (username: string) => void;
}

type SearchTab = 'all' | 'services' | 'products' | 'courses' | 'talents';

const CATEGORY_STRIP = [
  { id: 'Tous', label: 'Tous', icon: Compass },
  { id: 'Graphiste', label: 'Design', icon: Palette },
  { id: 'Développeur', label: 'Développement', icon: Code2 },
  { id: 'Marketeur digital', label: 'Marketing', icon: TrendingUp },
  { id: 'Créateur de contenu', label: 'Contenu & Vidéo', icon: Camera },
  { id: 'Formateur', label: 'Formations', icon: BookOpen },
  { id: 'Consultant', label: 'Conseil', icon: Briefcase },
  { id: 'Community manager', label: 'Réseaux sociaux', icon: Megaphone },
  { id: 'Agence digitale', label: 'Agences', icon: Layers },
  { id: 'Freelance', label: 'Freelances', icon: Globe },
];

const FAVORITES_KEY = 'kd_saved_favorites_v1';

function readFavorites(): Set<string> {
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export const LandingPage: React.FC<LandingPageProps> = ({
  darkMode,
  onToggleTheme,
  onNavigate,
  onOpenPortfolio,
}) => {
  const { publicProfile, openAuthModal } = useAuth();
  const [creators, setCreators] = useState<PublicProfile[]>([]);
  const [products, setProducts] = useState<ProductDoc[]>([]);
  const [services, setServices] = useState<ServiceDoc[]>([]);
  const [courses, setCourses] = useState<CourseDoc[]>([]);
  const [posts, setPosts] = useState<PostDoc[]>([]);

  // Expedia/Airbnb search state
  const [searchTab, setSearchTab] = useState<SearchTab>('services');
  const [searchText, setSearchText] = useState('');
  const [searchCategory, setSearchCategory] = useState('Toutes');
  const [maxPrice, setMaxPrice] = useState('');
  const [activeStrip, setActiveStrip] = useState('Tous');
  const [heroSlide, setHeroSlide] = useState(0);
  const [favorites, setFavorites] = useState<Set<string>>(() => readFavorites());

  const heroSlides = [
    {
      src: GENERATED_ASSETS.hero,
      alt: 'Créateurs numériques et développeurs collaborant dans un studio moderne baigné de lumière dorée à Kinshasa',
      caption: 'Hub digital · Kinshasa & Diaspora',
    },
    {
      src: GENERATED_ASSETS.serviceMedia,
      alt: 'Freelances digitaux collaborant autour d’un projet de design et d’identité visuelle',
      caption: 'Services & Freelances vérifiés',
    },
    {
      src: GENERATED_ASSETS.courseDev,
      alt: 'Formatrice enregistrant un cours en ligne dans un studio lumineux',
      caption: 'Formations & certificats officiels',
    },
    {
      src: GENERATED_ASSETS.productDesign,
      alt: 'Produits numériques, guides et maquettes design présentés sur une surface claire',
      caption: 'Produits numériques prêts à vendre',
    },
  ];

  useEffect(() => {
    const timer = window.setInterval(() => {
      setHeroSlide((prev) => (prev + 1) % heroSlides.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [heroSlides.length]);

  useEffect(() => {
    let active = true;
    async function loadPublicCatalog() {
      try {
        const [cSnap, pSnap, sSnap, crSnap, poSnap] = await Promise.all([
          getDocs(query(collection(db, 'publicProfiles'), where('suspended', '==', false), limit(8))),
          getDocs(query(collection(db, 'products'), where('active', '==', true), limit(8))),
          getDocs(query(collection(db, 'services'), where('active', '==', true), limit(8))),
          getDocs(query(collection(db, 'courses'), where('active', '==', true), limit(8))),
          getDocs(query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(3))),
        ]);
        if (!active) return;
        setCreators(cSnap.docs.map((d) => d.data() as PublicProfile));
        setProducts(pSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProductDoc, 'id'>) })));
        setServices(sSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ServiceDoc, 'id'>) })));
        setCourses(crSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourseDoc, 'id'>) })));
        setPosts(poSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PostDoc, 'id'>) })));
      } catch {
        // Empty database on initial load
      }
    }
    void loadPublicCatalog();
    return () => {
      active = false;
    };
  }, []);

  const toggleFavorite = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  };

  const handlePrimaryCta = () => {
    if (publicProfile) onNavigate('dashboard');
    else openAuthModal('signup');
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedMax = maxPrice.trim() ? Number(maxPrice) : undefined;
    const intent: SearchIntent = {
      query: searchText.trim(),
      category: searchCategory,
      maxPrice: parsedMax && Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : undefined,
    };
    if (searchTab === 'products') onNavigate('products', intent);
    else if (searchTab === 'courses') onNavigate('courses', intent);
    else if (searchTab === 'talents') onNavigate('feed', intent);
    else onNavigate('services', intent);
  };

  const visibleCreators = useMemo(() => {
    if (activeStrip === 'Tous') return creators.slice(0, 4);
    const match = creators.filter((c) => c.category.toLowerCase().includes(activeStrip.toLowerCase()));
    return match.length > 0 ? match.slice(0, 4) : creators.slice(0, 4);
  }, [creators, activeStrip]);

  const visibleServices = useMemo(() => {
    if (activeStrip === 'Tous') return services.slice(0, 4);
    const m = services.filter(
      (s) =>
        s.category.toLowerCase().includes(activeStrip.toLowerCase()) ||
        s.title.toLowerCase().includes(activeStrip.toLowerCase())
    );
    return m.slice(0, 4);
  }, [services, activeStrip]);

  const visibleProducts = useMemo(() => {
    if (activeStrip === 'Tous') return products.slice(0, 4);
    const m = products.filter(
      (p) =>
        p.category.toLowerCase().includes(activeStrip.toLowerCase()) ||
        p.title.toLowerCase().includes(activeStrip.toLowerCase())
    );
    return m.slice(0, 4);
  }, [products, activeStrip]);

  const visibleCourses = useMemo(() => {
    if (activeStrip === 'Tous') return courses.slice(0, 4);
    const m = courses.filter(
      (cr) =>
        cr.category.toLowerCase().includes(activeStrip.toLowerCase()) ||
        cr.title.toLowerCase().includes(activeStrip.toLowerCase())
    );
    return m.slice(0, 4);
  }, [courses, activeStrip]);

  const searchTabs: { id: SearchTab; label: string }[] = [
    { id: 'all', label: 'Tout explorer' },
    { id: 'services', label: 'Services' },
    { id: 'products', label: 'Produits' },
    { id: 'courses', label: 'Formations' },
    { id: 'talents', label: 'Talents' },
  ];

  return (
    <div className="min-h-screen bg-white dark:bg-[#0C0E14] text-[#222222] dark:text-[#F5F5F7]">
      {/* Strictly 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-[#EBEBEB] dark:border-slate-800/80 kd-glass">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
          <a href="#top" className="whitespace-nowrap shrink-0">
            <BrandLogo />
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4A4A4A] dark:text-slate-300">
            <button
              type="button"
              onClick={() => onNavigate('feed')}
              className="hover:text-[#222222] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4"
            >
              Réseau
            </button>
            <button
              type="button"
              onClick={() => onNavigate('products')}
              className="hover:text-[#222222] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4"
            >
              Produits
            </button>
            <button
              type="button"
              onClick={() => onNavigate('courses')}
              className="hover:text-[#222222] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4"
            >
              Formations
            </button>
            <button
              type="button"
              onClick={() => onNavigate('services')}
              className="hover:text-[#222222] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4"
            >
              Services
            </button>
            <button
              type="button"
              onClick={() => onNavigate('lives')}
              className="hover:text-[#222222] dark:hover:text-white transition-colors whitespace-nowrap shrink-0 hover:underline underline-offset-4"
            >
              Directs
            </button>
          </nav>

          <button
            type="button"
            onClick={handlePrimaryCta}
            className="rounded-full kd-yellow-cta px-5 py-2.5 text-xs sm:text-sm font-bold shadow-sm transition-transform active:scale-[0.98] whitespace-nowrap shrink-0"
          >
            {publicProfile ? 'Mon espace' : 'Rejoindre'}
          </button>
        </div>
      </header>

      {/* Airbnb + Expedia Hero with Animated Ken Burns Slideshow & Clean Yellow Accents */}
      <section id="top" className="relative overflow-hidden bg-[#191E3B]">
        <div className="absolute inset-0">
          {heroSlides.map((slide, idx) => (
            <img
              key={slide.src}
              src={slide.src}
              alt={slide.alt}
              referrerPolicy="no-referrer"
              className={`absolute inset-0 h-full w-full object-cover kd-ken-burns transition-opacity duration-1000 ${
                idx === heroSlide ? 'opacity-100' : 'opacity-0'
              }`}
            />
          ))}
          <div className="absolute inset-0 bg-gradient-to-b from-[#141933]/80 via-[#191E3B]/58 to-[#141933]/85" />
        </div>

        <div className="relative mx-auto max-w-7xl px-6 py-14 sm:py-18 lg:py-22">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7">
              <p className="text-sm font-semibold text-[#FFD43B]">
                {heroSlides[heroSlide].caption}
              </p>
              <h1
                className="mt-3 font-display font-bold tracking-tight text-white leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 4.3vw, 3.6rem)', textWrap: 'balance' }}
              >
                Trouvez le bon talent, produit ou cours pour accélérer vos projets.
              </h1>
              <p className="mt-4 text-base sm:text-lg text-white/88 max-w-2xl leading-relaxed">
                Le digital africain, vos talents, vos opportunités — avec paiements Mobile Money vérifiés
                et livraison numérique protégée.
              </p>

              {/* Slide switch controls */}
              <div className="mt-6 flex items-center gap-2">
                {heroSlides.map((s, idx) => (
                  <button
                    key={s.caption}
                    type="button"
                    onClick={() => setHeroSlide(idx)}
                    aria-label={`Afficher : ${s.caption}`}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      idx === heroSlide ? 'w-10 bg-[#FFC400]' : 'w-4 bg-white/40 hover:bg-white/70'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Subtle Animated Floating Preview Stack (Desktop) */}
            <div className="hidden lg:grid lg:col-span-5 grid-cols-2 gap-4 items-center">
              <button
                type="button"
                onClick={() => onNavigate('products')}
                className="kd-float-slow kd-image-shine rounded-2xl overflow-hidden border-2 border-[#FFC400]/70 shadow-2xl aspect-[4/3] bg-white"
              >
                <img
                  src={GENERATED_ASSETS.productDesign}
                  alt="Produits numériques"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('services')}
                className="kd-float-delayed kd-image-shine rounded-2xl overflow-hidden border-2 border-white/50 shadow-2xl aspect-[4/3] mt-8 bg-white"
              >
                <img
                  src={GENERATED_ASSETS.serviceMedia}
                  alt="Services freelances"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('courses')}
                className="col-span-2 kd-float-slow kd-image-shine rounded-2xl overflow-hidden border-2 border-[#FFC400]/60 shadow-2xl aspect-[16/7] bg-white"
              >
                <img
                  src={GENERATED_ASSETS.courseDev}
                  alt="Formations en ligne"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </button>
            </div>
          </div>

          {/* Expedia-style Tabbed Card + Airbnb Segmented Search Bar */}
          <form
            onSubmit={handleSearchSubmit}
            className="mt-10 rounded-3xl bg-white dark:bg-[#141722] p-4 sm:p-5 kd-search-shadow border border-white/20 dark:border-slate-700/70"
          >
            <div className="flex items-center gap-1 overflow-x-auto kd-no-scrollbar border-b border-[#EBEBEB] dark:border-slate-800 pb-3 mb-4">
              {searchTabs.map((t) => {
                const active = searchTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSearchTab(t.id)}
                    className={`relative px-4 py-2 text-sm font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'text-[#191E3B] bg-[#FFC400]'
                        : 'text-[#6A6A6A] dark:text-slate-400 hover:text-[#222222] dark:hover:text-white hover:bg-[#FFF8DC] dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-5 px-4 py-2.5 rounded-2xl border border-[#DDDDDD] dark:border-slate-700 bg-[#FFFDF4] dark:bg-[#0E111A] focus-within:border-[#FFC400] dark:focus-within:border-[#FFC400] transition-colors">
                <label htmlFor="kd-hero-search" className="block text-[11px] font-semibold text-[#191E3B] dark:text-slate-200">
                  Que recherchez-vous ?
                </label>
                <input
                  id="kd-hero-search"
                  type="search"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Logo, site web, e-book, formation..."
                  className="mt-0.5 w-full bg-transparent text-sm text-[#222222] dark:text-white placeholder:text-[#717171] dark:placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="md:col-span-3 px-4 py-2.5 rounded-2xl border border-[#DDDDDD] dark:border-slate-700 bg-[#FFFDF4] dark:bg-[#0E111A] focus-within:border-[#FFC400] dark:focus-within:border-[#FFC400] transition-colors">
                <label htmlFor="kd-hero-cat" className="block text-[11px] font-semibold text-[#191E3B] dark:text-slate-200">
                  Catégorie
                </label>
                <select
                  id="kd-hero-cat"
                  value={searchCategory}
                  onChange={(e) => setSearchCategory(e.target.value)}
                  className="mt-0.5 w-full bg-transparent text-sm text-[#222222] dark:text-white focus:outline-none"
                >
                  <option value="Toutes" className="dark:bg-[#141722]">Toutes catégories</option>
                  {PROFESSIONAL_CATEGORIES.map((c) => (
                    <option key={c} value={c} className="dark:bg-[#141722]">
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2 px-4 py-2.5 rounded-2xl border border-[#DDDDDD] dark:border-slate-700 bg-[#FFFDF4] dark:bg-[#0E111A] focus-within:border-[#FFC400] dark:focus-within:border-[#FFC400] transition-colors">
                <label htmlFor="kd-hero-budget" className="block text-[11px] font-semibold text-[#191E3B] dark:text-slate-200">
                  Budget max ($)
                </label>
                <input
                  id="kd-hero-budget"
                  type="number"
                  min="1"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="Illimité"
                  className="mt-0.5 w-full bg-transparent text-sm font-mono tabular-nums text-[#222222] dark:text-white placeholder:text-[#717171] dark:placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="md:col-span-2">
                <button
                  type="submit"
                  className="w-full h-[58px] inline-flex items-center justify-center gap-2 rounded-2xl kd-yellow-cta text-sm font-bold shadow-sm transition-transform active:scale-[0.98]"
                >
                  <Search className="h-4 w-4" />
                  <span>Rechercher</span>
                </button>
              </div>
            </div>
          </form>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 text-xs text-white/80">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span>Commission claire : 10 % par vente</span>
              <span aria-hidden="true">·</span>
              <span>M-Pesa, Orange Money, Airtel Money, Afrimoney</span>
              <span aria-hidden="true">·</span>
              <span>Visa & Mastercard</span>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Changer le thème"
              className="inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur-sm transition-colors whitespace-nowrap shrink-0"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{darkMode ? 'Mode clair' : 'Mode sombre'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Airbnb Horizontal Icon Category Scroller */}
      <div className="border-b border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#0C0E14] sticky top-[69px] z-30">
        <div className="mx-auto max-w-7xl px-6">
          <div className="flex items-center gap-7 overflow-x-auto kd-no-scrollbar py-3">
            {CATEGORY_STRIP.map((item) => {
              const Icon = item.icon;
              const active = activeStrip === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveStrip(item.id)}
                  className={`group flex flex-col items-center gap-1.5 pb-2 border-b-[3px] transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#FFC400] text-[#191E3B] dark:text-[#FFD43B]'
                      : 'border-transparent text-[#6A6A6A] dark:text-slate-400 hover:text-[#191E3B] dark:hover:text-white hover:border-[#FFC400]/50'
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.7} />
                  <span className="text-xs font-medium">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Discovery Sections (Airbnb Image-First Cards + Sunlit Yellow Wash) */}
      <div className="kd-yellow-wash">
      <main className="mx-auto max-w-7xl px-6 py-12 space-y-16">
        {/* Featured Universes (3-column Airbnb editorial cards) */}
        <section>
          <div className="flex items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="text-2xl sm:text-[26px] font-bold tracking-tight text-[#222222] dark:text-white">
                Explorer l’écosystème
              </h2>
              <p className="mt-1 text-sm text-[#6A6A6A] dark:text-slate-400">
                Trois places de marché unifiées pour apprendre, commander et vendre en confiance.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-7">
            {[
              {
                view: 'products' as AppView,
                img: GENERATED_ASSETS.productDesign,
                kicker: 'Marketplace numérique',
                title: 'Produits numériques prêts à télécharger',
                desc: 'E-books, templates Canva, fichiers ZIP, packs graphiques et ressources métier.',
                action: 'Ouvrir la boutique',
              },
              {
                view: 'courses' as AppView,
                img: GENERATED_ASSETS.courseDev,
                kicker: 'Académie en ligne',
                title: 'Formations vidéo, PDF et certificats',
                desc: 'Progressez module par module et obtenez votre attestation de réussite vérifiable.',
                action: 'Voir les formations',
              },
              {
                view: 'services' as AppView,
                img: GENERATED_ASSETS.serviceMedia,
                kicker: 'Services & Freelances',
                title: 'Prestations encadrées étape par étape',
                desc: 'Design, développement web, montage vidéo, marketing et accompagnement sur mesure.',
                action: 'Trouver un freelance',
              },
            ].map((card) => (
              <button
                key={card.title}
                type="button"
                onClick={() => onNavigate(card.view)}
                className="group text-left flex flex-col"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-[#FFF8DC] dark:bg-[#141722] kd-card-shadow kd-image-shine">
                  <img
                    src={card.img}
                    alt={card.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                </div>
                <div className="mt-3.5 space-y-1">
                  <p className="text-xs font-semibold text-[#C98E00] dark:text-[#FFC400]">
                    {card.kicker}
                  </p>
                  <h3 className="text-[17px] font-semibold text-[#191E3B] dark:text-white group-hover:text-[#D99B00] dark:group-hover:text-[#FFC400] transition-colors">
                    {card.title}
                  </h3>
                  <p className="text-sm text-[#6A6A6A] dark:text-slate-400 leading-relaxed line-clamp-2">
                    {card.desc}
                  </p>
                  <p className="pt-1 text-sm font-semibold text-[#222222] dark:text-white inline-flex items-center gap-1 underline underline-offset-4">
                    {card.action} <ArrowRight className="h-3.5 w-3.5" />
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Expedia-inspired Deep Navy Value Strip */}
        <section className="rounded-3xl kd-expedia-banner p-7 sm:p-10 text-white">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-4">
              <BrandLogo size="lg" variant="badge" tone="light" />
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ textWrap: 'balance' }}>
                Pensé pour la confiance et les revenus numériques africains
              </h2>
              <p className="text-sm text-white/80 leading-relaxed">
                Un cadre simple et transparent pour acheter sans risque et encaisser vos ventes en USD.
              </p>
              <button
                type="button"
                onClick={handlePrimaryCta}
                className="mt-2 inline-flex items-center gap-2 rounded-full kd-yellow-cta px-6 py-2.5 text-sm font-bold transition-transform active:scale-[0.98]"
              >
                <span>{publicProfile ? 'Accéder au tableau de bord' : 'Créer mon compte gratuit'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                {
                  icon: Wallet,
                  title: '90 % net vendeur',
                  body: 'Commission plateforme transparente de 10 % affichée avant chaque commande.',
                },
                {
                  icon: ShieldCheck,
                  title: 'Paiements vérifiés serveur',
                  body: 'Aucune confirmation fictive : validation par webhook signé ou administrateur.',
                },
                {
                  icon: Radio,
                  title: 'Directs WebRTC réels',
                  body: 'Diffusez vos ateliers et ventes en direct avec messagerie instantanée.',
                },
                {
                  icon: Globe,
                  title: 'Portfolio public partageable',
                  body: 'Une vitrine dédiée pour présenter vos avis clients, services et disponibilité.',
                },
              ].map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className="rounded-2xl bg-white/10 backdrop-blur-sm p-4 border border-white/15"
                  >
                    <Icon className="h-5 w-5 text-[#FFD166]" />
                    <p className="mt-2.5 text-sm font-semibold">{feat.title}</p>
                    <p className="mt-1 text-xs text-white/80 leading-relaxed">{feat.body}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Live Services Grid (Airbnb listing card format) */}
        <section>
          <div className="flex items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[#222222] dark:text-white">
                Services & freelances disponibles
              </h2>
              <p className="mt-1 text-sm text-[#6A6A6A] dark:text-slate-400">
                Prestations publiées en direct par des professionnels vérifiés.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('services')}
              className="text-sm font-semibold text-[#1668E3] dark:text-[#60A5FA] hover:underline whitespace-nowrap shrink-0"
            >
              Tout voir
            </button>
          </div>

          {visibleServices.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DDDDDD] dark:border-slate-700 bg-[#F7F7F7] dark:bg-[#141722] p-10 text-center">
              <Briefcase className="mx-auto h-7 w-7 text-[#6A6A6A] dark:text-slate-400" />
              <p className="mt-3 text-sm font-medium text-[#222222] dark:text-slate-200">
                {activeStrip === 'Tous'
                  ? 'Aucun service publié pour le moment. Soyez le premier prestataire visible ici.'
                  : `Aucun service trouvé dans « ${activeStrip} ».`}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('services')}
                className="mt-4 rounded-full kd-airbnb-cta px-5 py-2.5 text-xs font-semibold text-white"
              >
                Publier un service
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {visibleServices.map((s) => {
                const fav = favorites.has(`srv_${s.id}`);
                const avg = s.ratingCount > 0 ? (s.ratingSum / s.ratingCount).toFixed(1) : null;
                return (
                  <article
                    key={s.id}
                    onClick={() => onNavigate('services')}
                    className="group cursor-pointer flex flex-col"
                  >
                    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-[#F7F7F7] dark:bg-[#141722]">
                      <img
                        src={s.coverUrl || GENERATED_ASSETS.serviceMedia}
                        alt={s.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <button
                        type="button"
                        onClick={(e) => toggleFavorite(e, `srv_${s.id}`)}
                        aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                        className="absolute right-3 top-3 p-1.5 rounded-full bg-black/35 hover:bg-black/55 text-white transition-colors"
                      >
                        <Heart className={`h-4 w-4 ${fav ? 'fill-[#FF385C] text-[#FF385C]' : ''}`} />
                      </button>
                    </div>
                    <div className="mt-3 space-y-0.5">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-[15px] font-semibold text-[#222222] dark:text-white line-clamp-1">
                          {s.title}
                        </h3>
                        {avg ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#191E3B] dark:bg-[#1668E3] px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums shrink-0">
                            {avg}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-[#6A6A6A] dark:text-slate-400 shrink-0">
                            <Star className="h-3 w-3" /> Nouveau
                          </span>
                        )}
                      </div>
                      <p className="text-[13px] text-[#6A6A6A] dark:text-slate-400 truncate">
                        {s.providerName} · {s.category}
                      </p>
                      <p className="text-[13px] text-[#6A6A6A] dark:text-slate-400">
                        Livraison estimée : {s.deliveryDays} jour{s.deliveryDays > 1 ? 's' : ''}
                      </p>
                      <p className="pt-1 text-[15px] text-[#222222] dark:text-white">
                        <span className="font-bold font-mono tabular-nums">{formatUsd(s.priceUsd)}</span>{' '}
                        <span className="text-xs text-[#6A6A6A] dark:text-slate-400">prestation</span>
                      </p>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Live Products & Courses Split Grids */}
        <section className="space-y-14">
          <div>
            <div className="flex items-end justify-between gap-4 mb-6">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-[#222222] dark:text-white">
                  Produits numériques récents
                </h2>
                <p className="mt-1 text-sm text-[#6A6A6A] dark:text-slate-400">
                  Téléchargement sécurisé débloqué dès validation du paiement.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('products')}
                className="text-sm font-semibold text-[#1668E3] dark:text-[#60A5FA] hover:underline whitespace-nowrap shrink-0"
              >
                Tout voir
              </button>
            </div>

            {visibleProducts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#DDDDDD] dark:border-slate-700 bg-[#F7F7F7] dark:bg-[#141722] p-8 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3 text-center sm:text-left">
                  <ShoppingBag className="h-6 w-6 text-[#6A6A6A] dark:text-slate-400 shrink-0" />
                  <p className="text-sm text-[#222222] dark:text-slate-200">
                    Aucun produit numérique publié dans cette sélection.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('products')}
                  className="rounded-full border border-[#222222] dark:border-slate-600 px-5 py-2 text-xs font-semibold text-[#222222] dark:text-white hover:bg-white dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Mettre en vente
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {visibleProducts.map((p) => {
                  const fav = favorites.has(`prd_${p.id}`);
                  return (
                    <article
                      key={p.id}
                      onClick={() => onNavigate('products')}
                      className="group cursor-pointer flex flex-col"
                    >
                      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-[#F7F7F7] dark:bg-[#141722]">
                        <img
                          src={p.coverUrl || GENERATED_ASSETS.productDesign}
                          alt={p.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                        <button
                          type="button"
                          onClick={(e) => toggleFavorite(e, `prd_${p.id}`)}
                          aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                          className="absolute right-3 top-3 p-1.5 rounded-full bg-black/35 hover:bg-black/55 text-white transition-colors"
                        >
                          <Heart className={`h-4 w-4 ${fav ? 'fill-[#FF385C] text-[#FF385C]' : ''}`} />
                        </button>
                      </div>
                      <div className="mt-3 space-y-0.5">
                        <h3 className="text-[15px] font-semibold text-[#222222] dark:text-white line-clamp-1">
                          {p.title}
                        </h3>
                        <p className="text-[13px] text-[#6A6A6A] dark:text-slate-400 truncate">
                          {p.category} · {p.fileFormat}
                        </p>
                        <p className="text-[13px] text-[#6A6A6A] dark:text-slate-400 truncate">
                          Par {p.sellerName}
                        </p>
                        <p className="pt-1 text-[15px] font-bold font-mono tabular-nums text-[#222222] dark:text-white">
                          {p.priceUsd === 0 ? 'Gratuit' : formatUsd(p.priceUsd)}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-end justify-between gap-4 mb-6">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-[#222222] dark:text-white">
                  Formations en ligne
                </h2>
                <p className="mt-1 text-sm text-[#6A6A6A] dark:text-slate-400">
                  Parcours gratuits et payants avec suivi de progression et certificat.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('courses')}
                className="text-sm font-semibold text-[#1668E3] dark:text-[#60A5FA] hover:underline whitespace-nowrap shrink-0"
              >
                Tout voir
              </button>
            </div>

            {visibleCourses.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#DDDDDD] dark:border-slate-700 bg-[#F7F7F7] dark:bg-[#141722] p-8 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3 text-center sm:text-left">
                  <BookOpen className="h-6 w-6 text-[#6A6A6A] dark:text-slate-400 shrink-0" />
                  <p className="text-sm text-[#222222] dark:text-slate-200">
                    Aucune formation publiée pour le moment.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('courses')}
                  className="rounded-full border border-[#222222] dark:border-slate-600 px-5 py-2 text-xs font-semibold text-[#222222] dark:text-white hover:bg-white dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  Créer une formation
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {visibleCourses.map((cr) => {
                  const fav = favorites.has(`crs_${cr.id}`);
                  return (
                    <article
                      key={cr.id}
                      onClick={() => onNavigate('courses')}
                      className="group cursor-pointer flex flex-col"
                    >
                      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-[#F7F7F7] dark:bg-[#141722]">
                        <img
                          src={cr.coverUrl || GENERATED_ASSETS.courseDev}
                          alt={cr.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                        />
                        <button
                          type="button"
                          onClick={(e) => toggleFavorite(e, `crs_${cr.id}`)}
                          aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                          className="absolute right-3 top-3 p-1.5 rounded-full bg-black/35 hover:bg-black/55 text-white transition-colors"
                        >
                          <Heart className={`h-4 w-4 ${fav ? 'fill-[#FF385C] text-[#FF385C]' : ''}`} />
                        </button>
                      </div>
                      <div className="mt-3 space-y-0.5">
                        <h3 className="text-[15px] font-semibold text-[#222222] dark:text-white line-clamp-1">
                          {cr.title}
                        </h3>
                        <p className="text-[13px] text-[#6A6A6A] dark:text-slate-400 truncate">
                          {cr.level} · {cr.durationLabel || 'À votre rythme'}
                        </p>
                        <p className="text-[13px] text-[#6A6A6A] dark:text-slate-400 truncate">
                          {cr.instructorName} · {cr.studentsCount} apprenant{cr.studentsCount > 1 ? 's' : ''}
                        </p>
                        <p className="pt-1 text-[15px] font-bold font-mono tabular-nums text-[#222222] dark:text-white">
                          {cr.isFree ? 'Gratuit' : formatUsd(cr.priceUsd)}
                        </p>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Registered Talents (Airbnb host-style profile grid) */}
        <section>
          <div className="flex items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-[#222222] dark:text-white">
                Talents inscrits
              </h2>
              <p className="mt-1 text-sm text-[#6A6A6A] dark:text-slate-400">
                Découvrez les profils publics et portfolios actifs sur la plateforme.
              </p>
            </div>
            <button
              type="button"
              onClick={handlePrimaryCta}
              className="text-sm font-semibold text-[#1668E3] dark:text-[#60A5FA] hover:underline whitespace-nowrap shrink-0"
            >
              Créer mon portfolio
            </button>
          </div>

          {visibleCreators.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DDDDDD] dark:border-slate-700 bg-[#F7F7F7] dark:bg-[#141722] p-10 text-center">
              <Users className="mx-auto h-7 w-7 text-[#6A6A6A] dark:text-slate-400" />
              <p className="mt-3 text-sm font-medium text-[#222222] dark:text-slate-200">
                Soyez parmi les premiers créateurs à publier votre portfolio public.
              </p>
              <button
                type="button"
                onClick={handlePrimaryCta}
                className="mt-4 rounded-full kd-airbnb-cta px-5 py-2.5 text-xs font-semibold text-white"
              >
                Rejoindre KONGO DIGITAL
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {visibleCreators.map((c) => (
                <button
                  key={c.uid}
                  type="button"
                  onClick={() => onOpenPortfolio(c.username)}
                  className="text-left rounded-2xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#141722] p-5 kd-card-shadow"
                >
                  <div className="flex items-center gap-3.5">
                    {c.photoUrl ? (
                      <img
                        src={c.photoUrl}
                        alt={c.displayName}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 rounded-full object-cover shrink-0"
                      />
                    ) : (
                      <div className="h-12 w-12 rounded-full bg-[#191E3B] dark:bg-[#FF385C]/20 text-white dark:text-[#FF5A78] flex items-center justify-center font-bold shrink-0">
                        {c.displayName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#222222] dark:text-white truncate">
                        {c.displayName}
                      </p>
                      <p className="text-xs text-[#6A6A6A] dark:text-slate-400 truncate">
                        {c.category}
                      </p>
                      <p className="text-[11px] text-[#6A6A6A] dark:text-slate-500 truncate">
                        {c.city}, {c.country}{c.verified ? ' · Vérifié' : ''}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs text-[#4A4A4A] dark:text-slate-300 line-clamp-2 leading-relaxed">
                    {c.bio || `Portfolio public : /profil/${c.username}`}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Latest Community Posts */}
        {posts.length > 0 && (
          <section>
            <div className="flex items-end justify-between gap-4 mb-6">
              <h2 className="text-2xl font-bold tracking-tight text-[#222222] dark:text-white">
                Dernières publications du réseau
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('feed')}
                className="text-sm font-semibold text-[#1668E3] dark:text-[#60A5FA] hover:underline"
              >
                Ouvrir le fil
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {posts.map((post) => (
                <article
                  key={post.id}
                  onClick={() => onNavigate('feed')}
                  className="cursor-pointer rounded-2xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#141722] p-5 kd-card-shadow"
                >
                  <p className="text-sm font-semibold text-[#222222] dark:text-white">{post.authorName}</p>
                  <p className="text-xs text-[#6A6A6A] dark:text-slate-400">{post.authorCategory}</p>
                  <p className="mt-3 text-sm text-[#4A4A4A] dark:text-slate-300 line-clamp-4 leading-relaxed">
                    {post.content}
                  </p>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
      </div>

      {/* Airbnb/Expedia Warm Neutral Footer */}
      <footer className="border-t border-[#EBEBEB] dark:border-slate-800 bg-[#FFFDF4] dark:bg-[#090B10]">
        <div className="mx-auto max-w-7xl px-6 py-12">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-8 border-b border-[#DDDDDD] dark:border-slate-800 pb-8">
            <div>
              <BrandLogo size="lg" />
              <p className="mt-2.5 text-sm text-[#6A6A6A] dark:text-slate-400">
                Le digital africain, vos talents, vos opportunités.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-6 text-sm text-[#4A4A4A] dark:text-slate-300">
              <button type="button" onClick={() => onNavigate('feed')} className="hover:text-[#FF385C] transition-colors">
                Réseau
              </button>
              <button type="button" onClick={() => onNavigate('products')} className="hover:text-[#FF385C] transition-colors">
                Produits
              </button>
              <button type="button" onClick={() => onNavigate('courses')} className="hover:text-[#FF385C] transition-colors">
                Formations
              </button>
              <button type="button" onClick={() => onNavigate('services')} className="hover:text-[#FF385C] transition-colors">
                Services
              </button>
              <button type="button" onClick={() => onNavigate('plans')} className="hover:text-[#FF385C] transition-colors">
                Abonnements
              </button>
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#DDDDDD] dark:border-slate-700 bg-white dark:bg-[#141722] px-3.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                <span>{darkMode ? 'Clair' : 'Sombre'}</span>
              </button>
            </div>
          </div>
          <div className="mt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#6A6A6A] dark:text-slate-400">
            <p>© {new Date().getFullYear()} KONGO DIGITAL. Tous droits réservés.</p>
            <a
              href={WHATSAPP_LINK}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#16A34A] transition-colors"
            >
              Support WhatsApp : {WHATSAPP_NUMBER}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
