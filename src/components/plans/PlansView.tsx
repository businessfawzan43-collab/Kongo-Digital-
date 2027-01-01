import React from 'react';
import { Check } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { ADMIN_EMAIL, type PlanId } from '../../lib/types';
import type { CheckoutItem } from '../checkout/CheckoutModal';

interface PlansViewProps {
  onCheckout: (item: CheckoutItem) => void;
}

const PLANS: {
  id: PlanId;
  name: string;
  audience: string;
  priceUsd: number;
  highlight?: boolean;
  features: string[];
}[] = [
  {
    id: 'free',
    name: 'Gratuit',
    audience: 'Pour démarrer votre présence digitale',
    priceUsd: 0,
    features: [
      'Création de profil professionnel',
      'Publications sur le réseau social',
      'Portfolio public personnalisé (/profil/nom)',
      'Messagerie privée temps réel',
      'Accès complet à la marketplace',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    audience: 'Pour freelances et créateurs actifs',
    priceUsd: 19,
    highlight: true,
    features: [
      'Statistiques avancées du tableau de bord',
      'Visibilité améliorée dans l’annuaire',
      'Volume de publications élargi',
      'Portfolio personnalisé enrichi',
      'Outils professionnels supplémentaires',
    ],
  },
  {
    id: 'business',
    name: 'Business',
    audience: 'Pour agences, formateurs et équipes',
    priceUsd: 49,
    features: [
      'Gestion avancée des ventes & commissions',
      'Outils marketing & promotion',
      'Statistiques commerciales détaillées',
      'Support prioritaire WhatsApp',
      'Fonctionnalités multi-offres avancées',
    ],
  },
];

export const PlansView: React.FC<PlansViewProps> = ({ onCheckout }) => {
  const { publicProfile, openAuthModal } = useAuth();

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Abonnements KONGO DIGITAL
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Choisissez la formule adaptée à votre rythme de croissance. Renouvellement mensuel transparent.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {PLANS.map((plan) => {
          const isCurrent = publicProfile?.plan === plan.id;
          return (
            <div
              key={plan.id}
              className={`flex flex-col rounded-2xl border p-6 sm:p-8 ${
                plan.highlight
                  ? 'border-[#D4AF37] bg-white dark:bg-[#111420]'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118]'
              }`}
            >
              <p className={`text-xs font-semibold ${plan.highlight ? 'text-[#D4AF37]' : 'text-slate-500'}`}>
                {plan.audience}
              </p>
              <h2 className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{plan.name}</h2>
              <p className="mt-4 font-mono text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                {plan.priceUsd === 0 ? '0 $' : `${plan.priceUsd} $`}
                <span className="text-xs font-sans font-normal text-slate-500"> / mois</span>
              </p>

              <ul className="mt-6 space-y-3 flex-1">
                {plan.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-sm text-slate-600 dark:text-slate-300">
                    <Check className="h-4 w-4 text-[#D4AF37] shrink-0 mt-0.5" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                disabled={isCurrent}
                onClick={() => {
                  if (!publicProfile) {
                    openAuthModal('signup');
                    return;
                  }
                  if (plan.priceUsd === 0) return;
                  onCheckout({
                    itemType: 'subscription',
                    itemId: `plan-${plan.id}`,
                    itemTitle: `Abonnement KONGO DIGITAL ${plan.name} (1 mois)`,
                    sellerId: 'kongo-digital-platform',
                    sellerName: ADMIN_EMAIL,
                    amountUsd: plan.priceUsd,
                  });
                }}
                className={`mt-8 w-full rounded-xl py-3 text-sm font-semibold transition-colors ${
                  isCurrent
                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-default'
                    : plan.highlight
                    ? 'bg-[#D4AF37] text-black hover:bg-[#c29f2e]'
                    : 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                }`}
              >
                {isCurrent ? 'Formule actuelle' : plan.priceUsd === 0 ? 'Incluse dès l’inscription' : `Choisir ${plan.name}`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
