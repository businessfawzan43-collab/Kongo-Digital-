import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, getDocs, limit, query, serverTimestamp, where } from 'firebase/firestore';
import { ArrowDownLeft, Flag, Loader2, ShieldCheck, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../lib/firebase';
import type { OrderDoc, WithdrawalDoc } from '../../lib/types';
import {
  formatDate,
  formatUsd,
  paymentMethodLabel,
  paymentStatusLabel,
} from '../../lib/utils';

export const WalletView: React.FC = () => {
  const { publicProfile, openAuthModal } = useAuth();
  const [sellerOrders, setSellerOrders] = useState<OrderDoc[]>([]);
  const [buyerOrders, setBuyerOrders] = useState<OrderDoc[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalDoc[]>([]);
  const [loading, setLoading] = useState(true);

  const [amountUsd, setAmountUsd] = useState('');
  const [method, setMethod] = useState<WithdrawalDoc['method']>('mpesa');
  const [accountDestination, setAccountDestination] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = async () => {
    if (!publicProfile) {
      setLoading(false);
      return;
    }
    try {
      const uid = publicProfile.uid;
      const [sSnap, bSnap, wSnap] = await Promise.all([
        getDocs(query(collection(db, 'orders'), where('sellerId', '==', uid), limit(100))),
        getDocs(query(collection(db, 'orders'), where('buyerId', '==', uid), limit(50))),
        getDocs(query(collection(db, 'withdrawals'), where('sellerId', '==', uid), limit(50))),
      ]);
      setSellerOrders(sSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) })));
      setBuyerOrders(bSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OrderDoc, 'id'>) })));
      setWithdrawals(wSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WithdrawalDoc, 'id'>) })));
    } catch (err) {
      console.error('Wallet load error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [publicProfile]);

  const stats = useMemo(() => {
    const paid = sellerOrders.filter((o) => o.paymentStatus === 'paid');
    const pending = sellerOrders.filter((o) => o.paymentStatus === 'pending_webhook');
    const grossRevenue = paid.reduce((a, b) => a + (b.amountUsd || 0), 0);
    const totalCommission = paid.reduce((a, b) => a + (b.commissionUsd || 0), 0);
    const netRevenue = paid.reduce((a, b) => a + (b.sellerNetUsd || 0), 0);
    const withdrawn = withdrawals
      .filter((w) => w.status === 'paid' || w.status === 'pending' || w.status === 'processing')
      .reduce((a, b) => a + (b.amountUsd || 0), 0);
    const availableBalance = Math.max(0, netRevenue - withdrawn);
    const pendingTotal = pending.reduce((a, b) => a + (b.sellerNetUsd || 0), 0);
    return { grossRevenue, totalCommission, netRevenue, availableBalance, pendingTotal };
  }, [sellerOrders, withdrawals]);

  const handleWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicProfile) return;
    const amt = Number(amountUsd);
    if (!Number.isFinite(amt) || amt < 5) {
      setFeedback('Le montant minimum de retrait est de 5 USD.');
      return;
    }
    if (amt > stats.availableBalance) {
      setFeedback('Solde disponible insuffisant pour ce retrait.');
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await addDoc(collection(db, 'withdrawals'), {
        sellerId: publicProfile.uid,
        sellerName: publicProfile.displayName,
        amountUsd: Math.round(amt * 100) / 100,
        method,
        accountDestination: accountDestination.trim(),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setAmountUsd('');
      setAccountDestination('');
      setFeedback('Demande de retrait soumise pour vérification et exécution.');
      await loadData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erreur lors de la demande.');
    } finally {
      setSubmitting(false);
    }
  };

  const openDispute = async (order: OrderDoc) => {
    if (!publicProfile) return;
    await addDoc(collection(db, 'reports'), {
      reporterId: publicProfile.uid,
      targetType: 'order',
      targetId: order.id,
      reason: 'Litige / demande de remboursement',
      details: `Référence ${order.paymentReference} — ${order.itemTitle}`,
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setFeedback(`Litige ouvert pour la référence ${order.paymentReference}.`);
  };

  if (!publicProfile) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-10 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Connectez-vous pour consulter votre portefeuille vendeur et vos transactions.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('signin')}
          className="mt-4 rounded-xl bg-[#2563EB] px-5 py-2.5 text-xs font-semibold text-white"
        >
          Se connecter
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Portefeuille et paiements
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Commission automatique de 10 % sur chaque vente · 90 % crédité sur votre solde vendeur après confirmation webhook.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-[#D4AF37]/40 bg-[#D4AF37]/5 p-5">
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <Wallet className="h-4 w-4 text-[#D4AF37]" /> Solde disponible
          </p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {loading ? '—' : formatUsd(stats.availableBalance)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5">
          <p className="text-xs text-slate-500">Revenus nets cumulés</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {loading ? '—' : formatUsd(stats.netRevenue)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5">
          <p className="text-xs text-slate-500">Commissions prélevées (10 %)</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {loading ? '—' : formatUsd(stats.totalCommission)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5">
          <p className="text-xs text-slate-500">En attente webhook</p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {loading ? '—' : formatUsd(stats.pendingTotal)}
          </p>
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-[#2563EB]/30 bg-[#2563EB]/10 px-4 py-3 text-sm text-[#2563EB] dark:text-[#60A5FA]">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleWithdrawal}
          className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 space-y-4"
        >
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ArrowDownLeft className="h-5 w-5 text-[#2563EB]" /> Demander un retrait
          </h2>
          <input
            type="number"
            min="5"
            step="1"
            required
            value={amountUsd}
            onChange={(e) => setAmountUsd(e.target.value)}
            placeholder="Montant en USD (min. 5 $)"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm font-mono"
          />
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as WithdrawalDoc['method'])}
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141722] px-3 py-2.5 text-sm"
          >
            <option value="mpesa">M-Pesa</option>
            <option value="orange_money">Orange Money</option>
            <option value="airtel_money">Airtel Money</option>
            <option value="afrimoney">Afrimoney</option>
            <option value="bank_transfer">Virement bancaire</option>
          </select>
          <input
            required
            value={accountDestination}
            onChange={(e) => setAccountDestination(e.target.value)}
            placeholder="Numéro Mobile Money ou IBAN"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm"
          />
          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] py-3 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            Soumettre la demande
          </button>
          <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-[#D4AF37]" />
            Traitement vérifié par l’administration sous 24–48 h ouvrées.
          </p>
        </form>

        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-4">
            Historique des retraits ({withdrawals.length})
          </h2>
          {withdrawals.length === 0 ? (
            <p className="text-sm text-slate-500">Aucune demande de retrait enregistrée.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {withdrawals.map((w) => (
                <div key={w.id} className="py-3 flex items-center justify-between gap-4 text-sm">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {paymentMethodLabel(w.method)} · {w.accountDestination}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatDate(w.createdAt)} · Statut : {w.status}
                    </p>
                  </div>
                  <span className="font-mono font-bold tabular-nums">{formatUsd(w.amountUsd)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Transactions Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Transactions ({sellerOrders.length + buyerOrders.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="px-6 py-3 font-medium">Référence / Article</th>
                <th className="px-6 py-3 font-medium">Moyen</th>
                <th className="px-6 py-3 font-medium">Statut</th>
                <th className="px-6 py-3 font-medium text-right">Montant</th>
                <th className="px-6 py-3 font-medium text-right">Commission</th>
                <th className="px-6 py-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {[...sellerOrders, ...buyerOrders].map((o) => (
                <tr key={`${o.id}-${o.sellerId === publicProfile.uid ? 's' : 'b'}`} className="hover:bg-slate-50 dark:hover:bg-[#141722]">
                  <td className="px-6 py-3">
                    <p className="font-medium text-slate-900 dark:text-white">{o.itemTitle}</p>
                    <p className="font-mono text-xs text-slate-500">{o.paymentReference}</p>
                  </td>
                  <td className="px-6 py-3 text-xs text-slate-500">{paymentMethodLabel(o.paymentMethod)}</td>
                  <td className="px-6 py-3 text-xs">{paymentStatusLabel(o.paymentStatus)}</td>
                  <td className="px-6 py-3 text-right font-mono tabular-nums">{formatUsd(o.amountUsd)}</td>
                  <td className="px-6 py-3 text-right font-mono tabular-nums text-slate-500">{formatUsd(o.commissionUsd)}</td>
                  <td className="px-6 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => openDispute(o)}
                      className="inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      <Flag className="h-3.5 w-3.5" /> Litige
                    </button>
                  </td>
                </tr>
              ))}
              {sellerOrders.length + buyerOrders.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-sm text-slate-500">
                    Aucune transaction enregistrée pour le moment.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
