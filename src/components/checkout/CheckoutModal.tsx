import React, { useState } from 'react';
import { addDoc, collection, doc, serverTimestamp } from 'firebase/firestore';
import { CheckCircle2, Loader2, ShieldAlert, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { PAYMENT_METHODS, type PaymentMethodId } from '../../lib/types';
import { computeCommission, formatUsd } from '../../lib/utils';

export interface CheckoutItem {
  itemType: 'product' | 'course' | 'service' | 'subscription';
  itemId: string;
  itemTitle: string;
  sellerId: string;
  sellerName: string;
  amountUsd: number;
}

interface CheckoutModalProps {
  item: CheckoutItem | null;
  onClose: () => void;
  onOrderCreated?: (orderId: string) => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({ item, onClose, onOrderCreated }) => {
  const { publicProfile, openAuthModal } = useAuth();
  const [provider, setProvider] = useState<PaymentMethodId>('mpesa');
  const [countryCode, setCountryCode] = useState('CD');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    orderId: string;
    paymentReference: string;
    instructions: string;
    providerLabel: string;
    amountUsd: number;
    commissionUsd: number;
    sellerNetUsd: number;
  } | null>(null);

  if (!item) return null;

  const { amountUsd, commissionUsd, sellerNetUsd } = computeCommission(item.amountUsd);
  const isFree = amountUsd === 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      let paymentReference = `FREE-${Date.now().toString(36).toUpperCase()}`;
      let instructions = 'Accès gratuit activé immédiatement.';
      let providerLabel = 'Gratuit';

      const tempOrderId = doc(collection(db, 'orders')).id;

      if (!isFree) {
        const res = await fetch('/api/payments/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderId: tempOrderId,
            amountUsd,
            provider,
            countryCode,
            itemTitle: item.itemTitle,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Échec de l’initialisation du paiement.');
        }
        paymentReference = data.paymentReference;
        instructions = data.instructions;
        providerLabel = data.providerLabel;
      }

      try {
        const orderRef = await addDoc(collection(db, 'orders'), {
          buyerId: publicProfile.uid,
          sellerId: item.sellerId,
          buyerName: publicProfile.displayName,
          sellerName: item.sellerName,
          itemType: item.itemType,
          itemId: item.itemId,
          itemTitle: item.itemTitle,
          amountUsd,
          commissionUsd,
          sellerNetUsd,
          paymentMethod: isFree ? 'free' : provider,
          paymentStatus: isFree ? 'paid' : 'pending_webhook',
          fulfillmentStatus: 'received',
          paymentReference,
          note: note.trim(),
          countryCode,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // Notify seller
        if (item.sellerId && item.sellerId !== publicProfile.uid) {
          try {
            await addDoc(collection(db, 'notifications'), {
              recipientId: item.sellerId,
              actorId: publicProfile.uid,
              actorName: publicProfile.displayName,
              type: 'order',
              title: isFree ? 'Nouvelle inscription gratuite' : 'Nouvelle commande en attente',
              body: `${publicProfile.displayName} a commandé « ${item.itemTitle} » (${formatUsd(amountUsd)}).`,
              targetView: 'wallet',
              read: false,
              createdAt: serverTimestamp(),
            });
          } catch {
            // Non-blocking notification
          }
        }

        setConfirmation({
          orderId: orderRef.id,
          paymentReference,
          instructions,
          providerLabel,
          amountUsd,
          commissionUsd,
          sellerNetUsd,
        });
        onOrderCreated?.(orderRef.id);
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, 'orders');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la commande.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Paiement et commande"
    >
      <div className="relative w-full max-w-lg rounded-3xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#141722] p-6 sm:p-8 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="absolute right-4 top-4 rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-5 w-5" />
        </button>

        {confirmation ? (
          <div className="space-y-4">
            <CheckCircle2 className="h-10 w-10 text-[#D4AF37]" />
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {isFree ? 'Inscription confirmée' : 'Commande enregistrée — en attente de vérification'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {confirmation.instructions}
            </p>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#141722] p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Référence</span>
                <span className="font-mono text-xs text-slate-900 dark:text-white">
                  {confirmation.paymentReference}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Moyen choisi</span>
                <span className="font-medium text-slate-900 dark:text-white">
                  {confirmation.providerLabel}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Total commande</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                  {formatUsd(confirmation.amountUsd)}
                </span>
              </div>
              <div className="flex justify-between text-xs pt-2 border-t border-slate-200 dark:border-slate-800">
                <span className="text-slate-500">Commission KONGO DIGITAL (10 %)</span>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                  {formatUsd(confirmation.commissionUsd)}
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-slate-500">Revenu net vendeur (90 %)</span>
                <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {formatUsd(confirmation.sellerNetUsd)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-full kd-airbnb-cta px-5 py-3 text-sm font-semibold text-white transition-transform active:scale-[0.98]"
            >
              Fermer et suivre dans mon espace
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <p className="text-xs font-medium text-[#1668E3] dark:text-[#60A5FA]">Commande sécurisée</p>
              <h2 className="mt-1 text-xl font-bold text-[#222222] dark:text-white">
                {item.itemTitle}
              </h2>
              <p className="text-xs text-[#6A6A6A] dark:text-slate-400">Vendeur : {item.sellerName}</p>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#141722] p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-600 dark:text-slate-400">Prix affiché</span>
                <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {isFree ? 'Gratuit' : formatUsd(amountUsd)}
                </span>
              </div>
              {!isFree && (
                <>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">Commission plateforme (10 %)</span>
                    <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatUsd(commissionUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">Revenu net vendeur (90 %)</span>
                    <span className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {formatUsd(sellerNetUsd)}
                    </span>
                  </div>
                </>
              )}
            </div>

            {!isFree && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                    Moyen de paiement
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {PAYMENT_METHODS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setProvider(m.id)}
                        className={`rounded-2xl border px-3.5 py-2.5 text-left transition-colors ${
                          provider === m.id
                            ? 'border-[#1668E3] bg-[#1668E3]/10 text-[#1668E3] dark:text-[#60A5FA]'
                            : 'border-[#DDDDDD] dark:border-slate-700 text-[#222222] dark:text-slate-300 hover:bg-[#F7F7F7] dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <p className="text-xs font-semibold">{m.label}</p>
                        <p className="text-[11px] text-slate-500 truncate">{m.kind}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Code pays (ex: CD, CI, SN, CM)
                  </label>
                  <input
                    type="text"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value.toUpperCase().slice(0, 6))}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161924] px-3.5 py-2 text-sm font-mono text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Instructions / brief (optionnel)
              </label>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                placeholder="Précisez vos attentes ou votre délai souhaité..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161924] px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none resize-none"
              />
            </div>

            {!isFree && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-300/60 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <p>
                  Aucune fausse confirmation : votre commande reste en attente jusqu’à validation
                  vérifiée par le webhook signé du prestataire de paiement (ou par un administrateur).
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-full kd-airbnb-cta px-5 py-3.5 text-sm font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-60"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{isFree ? 'Valider mon inscription gratuite' : 'Initier la commande'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
