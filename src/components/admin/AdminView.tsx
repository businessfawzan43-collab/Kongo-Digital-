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
} from 'firebase/firestore';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CheckCircle2, Lock, Plus, ShieldCheck, Trash2, UserX } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../lib/firebase';
import type {
  CourseDoc,
  OrderDoc,
  PostDoc,
  ProductDoc,
  PublicProfile,
  ReportDoc,
  ServiceDoc,
  WithdrawalDoc,
} from '../../lib/types';
import { formatDate, formatUsd, paymentStatusLabel } from '../../lib/utils';

type AdminTab =
  | 'overview'
  | 'users'
  | 'orders'
  | 'withdrawals'
  | 'content'
  | 'categories'
  | 'reports'
  | 'announcements';

interface AdminAnnouncement {
  id: string;
  title: string;
  body: string;
  active: boolean;
  createdAt?: unknown;
}

interface AdminCategory {
  id: string;
  name: string;
  scope: 'professional' | 'product' | 'service' | 'course';
  active: boolean;
}

export const AdminView: React.FC = () => {
  const { isAdmin } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<PublicProfile[]>([]);
  const [orders, setOrders] = useState<OrderDoc[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalDoc[]>([]);
  const [reports, setReports] = useState<ReportDoc[]>([]);
  const [posts, setPosts] = useState<PostDoc[]>([]);
  const [products, setProducts] = useState<ProductDoc[]>([]);
  const [courses, setCourses] = useState<CourseDoc[]>([]);
  const [services, setServices] = useState<ServiceDoc[]>([]);
  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [categories, setCategories] = useState<AdminCategory[]>([]);

  // Forms
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [catName, setCatName] = useState('');
  const [catScope, setCatScope] = useState<AdminCategory['scope']>('product');
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAll = async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    try {
      const [uSnap, oSnap, wSnap, rSnap, pSnap, prSnap, cSnap, sSnap, aSnap, catSnap] = await Promise.all([
        getDocs(query(collection(db, 'publicProfiles'), limit(100))),
        getDocs(query(collection(db, 'orders'), limit(100))),
        getDocs(query(collection(db, 'withdrawals'), limit(100))),
        getDocs(query(collection(db, 'reports'), limit(100))),
        getDocs(query(collection(db, 'posts'), limit(60))),
        getDocs(query(collection(db, 'products'), limit(60))),
        getDocs(query(collection(db, 'courses'), limit(60))),
        getDocs(query(collection(db, 'services'), limit(60))),
        getDocs(query(collection(db, 'announcements'), limit(40))),
        getDocs(query(collection(db, 'categories'), limit(80))),
      ]);
      setUsers(uSnap.docs.map((d) => d.data() as PublicProfile));
      setOrders(oSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) })));
      setWithdrawals(wSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WithdrawalDoc, 'id'>) })));
      setReports(rSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ReportDoc, 'id'>) })));
      setPosts(pSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PostDoc, 'id'>) })));
      setProducts(prSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProductDoc, 'id'>) })));
      setCourses(cSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourseDoc, 'id'>) })));
      setServices(sSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ServiceDoc, 'id'>) })));
      setAnnouncements(aSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AdminAnnouncement, 'id'>) })));
      setCategories(catSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AdminCategory, 'id'>) })));
    } catch (err) {
      console.error('Admin load error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [isAdmin]);

  const stats = useMemo(() => {
    const paidOrders = orders.filter((o) => o.paymentStatus === 'paid');
    const gmv = paidOrders.reduce((a, b) => a + (b.amountUsd || 0), 0);
    const commissions = paidOrders.reduce((a, b) => a + (b.commissionUsd || 0), 0);
    const sellerIds = new Set([
      ...products.map((p) => p.sellerId),
      ...services.map((s) => s.providerId),
      ...courses.map((c) => c.instructorId),
    ]);
    return {
      totalMembers: users.length,
      totalSellers: sellerIds.size,
      totalSales: paidOrders.length,
      gmv,
      commissions,
      pendingWithdrawals: withdrawals.filter((w) => w.status === 'pending').length,
      openReports: reports.filter((r) => r.status === 'open').length,
    };
  }, [users, orders, products, services, courses, withdrawals, reports]);

  const revenueChartData = useMemo(() => {
    const byType = [
      { label: 'Produits', brut: 0, commissions: 0 },
      { label: 'Formations', brut: 0, commissions: 0 },
      { label: 'Services', brut: 0, commissions: 0 },
      { label: 'Abonnements', brut: 0, commissions: 0 },
    ];
    for (const o of orders) {
      if (o.paymentStatus !== 'paid') continue;
      const idx =
        o.itemType === 'product'
          ? 0
          : o.itemType === 'course'
          ? 1
          : o.itemType === 'service'
          ? 2
          : 3;
      byType[idx].brut = Math.round((byType[idx].brut + (o.amountUsd || 0)) * 100) / 100;
      byType[idx].commissions =
        Math.round((byType[idx].commissions + (o.commissionUsd || 0)) * 100) / 100;
    }
    return byType;
  }, [orders]);

  const notify = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2800);
  };

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/20 p-10 text-center">
        <Lock className="mx-auto h-8 w-8 text-red-500" />
        <h2 className="mt-3 text-lg font-bold text-slate-900 dark:text-white">
          Accès réservé à l’administrateur
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Cet espace nécessite un compte administrateur vérifié.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold text-[#D4AF37] inline-flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4" /> Administration centrale
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Tableau de bord administrateur
        </h1>
      </div>

      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-200/70 dark:bg-[#141722] p-1 w-fit">
        {[
          { id: 'overview', label: 'Vue générale' },
          { id: 'users', label: `Membres (${users.length})` },
          { id: 'orders', label: `Transactions (${orders.length})` },
          { id: 'withdrawals', label: `Retraits (${stats.pendingWithdrawals})` },
          { id: 'content', label: 'Contenus' },
          { id: 'categories', label: `Catégories (${categories.length})` },
          { id: 'reports', label: `Signalements (${stats.openReports})` },
          { id: 'announcements', label: 'Annonces' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as AdminTab)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
              tab === t.id
                ? 'bg-white dark:bg-[#222638] text-slate-900 dark:text-white'
                : 'text-slate-500'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {feedback}
        </div>
      )}

      {loading ? (
        <div className="h-48 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] animate-pulse" />
      ) : tab === 'overview' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Membres inscrits', val: String(stats.totalMembers) },
              { label: 'Vendeurs actifs', val: String(stats.totalSellers) },
              { label: 'Ventes confirmées', val: String(stats.totalSales) },
              { label: 'Volume généré', val: formatUsd(stats.gmv) },
              { label: 'Commissions plateforme (10 %)', val: formatUsd(stats.commissions) },
              { label: 'Retraits en attente', val: String(stats.pendingWithdrawals) },
              { label: 'Signalements ouverts', val: String(stats.openReports) },
              { label: 'Catalogues (P / F / S)', val: `${products.length} / ${courses.length} / ${services.length}` },
            ].map((item) => (
              <div key={item.label} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5">
                <p className="text-xs text-slate-500">{item.label}</p>
                <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {item.val}
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Volume brut vs Commissions plateforme (10 %)
            </h2>
            <p className="text-xs text-slate-500 mb-5">
              Calculé exclusivement sur les commandes vérifiées (statut payé).
            </p>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={revenueChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                  <XAxis dataKey="label" tick={{ fill: '#94A3B8', fontSize: 12 }} />
                  <YAxis tick={{ fill: '#94A3B8', fontSize: 12 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F1118',
                      borderColor: '#334155',
                      borderRadius: 12,
                      color: '#F1F5F9',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="brut" name="Volume brut ($)" fill="#2563EB" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="commissions" name="Commission 10% ($)" fill="#D4AF37" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      ) : tab === 'users' ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] divide-y divide-slate-200 dark:divide-slate-800">
          {users.map((u) => (
            <div key={u.uid} className="p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {u.displayName} {u.verified ? '· Vérifié' : ''} {u.suspended ? '· Suspendu' : ''}
                </p>
                <p className="text-xs text-slate-500">
                  @{u.username} · {u.category} · Plan {u.plan}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await updateDoc(doc(db, 'publicProfiles', u.uid), {
                      verified: !u.verified,
                      updatedAt: serverTimestamp(),
                    });
                    notify('Statut de vérification mis à jour.');
                    await loadAll();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#D4AF37]" />
                  {u.verified ? 'Retirer vérif.' : 'Vérifier'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await updateDoc(doc(db, 'publicProfiles', u.uid), {
                      suspended: !u.suspended,
                      updatedAt: serverTimestamp(),
                    });
                    notify('Statut du compte mis à jour.');
                    await loadAll();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-300 dark:border-red-900 px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400"
                >
                  <UserX className="h-3.5 w-3.5" />
                  {u.suspended ? 'Réactiver' : 'Suspendre'}
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : tab === 'orders' ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] divide-y divide-slate-200 dark:divide-slate-800">
          {orders.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">Aucune transaction enregistrée.</p>
          ) : (
            orders.map((o) => (
              <div key={o.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold">{o.itemTitle}</p>
                  <p className="text-xs text-slate-500">
                    {o.paymentReference} · {formatDate(o.createdAt)} · {paymentStatusLabel(o.paymentStatus)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-sm font-bold tabular-nums">{formatUsd(o.amountUsd)}</span>
                  {o.paymentStatus === 'pending_webhook' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'orders', o.id), {
                          paymentStatus: 'paid',
                          updatedAt: serverTimestamp(),
                        });
                        notify('Paiement marqué vérifié.');
                        await loadAll();
                      }}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Confirmer paiement
                    </button>
                  )}
                  {o.paymentStatus !== 'refunded' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'orders', o.id), {
                          paymentStatus: 'refunded',
                          fulfillmentStatus: 'cancelled',
                          updatedAt: serverTimestamp(),
                        });
                        notify('Commande remboursée.');
                        await loadAll();
                      }}
                      className="rounded-lg border border-amber-400 px-3 py-1.5 text-xs text-amber-600 dark:text-amber-400"
                    >
                      Rembourser
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      ) : tab === 'withdrawals' ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] divide-y divide-slate-200 dark:divide-slate-800">
          {withdrawals.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">Aucune demande de retrait.</p>
          ) : (
            withdrawals.map((w) => (
              <div key={w.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold">{w.sellerName} · {w.method} · {w.accountDestination}</p>
                  <p className="text-xs text-slate-500">{formatDate(w.createdAt)} · Statut : {w.status}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold tabular-nums">{formatUsd(w.amountUsd)}</span>
                  {w.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'withdrawals', w.id), { status: 'paid', updatedAt: serverTimestamp() });
                          notify('Retrait marqué payé.');
                          await loadAll();
                        }}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        Marquer payé
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'withdrawals', w.id), { status: 'rejected', updatedAt: serverTimestamp() });
                          notify('Retrait rejeté.');
                          await loadAll();
                        }}
                        className="rounded-lg border border-red-400 px-3 py-1.5 text-xs text-red-500"
                      >
                        Refuser
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      ) : tab === 'content' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5">
            <h3 className="text-sm font-bold mb-3">Produits numériques ({products.length})</h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto kd-scrollbar">
              {products.length === 0 ? (
                <p className="py-3 text-xs text-slate-500">Aucun produit.</p>
              ) : (
                products.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{p.title}</p>
                      <p className="text-slate-500">{p.sellerName} · {formatUsd(p.priceUsd)} · {p.active ? 'Actif' : 'Masqué'}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'products', p.id), { active: !p.active, updatedAt: serverTimestamp() });
                          notify('Visibilité produit mise à jour.');
                          await loadAll();
                        }}
                        className="rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1"
                      >
                        {p.active ? 'Masquer' : 'Activer'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteDoc(doc(db, 'products', p.id));
                          notify('Produit supprimé.');
                          await loadAll();
                        }}
                        className="text-red-500"
                        aria-label="Supprimer le produit"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5">
            <h3 className="text-sm font-bold mb-3">Formations ({courses.length})</h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto kd-scrollbar">
              {courses.length === 0 ? (
                <p className="py-3 text-xs text-slate-500">Aucune formation.</p>
              ) : (
                courses.map((c) => (
                  <div key={c.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{c.title}</p>
                      <p className="text-slate-500">{c.instructorName} · {c.isFree ? 'Gratuit' : formatUsd(c.priceUsd)} · {c.active ? 'Active' : 'Masquée'}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'courses', c.id), { active: !c.active, updatedAt: serverTimestamp() });
                          notify('Visibilité formation mise à jour.');
                          await loadAll();
                        }}
                        className="rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1"
                      >
                        {c.active ? 'Masquer' : 'Activer'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteDoc(doc(db, 'courses', c.id));
                          notify('Formation supprimée.');
                          await loadAll();
                        }}
                        className="text-red-500"
                        aria-label="Supprimer la formation"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5">
            <h3 className="text-sm font-bold mb-3">Services freelances ({services.length})</h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto kd-scrollbar">
              {services.length === 0 ? (
                <p className="py-3 text-xs text-slate-500">Aucun service.</p>
              ) : (
                services.map((s) => (
                  <div key={s.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{s.title}</p>
                      <p className="text-slate-500">{s.providerName} · {formatUsd(s.priceUsd)} · {s.active ? 'Actif' : 'Masqué'}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await updateDoc(doc(db, 'services', s.id), { active: !s.active, updatedAt: serverTimestamp() });
                          notify('Visibilité service mise à jour.');
                          await loadAll();
                        }}
                        className="rounded-md border border-slate-300 dark:border-slate-700 px-2 py-1"
                      >
                        {s.active ? 'Masquer' : 'Activer'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await deleteDoc(doc(db, 'services', s.id));
                          notify('Service supprimé.');
                          await loadAll();
                        }}
                        className="text-red-500"
                        aria-label="Supprimer le service"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5">
            <h3 className="text-sm font-bold mb-3">Publications réseau ({posts.length})</h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto kd-scrollbar">
              {posts.length === 0 ? (
                <p className="py-3 text-xs text-slate-500">Aucune publication.</p>
              ) : (
                posts.map((p) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <p className="truncate"><span className="font-semibold">{p.authorName} :</span> {p.content}</p>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteDoc(doc(db, 'posts', p.id));
                        notify('Publication supprimée.');
                        await loadAll();
                      }}
                      className="text-red-500 hover:underline inline-flex items-center gap-1 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Supprimer
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : tab === 'categories' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!catName.trim()) return;
              await addDoc(collection(db, 'categories'), {
                name: catName.trim(),
                scope: catScope,
                active: true,
                createdAt: serverTimestamp(),
              });
              setCatName('');
              notify('Catégorie ajoutée.');
              await loadAll();
            }}
            className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 space-y-4 h-fit"
          >
            <h3 className="text-base font-bold">Ajouter une catégorie</h3>
            <input
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Nom de la catégorie (ex: IA & Automatisation)"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
            />
            <select
              value={catScope}
              onChange={(e) => setCatScope(e.target.value as AdminCategory['scope'])}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141722] px-3.5 py-2 text-sm"
            >
              <option value="product">Produits numériques</option>
              <option value="service">Services freelances</option>
              <option value="course">Formations</option>
              <option value="professional">Profils professionnels</option>
            </select>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white"
            >
              <Plus className="h-4 w-4" /> Enregistrer
            </button>
          </form>

          <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] divide-y divide-slate-200 dark:divide-slate-800">
            {categories.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">
                Aucune catégorie personnalisée ajoutée. Les catégories par défaut restent actives.
              </p>
            ) : (
              categories.map((cat) => (
                <div key={cat.id} className="p-4 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <p className="font-semibold text-sm text-slate-900 dark:text-white">{cat.name}</p>
                    <p className="text-slate-500">Section : {cat.scope} · {cat.active ? 'Active' : 'Désactivée'}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'categories', cat.id), { active: !cat.active });
                        notify('Catégorie mise à jour.');
                        await loadAll();
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5"
                    >
                      {cat.active ? 'Désactiver' : 'Activer'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteDoc(doc(db, 'categories', cat.id));
                        notify('Catégorie supprimée.');
                        await loadAll();
                      }}
                      className="text-red-500 p-1.5"
                      aria-label="Supprimer la catégorie"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      ) : tab === 'reports' ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] divide-y divide-slate-200 dark:divide-slate-800">
          {reports.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">Aucun signalement ouvert.</p>
          ) : (
            reports.map((r) => (
              <div key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold">{r.reason} · {r.targetType}</p>
                  <p className="text-xs text-slate-500">{r.details} · Statut : {r.status}</p>
                </div>
                {r.status !== 'resolved' && (
                  <button
                    type="button"
                    onClick={async () => {
                      await updateDoc(doc(db, 'reports', r.id), { status: 'resolved', updatedAt: serverTimestamp() });
                      notify('Signalement résolu.');
                      await loadAll();
                    }}
                    className="rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Résoudre
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!annTitle.trim()) return;
              await addDoc(collection(db, 'announcements'), {
                title: annTitle.trim(),
                body: annBody.trim(),
                active: true,
                createdAt: serverTimestamp(),
              });
              setAnnTitle('');
              setAnnBody('');
              notify('Annonce publiée.');
              await loadAll();
            }}
            className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 space-y-4 h-fit"
          >
            <h3 className="text-lg font-bold">Publier une annonce globale</h3>
            <input required value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} placeholder="Titre" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm" />
            <textarea required rows={3} value={annBody} onChange={(e) => setAnnBody(e.target.value)} placeholder="Message de l'annonce..." className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm" />
            <button type="submit" className="rounded-xl bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white">Publier</button>
          </form>

          <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] divide-y divide-slate-200 dark:divide-slate-800">
            {announcements.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">Aucune annonce publiée.</p>
            ) : (
              announcements.map((a) => (
                <div key={a.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                  <div className="min-w-0 max-w-md">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{a.title}</p>
                    <p className="mt-0.5 text-slate-500">{a.body}</p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      Statut : {a.active ? 'Visible en bandeau' : 'Archivée'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        await updateDoc(doc(db, 'announcements', a.id), { active: !a.active });
                        notify('Annonce mise à jour.');
                        await loadAll();
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5"
                    >
                      {a.active ? 'Archiver' : 'Réactiver'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteDoc(doc(db, 'announcements', a.id));
                        notify('Annonce supprimée.');
                        await loadAll();
                      }}
                      className="text-red-500 p-1.5"
                      aria-label="Supprimer l’annonce"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
