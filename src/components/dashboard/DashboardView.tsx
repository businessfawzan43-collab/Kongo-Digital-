import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  getCountFromServer,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Eye,
  Globe,
  MessageSquare,
  Radio,
  ShoppingBag,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../lib/firebase';
import type { AppView, OrderDoc } from '../../lib/types';
import { formatDate, formatUsd, paymentStatusLabel } from '../../lib/utils';

interface DashboardViewProps {
  onNavigate: (view: AppView) => void;
}

function toDateObj(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ onNavigate }) => {
  const { publicProfile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [sellerOrders, setSellerOrders] = useState<OrderDoc[]>([]);
  const [counts, setCounts] = useState({
    products: 0,
    services: 0,
    courses: 0,
    messages: 0,
  });

  useEffect(() => {
    if (!publicProfile) {
      setLoading(false);
      return;
    }
    let active = true;
    async function loadMetrics() {
      const uid = publicProfile!.uid;
      try {
        const [ordersSnap, prodCount, srvCount, crsCount, convCount] = await Promise.all([
          getDocs(query(collection(db, 'orders'), where('sellerId', '==', uid), limit(100))),
          getCountFromServer(query(collection(db, 'products'), where('sellerId', '==', uid))),
          getCountFromServer(query(collection(db, 'services'), where('providerId', '==', uid))),
          getCountFromServer(query(collection(db, 'courses'), where('instructorId', '==', uid))),
          getCountFromServer(
            query(collection(db, 'conversations'), where('participantIds', 'array-contains', uid))
          ),
        ]);
        if (!active) return;
        setSellerOrders(
          ordersSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) }))
        );
        setCounts({
          products: prodCount.data().count,
          services: srvCount.data().count,
          courses: crsCount.data().count,
          messages: convCount.data().count,
        });
      } catch (err) {
        console.error('Dashboard load error:', err);
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadMetrics();
    return () => {
      active = false;
    };
  }, [publicProfile]);

  const metrics = useMemo(() => {
    const paidOrders = sellerOrders.filter((o) => o.paymentStatus === 'paid');
    const pendingOrders = sellerOrders.filter((o) => o.paymentStatus === 'pending_webhook');
    const totalRevenueNet = paidOrders.reduce((acc, o) => acc + (o.sellerNetUsd || 0), 0);
    const totalCommissions = paidOrders.reduce((acc, o) => acc + (o.commissionUsd || 0), 0);
    const uniqueClients = new Set(paidOrders.map((o) => o.buyerId)).size;
    return {
      totalRevenueNet,
      totalCommissions,
      paidCount: paidOrders.length,
      pendingCount: pendingOrders.length,
      uniqueClients,
    };
  }, [sellerOrders]);

  const chartData = useMemo(() => {
    const byType = [
      { label: 'Produits', revenus: 0, commandes: 0 },
      { label: 'Formations', revenus: 0, commandes: 0 },
      { label: 'Services', revenus: 0, commandes: 0 },
    ];
    for (const o of sellerOrders) {
      if (o.paymentStatus !== 'paid') continue;
      if (o.itemType === 'product') {
        byType[0].revenus += o.sellerNetUsd || 0;
        byType[0].commandes += 1;
      } else if (o.itemType === 'course') {
        byType[1].revenus += o.sellerNetUsd || 0;
        byType[1].commandes += 1;
      } else if (o.itemType === 'service') {
        byType[2].revenus += o.sellerNetUsd || 0;
        byType[2].commandes += 1;
      }
    }
    return byType;
  }, [sellerOrders]);

  const timelineData = useMemo(() => {
    const buckets = new Map<string, { label: string; sortKey: number; net: number }>();
    for (const o of sellerOrders) {
      if (o.paymentStatus !== 'paid') continue;
      const d = toDateObj(o.createdAt);
      if (!d) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' }).format(d);
      const prev = buckets.get(key) || { label, sortKey: d.getFullYear() * 100 + d.getMonth(), net: 0 };
      prev.net = Math.round((prev.net + (o.sellerNetUsd || 0)) * 100) / 100;
      buckets.set(key, prev);
    }
    return Array.from(buckets.values()).sort((a, b) => a.sortKey - b.sortKey);
  }, [sellerOrders]);

  if (!publicProfile) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-10 text-center">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Connectez-vous pour accéder à votre tableau de bord
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          Suivez vos revenus réels, vos commandes, vos produits numériques et vos apprenants.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#1668E3] dark:text-[#60A5FA]">
            {publicProfile.category} · Plan {publicProfile.plan.toUpperCase()}
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-[#222222] dark:text-white">
            Bonjour, {publicProfile.displayName}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('portfolio')}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#DDDDDD] dark:border-slate-700 bg-white dark:bg-[#141722] px-4 py-2 text-xs font-semibold text-[#222222] dark:text-slate-200 hover:bg-[#F7F7F7] dark:hover:bg-slate-800 transition-colors"
          >
            <Globe className="h-3.5 w-3.5" />
            Mon portfolio
          </button>
          <button
            type="button"
            onClick={() => onNavigate('feed')}
            className="rounded-full border border-[#DDDDDD] dark:border-slate-700 bg-white dark:bg-[#141722] px-4 py-2 text-xs font-semibold text-[#222222] dark:text-slate-200 hover:bg-[#F7F7F7] dark:hover:bg-slate-800 transition-colors"
          >
            Publier
          </button>
          <button
            type="button"
            onClick={() => onNavigate('lives')}
            className="inline-flex items-center gap-1.5 rounded-full kd-airbnb-cta px-4 py-2 text-xs font-semibold text-white transition-transform active:scale-[0.98]"
          >
            <Radio className="h-3.5 w-3.5" />
            Lancer un direct
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: 'Revenus nets vérifiés', value: formatUsd(metrics.totalRevenueNet), sub: `Commission 10% : ${formatUsd(metrics.totalCommissions)}`, icon: Wallet },
          { label: 'Ventes confirmées', value: String(metrics.paidCount), sub: `${metrics.pendingCount} en attente webhook`, icon: ShoppingBag },
          { label: 'Clients', value: String(metrics.uniqueClients), sub: 'Acheteurs vérifiés', icon: Users },
          { label: 'Visiteurs portfolio', value: String(publicProfile.viewsCount || 0), sub: `${publicProfile.followersCount || 0} abonnés`, icon: Eye },
          { label: 'Produits numériques', value: String(counts.products), sub: 'Publiés en boutique', icon: ShoppingBag },
          { label: 'Services publiés', value: String(counts.services), sub: 'Prestations freelance', icon: Briefcase },
          { label: 'Formations disponibles', value: String(counts.courses), sub: 'Cours créés', icon: BookOpen },
          { label: 'Conversations actives', value: String(counts.messages), sub: 'Messagerie privée', icon: MessageSquare },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="rounded-2xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#141722] p-5 kd-card-shadow"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#6A6A6A] dark:text-slate-400">
                  {kpi.label}
                </span>
                <Icon className="h-4 w-4 text-[#1668E3] dark:text-[#60A5FA]" />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-[#222222] dark:text-white">
                {loading ? '—' : kpi.value}
              </p>
              <p className="mt-1 text-xs text-[#6A6A6A] dark:text-slate-400">{kpi.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Évolution des revenus nets (USD)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Historique mensuel des paiements confirmés.
            </p>
          </div>
          {timelineData.length === 0 ? (
            <div className="h-56 flex items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500">
              Aucun paiement confirmé pour tracer la courbe mensuelle.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timelineData}>
                  <defs>
                    <linearGradient id="kdNetGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#FF385C" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#FF385C" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                  <XAxis dataKey="label" tick={{ fill: '#6A6A6A', fontSize: 12 }} />
                  <YAxis tick={{ fill: '#6A6A6A', fontSize: 12 }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#191E3B',
                      borderColor: '#334155',
                      borderRadius: 12,
                      color: '#F5F5F7',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="net"
                    name="Revenu net ($)"
                    stroke="#FF385C"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#kdNetGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 rounded-2xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#141722] p-6">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-[#222222] dark:text-white">
              Performance par source de revenus (USD)
            </h2>
            <p className="text-xs text-[#6A6A6A] dark:text-slate-400">
              Répartition entre produits, formations et services.
            </p>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
                <XAxis dataKey="label" tick={{ fill: '#6A6A6A', fontSize: 12 }} />
                <YAxis tick={{ fill: '#6A6A6A', fontSize: 12 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#191E3B',
                    borderColor: '#334155',
                    borderRadius: 12,
                    color: '#F5F5F7',
                  }}
                />
                <Bar dataKey="revenus" name="Revenu net ($)" fill="#1668E3" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Orders */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Dernières commandes reçues
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('wallet')}
            className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] inline-flex items-center gap-1"
          >
            Portefeuille <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {sellerOrders.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Aucune vente enregistrée pour le moment.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('products')}
              className="mt-3 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] transition-colors"
            >
              Ajouter un produit
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {sellerOrders.slice(0, 6).map((order) => (
              <div key={order.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {order.itemTitle}
                  </p>
                  <p className="text-xs text-slate-500">
                    {order.buyerName} · {formatDate(order.createdAt)} · {paymentStatusLabel(order.paymentStatus)}
                  </p>
                </div>
                <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white shrink-0">
                  {formatUsd(order.sellerNetUsd)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
