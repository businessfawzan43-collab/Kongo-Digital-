import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Briefcase,
  ExternalLink,
  Heart,
  Loader2,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  type OrderDoc,
  type ReviewDoc,
  SERVICE_CATEGORIES,
  type ServiceDoc,
} from '../../lib/types';
import {
  formatDate,
  formatUsd,
  fulfillmentStatusLabel,
  GENERATED_ASSETS,
  sanitizeUrl,
  uploadFileToServer,
} from '../../lib/utils';
import type { CheckoutItem } from '../checkout/CheckoutModal';
import { SafeImage } from '../ui/SafeImage';

interface ServicesViewProps {
  onCheckout: (item: CheckoutItem) => void;
  onContactUser: (uid: string, name: string) => void;
  onOpenPortfolio: (username: string) => void;
  initialSearch?: string;
  initialCategory?: string;
  initialMaxPrice?: number;
}

const ORDER_STEPS: OrderDoc['fulfillmentStatus'][] = [
  'received',
  'in_progress',
  'awaiting_delivery',
  'delivered',
  'completed',
];

const FAVORITES_KEY = 'kd_saved_favorites_v1';

export const ServicesView: React.FC<ServicesViewProps> = ({
  onCheckout,
  onContactUser,
  onOpenPortfolio,
  initialSearch,
  initialCategory,
  initialMaxPrice,
}) => {
  const { publicProfile, isAdmin, openAuthModal } = useAuth();
  const [services, setServices] = useState<ServiceDoc[]>([]);
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [tab, setTab] = useState<'marketplace' | 'orders'>('marketplace');
  const [catFilter, setCatFilter] = useState(
    initialCategory && (SERVICE_CATEGORIES as readonly string[]).includes(initialCategory)
      ? initialCategory
      : 'Toutes'
  );
  const [searchQuery, setSearchQuery] = useState(initialSearch || '');
  const [maxPriceFilter, setMaxPriceFilter] = useState(initialMaxPrice ? String(initialMaxPrice) : '');
  const [sortBy, setSortBy] = useState<'recent' | 'price_asc' | 'rating_desc'>('recent');
  const [favorites, setFavorites] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem(FAVORITES_KEY);
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  });
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [editingService, setEditingService] = useState<ServiceDoc | null>(null);

  // Create / Edit form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>(SERVICE_CATEGORIES[0]);
  const [priceUsd, setPriceUsd] = useState('80');
  const [deliveryDays, setDeliveryDays] = useState('5');
  const [portfolioUrl, setPortfolioUrl] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Detail & Reviews
  const [selectedService, setSelectedService] = useState<ServiceDoc | null>(null);
  const [reviews, setReviews] = useState<ReviewDoc[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Review modal
  const [reviewService, setReviewService] = useState<ServiceDoc | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');

  const showToast = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 3200);
  };

  const loadData = async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'services'), where('active', '==', true), limit(60))
      );
      setServices(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ServiceDoc, 'id'>) })));

      if (publicProfile) {
        const [bSnap, sSnap] = await Promise.all([
          getDocs(query(collection(db, 'orders'), where('buyerId', '==', publicProfile.uid), limit(50))),
          getDocs(query(collection(db, 'orders'), where('sellerId', '==', publicProfile.uid), limit(50))),
        ]);
        const merged = new Map<string, OrderDoc>();
        for (const d of [...bSnap.docs, ...sSnap.docs]) {
          const item = { id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) };
          if (item.itemType === 'service') merged.set(item.id, item);
        }
        setOrders(Array.from(merged.values()));
      }
    } catch (err) {
      console.error('Services load error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [publicProfile]);

  const openServiceDetail = async (s: ServiceDoc) => {
    setSelectedService(s);
    setConfirmDeleteId(null);
    setLoadingReviews(true);
    try {
      const rSnap = await getDocs(
        query(collection(db, 'services', s.id, 'reviews'), orderBy('createdAt', 'desc'), limit(40))
      );
      setReviews(rSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReviewDoc, 'id'>) })));
    } catch (err) {
      console.error('Reviews load error:', err);
      setReviews([]);
    } finally {
      setLoadingReviews(false);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setFormError(null);
    try {
      const up = await uploadFileToServer(file);
      setCoverUrl(up.url);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erreur lors de l’import de l’image.');
    } finally {
      setUploading(false);
    }
  };

  const openCreateService = () => {
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    setEditingService(null);
    setTitle('');
    setDescription('');
    setCategory(SERVICE_CATEGORIES[0]);
    setPriceUsd('80');
    setDeliveryDays('5');
    setPortfolioUrl('');
    setCoverUrl('');
    setFormError(null);
    setShowCreate(true);
  };

  const openEditService = (s: ServiceDoc) => {
    setSelectedService(null);
    setConfirmDeleteId(null);
    setEditingService(s);
    setTitle(s.title);
    setDescription(s.description);
    setCategory(s.category || SERVICE_CATEGORIES[0]);
    setPriceUsd(String(s.priceUsd));
    setDeliveryDays(String(s.deliveryDays || 3));
    setPortfolioUrl(s.portfolioUrl || '');
    setCoverUrl(s.coverUrl || '');
    setFormError(null);
    setShowCreate(true);
  };

  const handleSaveService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      const cleanTitle = title.trim();
      const cleanDesc = description.trim();
      const cleanPrice = Math.max(0, Number(priceUsd) || 0);
      const cleanDays = Math.max(1, Number(deliveryDays) || 3);
      const cleanCover = sanitizeUrl(coverUrl);
      const cleanPortfolio = sanitizeUrl(portfolioUrl);

      if (editingService) {
        await updateDoc(doc(db, 'services', editingService.id), {
          title: cleanTitle,
          description: cleanDesc,
          category,
          priceUsd: cleanPrice,
          deliveryDays: cleanDays,
          coverUrl: cleanCover,
          portfolioUrl: cleanPortfolio,
          active: editingService.active,
          updatedAt: serverTimestamp(),
        });
        showToast('Service modifié avec succès.');
      } else {
        await addDoc(collection(db, 'services'), {
          providerId: publicProfile.uid,
          providerName: publicProfile.displayName,
          providerUsername: publicProfile.username,
          title: cleanTitle,
          description: cleanDesc,
          category,
          priceUsd: cleanPrice,
          deliveryDays: cleanDays,
          coverUrl: cleanCover,
          portfolioUrl: cleanPortfolio,
          ratingSum: 0,
          ratingCount: 0,
          ordersCount: 0,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast('Service publié avec succès.');
      }

      setShowCreate(false);
      setEditingService(null);
      setTitle('');
      setDescription('');
      setCoverUrl('');
      setPortfolioUrl('');
      await loadData();
    } catch (err) {
      setFormError(
        err instanceof Error && err.message.includes('permission')
          ? 'Accès refusé. Vérifiez que votre e-mail est bien vérifié.'
          : 'Impossible d’enregistrer le service. Veuillez réessayer.'
      );
      handleFirestoreError(err, editingService ? OperationType.UPDATE : OperationType.CREATE, 'services');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteService = async (serviceId: string) => {
    try {
      await deleteDoc(doc(db, 'services', serviceId));
      setServices((prev) => prev.filter((item) => item.id !== serviceId));
      setSelectedService(null);
      setConfirmDeleteId(null);
      showToast('Service supprimé.');
    } catch (err) {
      console.error('Delete service error:', err);
      showToast('Impossible de supprimer ce service.');
    }
  };

  const advanceOrderStatus = async (order: OrderDoc, nextStatus: OrderDoc['fulfillmentStatus']) => {
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        fulfillmentStatus: nextStatus,
        updatedAt: serverTimestamp(),
      });
      showToast(`Statut mis à jour : ${fulfillmentStatusLabel(nextStatus)}`);
      await loadData();
    } catch (err) {
      console.error('Status update error:', err);
    }
  };

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    if (!reviewService) return;
    try {
      await addDoc(collection(db, 'services', reviewService.id, 'reviews'), {
        authorId: publicProfile.uid,
        authorName: publicProfile.displayName,
        rating,
        comment: comment.trim(),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'services', reviewService.id), {
        ratingSum: increment(rating),
        ratingCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      const updatedTarget = reviewService;
      setReviewService(null);
      setComment('');
      setRating(5);
      showToast('Avis publié, merci pour votre retour.');
      await loadData();
      if (selectedService?.id === updatedTarget.id) {
        await openServiceDetail({
          ...updatedTarget,
          ratingSum: updatedTarget.ratingSum + rating,
          ratingCount: updatedTarget.ratingCount + 1,
        });
      }
    } catch (err) {
      console.error('Review error:', err);
    }
  };

  const toggleFavorite = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const key = `srv_${id}`;
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const maxP = maxPriceFilter.trim() ? Number(maxPriceFilter) : undefined;
    const base = services.filter((s) => {
      if (catFilter !== 'Toutes' && s.category !== catFilter) return false;
      if (maxP && Number.isFinite(maxP) && s.priceUsd > maxP) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.providerName.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
      );
    });
    if (sortBy === 'price_asc') return [...base].sort((a, b) => a.priceUsd - b.priceUsd);
    if (sortBy === 'rating_desc') {
      return [...base].sort((a, b) => {
        const ra = a.ratingCount > 0 ? a.ratingSum / a.ratingCount : 0;
        const rb = b.ratingCount > 0 ? b.ratingSum / b.ratingCount : 0;
        return rb - ra;
      });
    }
    return base;
  }, [services, catFilter, searchQuery, maxPriceFilter, sortBy]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Marketplace des services et freelances
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Commandez une prestation professionnelle avec suivi de statut et évaluation vérifiée.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateService}
          className="inline-flex items-center gap-2 rounded-full kd-yellow-cta px-5 py-2.5 text-xs font-bold whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Publier un service
        </button>
      </div>

      {feedback && (
        <div className="rounded-2xl border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 rounded-full bg-white dark:bg-[#141722] border border-[#EBEBEB] dark:border-slate-800 p-1">
          <button
            type="button"
            onClick={() => setTab('marketplace')}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'marketplace'
                ? 'bg-[#191E3B] dark:bg-white text-white dark:text-[#191E3B]'
                : 'text-[#6A6A6A] dark:text-slate-400'
            }`}
          >
            Prestations
          </button>
          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'orders'
                ? 'bg-[#191E3B] dark:bg-white text-white dark:text-[#191E3B]'
                : 'text-[#6A6A6A] dark:text-slate-400'
            }`}
          >
            Suivi des commandes ({orders.length})
          </button>
        </div>

        {tab === 'marketplace' && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#6A6A6A]" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher un service..."
                className="w-full rounded-full border border-[#DDDDDD] dark:border-slate-700 bg-white dark:bg-[#141722] pl-9 pr-4 py-2 text-xs kd-search-shadow focus:outline-none"
              />
            </div>
            <input
              type="number"
              min="1"
              value={maxPriceFilter}
              onChange={(e) => setMaxPriceFilter(e.target.value)}
              placeholder="Max $"
              className="w-24 rounded-full border border-[#DDDDDD] dark:border-slate-700 bg-white dark:bg-[#141722] px-3 py-2 text-xs font-mono focus:outline-none"
            />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'recent' | 'price_asc' | 'rating_desc')}
              className="rounded-full border border-[#DDDDDD] dark:border-slate-700 bg-white dark:bg-[#141722] px-3.5 py-2 text-xs focus:outline-none"
            >
              <option value="recent">Plus récents</option>
              <option value="price_asc">Prix croissant</option>
              <option value="rating_desc">Mieux notés</option>
            </select>
          </div>
        )}
      </div>

      {tab === 'marketplace' && (
        <div className="flex items-center gap-6 overflow-x-auto kd-no-scrollbar border-b border-[#EBEBEB] dark:border-slate-800">
          {['Toutes', ...SERVICE_CATEGORIES].map((cat) => {
            const active = catFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCatFilter(cat)}
                className={`pb-2.5 text-xs font-semibold border-b-[3px] transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#FFC400] text-[#191E3B] dark:text-[#FFD43B]'
                    : 'border-transparent text-[#6A6A6A] dark:text-slate-400 hover:text-[#191E3B] dark:hover:text-white'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      )}

      {tab === 'orders' ? (
        <div className="space-y-3">
          {orders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
              Aucune commande de service pour le moment.
            </div>
          ) : (
            orders.map((o) => {
              const isSeller = publicProfile?.uid === o.sellerId;
              const isBuyer = publicProfile?.uid === o.buyerId;
              return (
                <div
                  key={o.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">{o.itemTitle}</p>
                      <p className="text-xs text-slate-500">
                        Client : {o.buyerName} · Prestataire : {o.sellerName} · Statut :{' '}
                        <span className="font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                          {fulfillmentStatusLabel(o.fulfillmentStatus)}
                        </span>
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold tabular-nums">{formatUsd(o.amountUsd)}</span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {ORDER_STEPS.map((st) => {
                      const active = o.fulfillmentStatus === st;
                      const canSet =
                        (isSeller && st !== 'completed' && o.fulfillmentStatus !== 'completed') ||
                        (isBuyer && st === 'completed' && o.fulfillmentStatus === 'delivered');
                      return (
                        <button
                          key={st}
                          type="button"
                          disabled={!canSet || active}
                          onClick={() => advanceOrderStatus(o, st)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? 'bg-[#2563EB] text-white'
                              : canSet
                              ? 'border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                              : 'border border-slate-200 dark:border-slate-800 text-slate-400 cursor-default'
                          }`}
                        >
                          {fulfillmentStatusLabel(st)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-72 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center">
          <Briefcase className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
            Aucun service publié pour le moment.
          </p>
          <button
            type="button"
            onClick={openCreateService}
            className="mt-4 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
          >
            Proposer mon service
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
          {filtered.map((s) => {
            const fav = favorites.has(`srv_${s.id}`);
            const avg = s.ratingCount > 0 ? (s.ratingSum / s.ratingCount).toFixed(1) : null;
            const canManage = Boolean(publicProfile && (publicProfile.uid === s.providerId || isAdmin));
            return (
              <article
                key={s.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#141722] kd-card-shadow"
              >
                <div className="relative aspect-[4/3] overflow-hidden bg-[#FFF8DC] dark:bg-slate-900 kd-image-shine">
                  <button
                    type="button"
                    onClick={() => openServiceDetail(s)}
                    className="h-full w-full block text-left"
                  >
                    <SafeImage
                      src={s.coverUrl}
                      fallbackSrc={GENERATED_ASSETS.serviceMedia}
                      alt={s.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => toggleFavorite(e, s.id)}
                    aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                    className="absolute right-3 top-3 p-1.5 rounded-full bg-black/35 hover:bg-black/55 text-white transition-colors"
                  >
                    <Heart className={`h-4 w-4 ${fav ? 'fill-[#FF385C] text-[#FF385C]' : ''}`} />
                  </button>
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#6A6A6A] dark:text-slate-400 truncate">{s.category}</span>
                    {avg ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#191E3B] dark:bg-[#1668E3] px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums shrink-0">
                        {avg} ({s.ratingCount})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#6A6A6A] dark:text-slate-400 shrink-0">
                        <Star className="h-3 w-3" /> Nouveau
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => openServiceDetail(s)}
                    className="mt-1.5 text-left text-[16px] font-semibold text-[#222222] dark:text-white line-clamp-1 hover:text-[#FF385C] dark:hover:text-[#FF5A78]"
                  >
                    {s.title}
                  </button>
                  <p className="mt-1 text-sm text-[#6A6A6A] dark:text-slate-400 line-clamp-2 flex-1">
                    {s.description}
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenPortfolio(s.providerUsername)}
                    className="mt-3 text-left text-xs font-medium text-[#1668E3] dark:text-[#60A5FA] hover:underline"
                  >
                    {s.providerName} · Délai : {s.deliveryDays} j
                  </button>

                  {canManage && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FFFDF4] dark:bg-slate-900/70 border border-[#EBEBEB] dark:border-slate-800 px-3 py-2">
                      {confirmDeleteId === s.id ? (
                        <div className="flex items-center gap-2 w-full justify-between">
                          <span className="text-[11px] font-medium text-red-600 dark:text-red-400">Supprimer ?</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteService(s.id)}
                              className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px]"
                            >
                              Annuler
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditService(s)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#191E3B] dark:text-[#FFD43B] hover:underline"
                          >
                            <Pencil className="h-3.5 w-3.5" /> Modifier
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(s.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 hover:underline"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Supprimer
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  <div className="mt-4 flex items-center justify-between border-t border-[#EBEBEB] dark:border-slate-800 pt-3.5 gap-2">
                    <span className="font-mono text-base font-bold tabular-nums text-[#222222] dark:text-white">
                      {formatUsd(s.priceUsd)}
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => (publicProfile ? setReviewService(s) : openAuthModal('signin'))}
                        aria-label="Évaluer"
                        className="rounded-full border border-[#DDDDDD] dark:border-slate-700 p-2 text-[#4A4A4A] dark:text-slate-300 hover:bg-[#F7F7F7] dark:hover:bg-slate-800"
                      >
                        <Star className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onContactUser(s.providerId, s.providerName)}
                        aria-label="Contacter le prestataire"
                        className="rounded-full border border-[#DDDDDD] dark:border-slate-700 p-2 text-[#4A4A4A] dark:text-slate-300 hover:bg-[#F7F7F7] dark:hover:bg-slate-800"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onCheckout({
                            itemType: 'service',
                            itemId: s.id,
                            itemTitle: s.title,
                            sellerId: s.providerId,
                            sellerName: s.providerName,
                            amountUsd: s.priceUsd,
                          })
                        }
                        className="rounded-full kd-airbnb-cta px-4 py-2 text-xs font-semibold text-white"
                      >
                        Commander
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Service Detail Modal */}
      {selectedService && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="relative w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] overflow-hidden my-8">
            <button
              type="button"
              onClick={() => setSelectedService(null)}
              className="absolute right-4 top-4 z-10 rounded-lg bg-black/60 p-2 text-white hover:bg-black/80"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="aspect-[16/7] bg-slate-900 overflow-hidden">
              <SafeImage
                src={selectedService.coverUrl}
                fallbackSrc={GENERATED_ASSETS.serviceMedia}
                alt={selectedService.title}
                className="h-full w-full object-cover"
              />
            </div>

            <div className="p-6 space-y-5 max-h-[65vh] overflow-y-auto kd-scrollbar">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-medium text-[#D4AF37]">
                    {selectedService.category} · Délai : {selectedService.deliveryDays} jour(s)
                  </p>
                  <h2 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                    {selectedService.title}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedService(null);
                      onOpenPortfolio(selectedService.providerUsername);
                    }}
                    className="mt-1 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                  >
                    Prestataire : {selectedService.providerName}
                  </button>
                </div>
                <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatUsd(selectedService.priceUsd)}
                </span>
              </div>

              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                {selectedService.description}
              </p>

              {selectedService.portfolioUrl && sanitizeUrl(selectedService.portfolioUrl) && (
                <a
                  href={sanitizeUrl(selectedService.portfolioUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Voir les références / portfolio externe
                </a>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-y border-slate-200 dark:border-slate-800 py-4">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedService(null);
                      onCheckout({
                        itemType: 'service',
                        itemId: selectedService.id,
                        itemTitle: selectedService.title,
                        sellerId: selectedService.providerId,
                        sellerName: selectedService.providerName,
                        amountUsd: selectedService.priceUsd,
                      });
                    }}
                    className="rounded-xl bg-[#2563EB] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                  >
                    Commander ce service
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedService(null);
                      onContactUser(selectedService.providerId, selectedService.providerName);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Contacter
                  </button>
                  <button
                    type="button"
                    onClick={() => (publicProfile ? setReviewService(selectedService) : openAuthModal('signin'))}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Star className="h-3.5 w-3.5 text-[#D4AF37]" /> Laisser un avis
                  </button>
                </div>

                {(publicProfile?.uid === selectedService.providerId || isAdmin) && (
                  confirmDeleteId === selectedService.id ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleDeleteService(selectedService.id)}
                        className="rounded-xl bg-red-600 px-3 py-2 text-xs font-semibold text-white"
                      >
                        Confirmer
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs"
                      >
                        Annuler
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => openEditService(selectedService)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#191E3B] dark:text-[#FFD43B] hover:underline"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Modifier
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedService.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Supprimer
                      </button>
                    </div>
                  )
                )}
              </div>

              <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  Avis clients ({selectedService.ratingCount})
                  {selectedService.ratingCount > 0 && (
                    <span className="font-mono text-xs text-[#D4AF37] inline-flex items-center gap-1">
                      <Star className="h-3.5 w-3.5 fill-current" />
                      {(selectedService.ratingSum / selectedService.ratingCount).toFixed(1)} / 5
                    </span>
                  )}
                </h3>
                {loadingReviews ? (
                  <p className="text-xs text-slate-500">Chargement des avis...</p>
                ) : reviews.length === 0 ? (
                  <p className="text-xs text-slate-500">Aucun avis publié pour cette prestation.</p>
                ) : (
                  <div className="space-y-3">
                    {reviews.map((r) => (
                      <div key={r.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900 dark:text-white">{r.authorName}</span>
                          <span className="inline-flex items-center gap-1 font-mono text-[#D4AF37]">
                            <Star className="h-3 w-3 fill-current" /> {r.rating}/5 · {formatDate(r.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{r.comment}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Service Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveService}
            className="relative w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 space-y-4 my-8"
          >
            <button
              type="button"
              onClick={() => {
                setShowCreate(false);
                setEditingService(null);
              }}
              className="absolute right-4 top-4 p-2 text-slate-500 hover:text-slate-800 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {editingService ? 'Modifier le service' : 'Publier une prestation'}
            </h2>
            {formError && <p className="text-xs text-red-500">{formError}</p>}
            <input required minLength={3} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre du service" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm" />
            <textarea required minLength={10} maxLength={2500} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Détail de la prestation et livrables..." className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm resize-none" />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141722] px-3 py-2 text-xs">
                {SERVICE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <input type="number" min="0" step="1" required value={priceUsd} onChange={(e) => setPriceUsd(e.target.value)} placeholder="Prix USD" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm font-mono" />
              <input type="number" min="1" required value={deliveryDays} onChange={(e) => setDeliveryDays(e.target.value)} placeholder="Délai (jours)" className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm font-mono" />
            </div>
            <input type="url" value={portfolioUrl} onChange={(e) => setPortfolioUrl(e.target.value)} placeholder="Lien portfolio (optionnel)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm" />
            <div className="space-y-2">
              {coverUrl && (
                <div className="relative aspect-[16/7] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
                  <SafeImage src={coverUrl} fallbackSrc={GENERATED_ASSETS.serviceMedia} alt="Aperçu" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setCoverUrl('')}
                    className="absolute right-2 top-2 rounded-lg bg-black/70 px-2.5 py-1 text-[11px] text-white"
                  >
                    Retirer
                  </button>
                </div>
              )}
              <label className="cursor-pointer flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-800">
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                <span>{coverUrl ? 'Changer l’image de présentation' : 'Importer une image de présentation'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleCoverUpload} className="hidden" />
              </label>
              <input type="url" value={coverUrl} onChange={(e) => setCoverUrl(e.target.value)} placeholder="Ou coller l’URL https:// d’une image" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-xs" />
            </div>
            <button type="submit" disabled={submitting || uploading} className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] py-3 text-sm font-semibold text-white disabled:opacity-60">
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {editingService ? 'Enregistrer les modifications' : 'Publier le service'}
            </button>
          </form>
        </div>
      )}

      {/* Review Modal */}
      {reviewService && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <form
            onSubmit={submitReview}
            className="relative w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 space-y-4"
          >
            <button type="button" onClick={() => setReviewService(null)} className="absolute right-4 top-4 p-2 text-slate-500">
              <X className="h-5 w-5" />
            </button>
            <h3 className="text-lg font-bold">Évaluer : {reviewService.title}</h3>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" onClick={() => setRating(n)} className="p-1">
                  <Star className={`h-6 w-6 ${n <= rating ? 'text-[#D4AF37] fill-[#D4AF37]' : 'text-slate-400'}`} />
                </button>
              ))}
            </div>
            <textarea required rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Votre retour d'expérience..." className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <button type="submit" className="w-full rounded-xl bg-[#2563EB] py-2.5 text-sm font-semibold text-white">Publier l’avis</button>
          </form>
        </div>
      )}
    </div>
  );
};
