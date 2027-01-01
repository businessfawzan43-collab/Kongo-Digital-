import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Download,
  Heart,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  type OrderDoc,
  PRODUCT_CATEGORIES,
  type ProductDoc,
} from '../../lib/types';
import {
  computeCommission,
  formatDate,
  formatUsd,
  GENERATED_ASSETS,
  paymentStatusLabel,
  sanitizeUrl,
  uploadDeliverableToServer,
  uploadFileToServer,
} from '../../lib/utils';
import type { CheckoutItem } from '../checkout/CheckoutModal';
import { SafeImage } from '../ui/SafeImage';

interface ProductsViewProps {
  onCheckout: (item: CheckoutItem) => void;
  initialSearch?: string;
  initialCategory?: string;
  initialMaxPrice?: number;
}

const FAVORITES_KEY = 'kd_saved_favorites_v1';

export const ProductsView: React.FC<ProductsViewProps> = ({
  onCheckout,
  initialSearch,
  initialCategory,
  initialMaxPrice,
}) => {
  const { publicProfile, isAdmin, openAuthModal } = useAuth();
  const [products, setProducts] = useState<ProductDoc[]>([]);
  const [myPurchases, setMyPurchases] = useState<OrderDoc[]>([]);
  const [tab, setTab] = useState<'catalog' | 'purchases' | 'seller'>('catalog');
  const [categoryFilter, setCategoryFilter] = useState<string>(
    initialCategory && (PRODUCT_CATEGORIES as readonly string[]).includes(initialCategory)
      ? initialCategory
      : 'Toutes'
  );
  const [searchQuery, setSearchQuery] = useState(initialSearch || '');
  const [maxPriceFilter, setMaxPriceFilter] = useState(initialMaxPrice ? String(initialMaxPrice) : '');
  const [sortBy, setSortBy] = useState<'recent' | 'price_asc' | 'price_desc'>('recent');
  const [favorites, setFavorites] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem(FAVORITES_KEY);
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  });
  const [cart, setCart] = useState<ProductDoc[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductDoc | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [detailProduct, setDetailProduct] = useState<ProductDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  // Create / Edit form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>(PRODUCT_CATEGORIES[0]);
  const [priceUsd, setPriceUsd] = useState('15');
  const [fileFormat, setFileFormat] = useState('PDF');
  const [coverUrl, setCoverUrl] = useState('');
  const [deliverableMeta, setDeliverableMeta] = useState<{
    storedName: string;
    originalName: string;
    sizeBytes: number;
    mimeType: string;
  } | null>(null);
  const [hasStockLimit, setHasStockLimit] = useState(false);
  const [stock, setStock] = useState('100');
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'products'), where('active', '==', true), limit(50))
      );
      setProducts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProductDoc, 'id'>) })));

      if (publicProfile) {
        const orderSnap = await getDocs(
          query(collection(db, 'orders'), where('buyerId', '==', publicProfile.uid), limit(50))
        );
        setMyPurchases(
          orderSnap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) }))
            .filter((o) => o.itemType === 'product')
        );
      }
    } catch (err) {
      console.error('Products load error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [publicProfile]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3500);
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const up = await uploadFileToServer(file);
      setCoverUrl(up.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur d’import image.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeliverableUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const up = await uploadDeliverableToServer(file);
      setDeliverableMeta(up);
      const ext = up.originalName.split('.').pop()?.toUpperCase();
      if (ext) setFileFormat(ext.slice(0, 12));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur d’import du fichier (PDF/ZIP/Image).');
    } finally {
      setUploading(false);
    }
  };

  const openCreateProduct = () => {
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    setEditingProduct(null);
    setTitle('');
    setDescription('');
    setCategory(PRODUCT_CATEGORIES[0]);
    setPriceUsd('15');
    setFileFormat('PDF');
    setCoverUrl('');
    setDeliverableMeta(null);
    setHasStockLimit(false);
    setStock('100');
    setError(null);
    setShowCreate(true);
  };

  const openEditProduct = (p: ProductDoc) => {
    setDetailProduct(null);
    setConfirmDeleteId(null);
    setEditingProduct(p);
    setTitle(p.title);
    setDescription(p.description);
    setCategory(p.category || PRODUCT_CATEGORIES[0]);
    setPriceUsd(String(p.priceUsd));
    setFileFormat(p.fileFormat || 'PDF');
    setCoverUrl(p.coverUrl || '');
    setDeliverableMeta(null);
    setHasStockLimit(Boolean(p.hasStockLimit));
    setStock(String(p.hasStockLimit ? p.stock : 100));
    setError(null);
    setShowCreate(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    const price = Number(priceUsd);
    if (!Number.isFinite(price) || price < 0) {
      setError('Indiquez un prix valide en USD.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const cleanTitle = title.trim();
      const cleanDesc = description.trim();
      const cleanPrice = Math.round(price * 100) / 100;
      const cleanCover = sanitizeUrl(coverUrl);
      const cleanFormat = fileFormat.trim() || 'PDF';
      const cleanStock = hasStockLimit ? Math.max(0, Number(stock) || 0) : 99999;

      if (editingProduct) {
        const cleanSizeLabel = deliverableMeta
          ? `${(deliverableMeta.sizeBytes / 1024).toFixed(0)} Ko`
          : editingProduct.fileSizeLabel || 'Numérique';
        const cleanDeliveryName = deliverableMeta
          ? deliverableMeta.originalName
          : editingProduct.deliveryFileName || `${cleanTitle.slice(0, 40)}.${cleanFormat.toLowerCase()}`;

        await updateDoc(doc(db, 'products', editingProduct.id), {
          title: cleanTitle,
          description: cleanDesc,
          category,
          priceUsd: cleanPrice,
          coverUrl: cleanCover,
          fileFormat: cleanFormat,
          fileSizeLabel: cleanSizeLabel,
          deliveryFileName: cleanDeliveryName,
          hasStockLimit,
          stock: cleanStock,
          active: editingProduct.active,
          updatedAt: serverTimestamp(),
        });

        if (deliverableMeta) {
          const regRes = await fetch('/api/products/register-deliverable', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              productId: editingProduct.id,
              storedName: deliverableMeta.storedName,
              originalName: deliverableMeta.originalName,
              sellerId: editingProduct.sellerId,
              mimeType: deliverableMeta.mimeType,
              sizeBytes: deliverableMeta.sizeBytes,
            }),
          });
          if (!regRes.ok) {
            showNotice('Produit modifié, mais le nouveau fichier livrable n’a pas pu être enregistré.');
          }
        }
        showNotice('Produit modifié avec succès.');
      } else {
        const created = await addDoc(collection(db, 'products'), {
          sellerId: publicProfile.uid,
          sellerName: publicProfile.displayName,
          sellerUsername: publicProfile.username,
          title: cleanTitle,
          description: cleanDesc,
          category,
          priceUsd: cleanPrice,
          coverUrl: cleanCover,
          fileFormat: cleanFormat,
          fileSizeLabel: deliverableMeta ? `${(deliverableMeta.sizeBytes / 1024).toFixed(0)} Ko` : 'Numérique',
          deliveryFileName: deliverableMeta?.originalName || `${cleanTitle.slice(0, 40)}.${cleanFormat.toLowerCase()}`,
          hasStockLimit,
          stock: cleanStock,
          salesCount: 0,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (deliverableMeta) {
          const regRes = await fetch('/api/products/register-deliverable', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              productId: created.id,
              storedName: deliverableMeta.storedName,
              originalName: deliverableMeta.originalName,
              sellerId: publicProfile.uid,
              mimeType: deliverableMeta.mimeType,
              sizeBytes: deliverableMeta.sizeBytes,
            }),
          });
          if (!regRes.ok) {
            showNotice('Produit publié, mais le fichier livrable n’a pas pu être enregistré.');
          }
        }
        showNotice('Produit numérique publié dans la boutique.');
      }

      setShowCreate(false);
      setEditingProduct(null);
      setTitle('');
      setDescription('');
      setCoverUrl('');
      setDeliverableMeta(null);
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error && err.message.includes('permission')
          ? 'Accès refusé. Vérifiez que votre e-mail est bien vérifié.'
          : 'Impossible d’enregistrer ce produit.'
      );
      handleFirestoreError(err, editingProduct ? OperationType.UPDATE : OperationType.CREATE, 'products');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    try {
      await deleteDoc(doc(db, 'products', productId));
      setProducts((prev) => prev.filter((p) => p.id !== productId));
      setDetailProduct(null);
      setConfirmDeleteId(null);
      showNotice('Produit supprimé de la boutique.');
    } catch (err) {
      console.error('Delete product error:', err);
      showNotice('Impossible de supprimer ce produit.');
    }
  };

  const handleProtectedDownload = async (order: OrderDoc) => {
    try {
      const url = `/api/products/${encodeURIComponent(order.itemId)}/download?ref=${encodeURIComponent(order.paymentReference)}`;
      const res = await fetch(url);
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: 'Téléchargement non autorisé.' }));
        showNotice(data.error || 'Téléchargement refusé.');
        return;
      }
      const blob = await res.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = order.itemTitle.replace(/[^\w.\- ]/g, '_').slice(0, 80);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(dlUrl);
      showNotice(`Téléchargement lancé pour « ${order.itemTitle} ».`);
    } catch {
      showNotice('Erreur réseau lors du téléchargement.');
    }
  };

  const toggleFavorite = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const key = `prd_${id}`;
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

  const visibleProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const maxP = maxPriceFilter.trim() ? Number(maxPriceFilter) : undefined;
    const filtered = products.filter((p) => {
      if (tab === 'seller' && (!publicProfile || p.sellerId !== publicProfile.uid)) return false;
      if (tab === 'catalog' && categoryFilter !== 'Toutes' && p.category !== categoryFilter) return false;
      if (tab === 'catalog' && maxP && Number.isFinite(maxP) && p.priceUsd > maxP) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.sellerName.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
    if (sortBy === 'price_asc') return [...filtered].sort((a, b) => a.priceUsd - b.priceUsd);
    if (sortBy === 'price_desc') return [...filtered].sort((a, b) => b.priceUsd - a.priceUsd);
    return filtered;
  }, [products, tab, categoryFilter, searchQuery, maxPriceFilter, sortBy, publicProfile]);

  const previewSplit = computeCommission(Number(priceUsd) || 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Marketplace des produits numériques
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            E-books, templates, logiciels, fichiers ZIP et guides — livraison protégée après paiement vérifié.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateProduct}
          className="inline-flex items-center gap-2 rounded-full kd-yellow-cta px-5 py-2.5 text-xs font-bold transition-transform active:scale-[0.98] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Ajouter un produit
        </button>
      </div>

      {notice && (
        <div className="rounded-2xl border border-[#1668E3]/30 bg-[#1668E3]/10 px-4 py-2.5 text-sm text-[#1668E3] dark:text-[#60A5FA]">
          {notice}
        </div>
      )}

      {/* Tabs & Airbnb-style Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 rounded-full bg-white dark:bg-[#141722] border border-[#EBEBEB] dark:border-slate-800 p-1">
          {[
            { id: 'catalog', label: 'Catalogue' },
            { id: 'purchases', label: `Mes achats (${myPurchases.length})` },
            { id: 'seller', label: 'Espace vendeur' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as 'catalog' | 'purchases' | 'seller')}
              className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'bg-[#191E3B] dark:bg-white text-white dark:text-[#191E3B]'
                  : 'text-[#6A6A6A] dark:text-slate-400 hover:text-[#222222] dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'catalog' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-[#6A6A6A] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher un produit..."
                className="rounded-full border border-[#DDDDDD] dark:border-slate-700 bg-white dark:bg-[#141722] pl-9 pr-4 py-2 text-xs text-[#222222] dark:text-white focus:border-[#222222] dark:focus:border-white focus:outline-none kd-search-shadow"
              />
            </div>
            <input
              type="number"
              min="1"
              value={maxPriceFilter}
              onChange={(e) => setMaxPriceFilter(e.target.value)}
              placeholder="Max $"
              className="w-24 rounded-full border border-[#DDDDDD] dark:border-slate-700 bg-white dark:bg-[#141722] px-3 py-2 text-xs font-mono text-[#222222] dark:text-white focus:outline-none"
            />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'recent' | 'price_asc' | 'price_desc')}
              className="rounded-full border border-[#DDDDDD] dark:border-slate-700 bg-white dark:bg-[#141722] px-3.5 py-2 text-xs text-[#222222] dark:text-slate-200 focus:outline-none"
            >
              <option value="recent">Plus récents</option>
              <option value="price_asc">Prix croissant</option>
              <option value="price_desc">Prix décroissant</option>
            </select>
          </div>
        )}
      </div>

      {/* Horizontal Category Filter Strip */}
      {tab === 'catalog' && (
        <div className="flex items-center gap-6 overflow-x-auto kd-no-scrollbar border-b border-[#EBEBEB] dark:border-slate-800">
          {['Toutes', ...PRODUCT_CATEGORIES].map((cat) => {
            const active = categoryFilter === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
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

      {/* Cart bar */}
      {cart.length > 0 && (
        <div className="rounded-2xl border border-[#2563EB]/30 bg-[#2563EB]/10 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-sm font-medium text-slate-900 dark:text-white">
            <ShoppingCart className="h-4 w-4 text-[#2563EB]" />
            <span>
              {cart.length} article(s) — Total :{' '}
              <span className="font-mono tabular-nums font-bold">
                {formatUsd(cart.reduce((a, b) => a + b.priceUsd, 0))}
              </span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCart([])}
              className="rounded-lg px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:underline inline-flex items-center gap-1"
            >
              <Trash2 className="h-3.5 w-3.5" /> Vider
            </button>
            <button
              type="button"
              onClick={() => {
                const first = cart[0];
                onCheckout({
                  itemType: 'product',
                  itemId: first.id,
                  itemTitle: first.title,
                  sellerId: first.sellerId,
                  sellerName: first.sellerName,
                  amountUsd: first.priceUsd,
                });
              }}
              className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
            >
              Commander ({cart[0].title.slice(0, 22)})
            </button>
          </div>
        </div>
      )}

      {tab === 'purchases' ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] overflow-hidden">
          {myPurchases.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Aucun achat numérique enregistré pour le moment.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {myPurchases.map((order) => (
                <div key={order.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{order.itemTitle}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Réf : {order.paymentReference} · {formatDate(order.createdAt)} · {paymentStatusLabel(order.paymentStatus)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm font-semibold tabular-nums">
                      {formatUsd(order.amountUsd)}
                    </span>
                    {order.paymentStatus === 'paid' ? (
                      <button
                        type="button"
                        onClick={() => handleProtectedDownload(order)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        <Download className="h-3.5 w-3.5" /> Télécharger
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                        <Lock className="h-3.5 w-3.5" /> Bloqué jusqu’au paiement vérifié
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-72 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] animate-pulse" />
          ))}
        </div>
      ) : visibleProducts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center">
          <ShoppingBag className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
            {tab === 'seller'
              ? 'Vous n’avez pas encore publié de produit numérique.'
              : 'Aucun produit numérique dans cette catégorie pour le moment.'}
          </p>
          <button
            type="button"
            onClick={openCreateProduct}
            className="mt-4 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
          >
            Publier un produit
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
          {visibleProducts.map((p) => {
            const fav = favorites.has(`prd_${p.id}`);
            const canManage = Boolean(publicProfile && (publicProfile.uid === p.sellerId || isAdmin));
            return (
              <article
                key={p.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#141722] kd-card-shadow"
              >
                <div className="relative aspect-[4/3] overflow-hidden bg-[#FFF8DC] dark:bg-slate-900 kd-image-shine">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setDetailProduct(p);
                    }}
                    className="h-full w-full block text-left"
                  >
                    <SafeImage
                      src={p.coverUrl}
                      fallbackSrc={GENERATED_ASSETS.productDesign}
                      alt={p.title}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => toggleFavorite(e, p.id)}
                    aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                    className="absolute right-3 top-3 p-1.5 rounded-full bg-black/35 hover:bg-black/55 text-white transition-colors"
                  >
                    <Heart className={`h-4 w-4 ${fav ? 'fill-[#FF385C] text-[#FF385C]' : ''}`} />
                  </button>
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <p className="text-xs text-[#6A6A6A] dark:text-slate-400">
                    {p.category} · {p.fileFormat}
                    {p.hasStockLimit ? ` · ${p.stock} restant(s)` : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      setDetailProduct(p);
                    }}
                    className="mt-1 text-left text-[16px] font-semibold text-[#222222] dark:text-white line-clamp-1 hover:text-[#FF385C] dark:hover:text-[#FF5A78]"
                  >
                    {p.title}
                  </button>
                  <p className="mt-1.5 text-sm text-[#6A6A6A] dark:text-slate-400 line-clamp-2 flex-1">
                    {p.description}
                  </p>

                  {canManage && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FFFDF4] dark:bg-slate-900/70 border border-[#EBEBEB] dark:border-slate-800 px-3 py-2">
                      {confirmDeleteId === p.id ? (
                        <div className="flex items-center gap-2 w-full justify-between">
                          <span className="text-[11px] font-medium text-red-600 dark:text-red-400">Supprimer ?</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(p.id)}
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
                            onClick={() => openEditProduct(p)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#191E3B] dark:text-[#FFD43B] hover:underline"
                          >
                            <Pencil className="h-3.5 w-3.5" /> Modifier
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(p.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 hover:underline"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Supprimer
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  <div className="mt-4 flex items-center justify-between border-t border-[#EBEBEB] dark:border-slate-800 pt-3.5">
                    <div>
                      <p className="font-mono text-base font-bold tabular-nums text-[#222222] dark:text-white">
                        {p.priceUsd === 0 ? 'Gratuit' : formatUsd(p.priceUsd)}
                      </p>
                      <p className="text-[11px] text-[#6A6A6A] dark:text-slate-400">{p.sellerName}</p>
                    </div>
                    <div className="flex gap-2">
                      {!(tab === 'seller' && canManage) && (
                        <>
                          <button
                            type="button"
                            onClick={() => setCart((prev) => (prev.some((x) => x.id === p.id) ? prev : [...prev, p]))}
                            aria-label="Ajouter au panier"
                            className="rounded-full border border-[#DDDDDD] dark:border-slate-700 p-2 text-[#222222] dark:text-slate-300 hover:bg-[#F7F7F7] dark:hover:bg-slate-800"
                          >
                            <ShoppingCart className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onCheckout({
                                itemType: 'product',
                                itemId: p.id,
                                itemTitle: p.title,
                                sellerId: p.sellerId,
                                sellerName: p.sellerName,
                                amountUsd: p.priceUsd,
                              })
                            }
                            className="rounded-full kd-airbnb-cta px-4 py-2 text-xs font-semibold text-white"
                          >
                            Acheter
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Product Detail Modal with Contiguous Airbnb Booking Sidebar */}
      {detailProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="relative w-full max-w-4xl rounded-3xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#141722] overflow-hidden my-8 shadow-2xl">
            <button
              type="button"
              onClick={() => setDetailProduct(null)}
              className="absolute right-4 top-4 z-10 rounded-full bg-white/90 dark:bg-black/70 p-2 text-[#222222] dark:text-white shadow"
            >
              <X className="h-4 w-4" />
            </button>
            <div className="grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-7 p-6 sm:p-7 space-y-4">
                <div className="aspect-[16/10] overflow-hidden rounded-2xl bg-[#F7F7F7] dark:bg-slate-900">
                  <SafeImage
                    src={detailProduct.coverUrl}
                    fallbackSrc={GENERATED_ASSETS.productDesign}
                    alt={detailProduct.title}
                    className="h-full w-full object-cover"
                  />
                </div>
                <p className="text-xs font-medium text-[#1668E3] dark:text-[#60A5FA]">
                  {detailProduct.category} · {detailProduct.fileFormat} · {detailProduct.fileSizeLabel || 'Numérique'}
                </p>
                <h2 className="text-2xl font-bold text-[#222222] dark:text-white">{detailProduct.title}</h2>
                <p className="text-sm text-[#4A4A4A] dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  {detailProduct.description}
                </p>
              </div>
              <div className="md:col-span-5 bg-[#F7F7F7] dark:bg-[#0E111A] p-6 sm:p-7 flex flex-col justify-between border-t md:border-t-0 md:border-l border-[#EBEBEB] dark:border-slate-800">
                <div className="space-y-4">
                  <div>
                    <p className="font-mono text-3xl font-bold tabular-nums text-[#222222] dark:text-white">
                      {detailProduct.priceUsd === 0 ? 'Gratuit' : formatUsd(detailProduct.priceUsd)}
                    </p>
                    <p className="text-xs text-[#6A6A6A] dark:text-slate-400 mt-1">
                      Vendu par {detailProduct.sellerName}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#141722] p-4 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#6A6A6A] dark:text-slate-400">Livraison numérique</span>
                      <span className="font-medium text-[#222222] dark:text-white">Automatique & protégée</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6A6A6A] dark:text-slate-400">Commission plateforme</span>
                      <span className="font-mono tabular-nums text-[#222222] dark:text-white">10 % inclus</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6A6A6A] dark:text-slate-400">Paiement</span>
                      <span className="font-medium text-[#222222] dark:text-white">Mobile Money / Carte</span>
                    </div>
                  </div>
                </div>
                <div className="mt-6 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      const p = detailProduct;
                      setDetailProduct(null);
                      onCheckout({
                        itemType: 'product',
                        itemId: p.id,
                        itemTitle: p.title,
                        sellerId: p.sellerId,
                        sellerName: p.sellerName,
                        amountUsd: p.priceUsd,
                      });
                    }}
                    className="w-full rounded-full kd-airbnb-cta px-6 py-3.5 text-sm font-semibold text-white"
                  >
                    Commander maintenant
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCart((prev) => (prev.some((x) => x.id === detailProduct.id) ? prev : [...prev, detailProduct]));
                      setDetailProduct(null);
                      showNotice('Produit ajouté au panier.');
                    }}
                    className="w-full rounded-full border border-[#222222] dark:border-slate-600 px-6 py-3 text-sm font-semibold text-[#222222] dark:text-white hover:bg-white dark:hover:bg-slate-800"
                  >
                    Ajouter au panier
                  </button>

                  {publicProfile && (publicProfile.uid === detailProduct.sellerId || isAdmin) && (
                    <div className="pt-3 border-t border-[#EBEBEB] dark:border-slate-800 flex items-center justify-between gap-2">
                      {confirmDeleteId === detailProduct.id ? (
                        <div className="flex items-center gap-2 w-full justify-between">
                          <span className="text-xs font-medium text-red-600 dark:text-red-400">Confirmer ?</span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(detailProduct.id)}
                              className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-semibold text-white"
                            >
                              Supprimer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-full border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs"
                            >
                              Annuler
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditProduct(detailProduct)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#191E3B] dark:text-[#FFD43B] hover:underline"
                          >
                            <Pencil className="h-3.5 w-3.5" /> Modifier le produit
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(detailProduct.id)}
                            className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:underline"
                          >
                            <Trash2 className="h-3.5 w-3.5" /> Supprimer
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Product Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveProduct}
            className="relative w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 sm:p-8 space-y-4 my-8"
          >
            <button
              type="button"
              onClick={() => {
                setShowCreate(false);
                setEditingProduct(null);
              }}
              className="absolute right-4 top-4 rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {editingProduct ? 'Modifier le produit numérique' : 'Mettre en vente un produit numérique'}
            </h2>

            {error && <p className="text-xs text-red-500">{error}</p>}

            <input
              required
              minLength={3}
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Titre du produit (ex: Kit Brand Identity Canva)"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
            />
            <textarea
              required
              minLength={10}
              maxLength={2500}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Décrivez le contenu exact, les bénéfices et les formats inclus..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none resize-none"
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141722] px-3 py-2.5 text-xs text-slate-900 dark:text-white"
              >
                {PRODUCT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                step="0.5"
                required
                value={priceUsd}
                onChange={(e) => setPriceUsd(e.target.value)}
                placeholder="Prix USD"
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm font-mono text-slate-900 dark:text-white"
              />
              <input
                type="text"
                value={fileFormat}
                onChange={(e) => setFileFormat(e.target.value)}
                placeholder="Format (PDF, ZIP...)"
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#141722] p-3 text-xs flex justify-between">
              <span className="text-slate-500">Commission plateforme (10%) : {formatUsd(previewSplit.commissionUsd)}</span>
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                Net vendeur : {formatUsd(previewSplit.sellerNetUsd)}
              </span>
            </div>

            {coverUrl && (
              <div className="relative aspect-[16/7] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
                <SafeImage src={coverUrl} fallbackSrc={GENERATED_ASSETS.productDesign} alt="Aperçu couverture" className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => setCoverUrl('')}
                  className="absolute right-2 top-2 rounded-lg bg-black/70 px-2.5 py-1 text-[11px] text-white"
                >
                  Retirer
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="cursor-pointer flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-3 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
                <Upload className="h-4 w-4" />
                <span>{coverUrl ? 'Changer la couverture' : 'Importer couverture'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleCoverUpload} className="hidden" />
              </label>
              <label className="cursor-pointer flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-3 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800">
                <Upload className="h-4 w-4" />
                <span>
                  {deliverableMeta
                    ? deliverableMeta.originalName.slice(0, 22)
                    : editingProduct
                      ? 'Remplacer le fichier livrable (optionnel)'
                      : 'Importer fichier protégé (PDF/ZIP)'}
                </span>
                <input type="file" accept=".pdf,.zip,image/jpeg,image/png,image/webp" onChange={handleDeliverableUpload} className="hidden" />
              </label>
            </div>

            <input
              type="url"
              value={coverUrl}
              onChange={(e) => setCoverUrl(e.target.value)}
              placeholder="Ou coller l’URL https:// d’une image de couverture"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-xs text-slate-900 dark:text-white"
            />

            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <input
                type="checkbox"
                checked={hasStockLimit}
                onChange={(e) => setHasStockLimit(e.target.checked)}
              />
              Limiter le stock disponible
            </label>
            {hasStockLimit && (
              <input
                type="number"
                min="1"
                value={stock}
                onChange={(e) => setStock(e.target.value)}
                className="w-32 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm font-mono"
              />
            )}

            <button
              type="submit"
              disabled={submitting || uploading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              {(submitting || uploading) && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{editingProduct ? 'Enregistrer les modifications' : 'Publier le produit'}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
