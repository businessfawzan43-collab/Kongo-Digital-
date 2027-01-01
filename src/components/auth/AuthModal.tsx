import React, { useEffect, useState } from 'react';
import { Camera, CheckCircle2, Loader2, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatAuthError } from '../../lib/firebase';
import { AFRICAN_COUNTRIES, PROFESSIONAL_CATEGORIES } from '../../lib/types';
import { slugifyUsername, uploadFileToServer } from '../../lib/utils';
import { BrandLogo } from '../ui/BrandLogo';
import { SafeAvatar } from '../ui/SafeImage';

interface AuthModalProps {
  onSuccess?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ onSuccess }) => {
  const {
    firebaseUser,
    needsOnboarding,
    authModalOpen,
    authModalMode,
    closeAuthModal,
    loginWithGoogle,
    completeOnboarding,
  } = useAuth();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [username, setUsername] = useState('');
  const [whatsapp, setWhatsapp] = useState('+243 ');
  const [category, setCategory] = useState<string>(PROFESSIONAL_CATEGORIES[0]);
  const [country, setCountry] = useState<string>('RD Congo');
  const [city, setCity] = useState('Kinshasa');
  const [bio, setBio] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const showOnboarding = Boolean(firebaseUser && needsOnboarding);
  const isOpen = authModalOpen || showOnboarding;

  useEffect(() => {
    if (firebaseUser) {
      const parts = (firebaseUser.displayName || '').trim().split(/\s+/);
      if (!firstName && parts[0]) setFirstName(parts[0]);
      if (!lastName && parts.length > 1) setLastName(parts.slice(1).join(' '));
      if (!username && firebaseUser.displayName) {
        setUsername(slugifyUsername(firebaseUser.displayName));
      }
      if (!photoUrl && firebaseUser.photoURL) {
        setPhotoUrl(firebaseUser.photoURL);
      }
    }
  }, [firebaseUser, firstName, lastName, username, photoUrl]);

  if (!isOpen) return null;

  const handleGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const onboardingNeeded = await loginWithGoogle();
      if (!onboardingNeeded && onSuccess) {
        onSuccess();
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploadingPhoto(true);
    try {
      const uploaded = await uploadFileToServer(file);
      setPhotoUrl(uploaded.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du téléversement.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) {
      setError('Veuillez renseigner votre prénom et votre nom.');
      return;
    }
    if (!whatsapp.trim() || whatsapp.trim().length < 7) {
      setError('Veuillez indiquer un numéro WhatsApp valide.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await completeOnboarding({
        firstName,
        lastName,
        username: slugifyUsername(username || `${firstName}-${lastName}`),
        whatsapp,
        category,
        bio,
        country,
        city,
        photoUrl,
      });
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la création du profil.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={showOnboarding ? 'Configurer mon profil professionnel' : 'Connexion à KONGO DIGITAL'}
    >
      <div className="relative w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 sm:p-8 shadow-2xl my-8">
        {!showOnboarding && (
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="Fermer"
            className="absolute right-4 top-4 rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        )}

        <BrandLogo size="lg" showTagline />

        {!showOnboarding ? (
          <div className="mt-6">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {authModalMode === 'signin'
                ? 'Bon retour sur KONGO DIGITAL'
                : 'Rejoindre KONGO DIGITAL'}
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Connectez-vous avec votre compte Google vérifié pour accéder à votre tableau de bord,
              publier vos services, vendre vos produits numériques et gérer votre portfolio.
            </p>

            {error && (
              <div className="mt-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading}
              className="mt-6 flex w-full items-center justify-center gap-3 rounded-xl bg-[#2563EB] px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1H12v2.9h5.35c-.23 1.5-1.74 4.4-5.35 4.4-3.22 0-5.85-2.66-5.85-5.95S8.78 6.5 12 6.5c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.68 3.95 14.54 3 12 3 7.03 3 3 7.03 3 12s4.03 9 9 9c5.2 0 8.65-3.65 8.65-8.8 0-.59-.06-1.04-.3-1.1z"
                  />
                </svg>
              )}
              <span>Continuer avec Google</span>
            </button>

            <div className="mt-5 flex items-start gap-3 border-t border-slate-200 dark:border-slate-800 pt-5 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#D4AF37] mt-0.5" />
              <p className="leading-relaxed">
                Authentification sécurisée avec vérification automatique d’adresse e-mail et
                isolation stricte de vos coordonnées privées (e-mail et WhatsApp).
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleOnboardingSubmit} className="mt-6 space-y-4">
            <div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Compléter votre profil professionnel
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Ces informations créent votre espace membre et votre portfolio public{' '}
                <span className="font-mono text-xs text-[#2563EB] dark:text-[#60A5FA]">
                  kongodigital.com/profil/{slugifyUsername(username || 'votre-nom')}
                </span>
              </p>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <div className="flex items-center gap-4">
              <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                {photoUrl ? (
                  <SafeAvatar
                    src={photoUrl}
                    name={username || firebaseUser?.displayName || 'KD'}
                    className="h-full w-full object-cover"
                    fallbackClassName="h-full w-full bg-[#191E3B] text-[#FFD43B] flex items-center justify-center text-sm font-bold"
                  />
                ) : (
                  <Camera className="h-6 w-6 text-slate-400" />
                )}
              </div>
              <label className="cursor-pointer rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                {uploadingPhoto ? 'Téléversement...' : 'Importer une photo'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Prénom
                </label>
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161924] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nom
                </label>
                <input
                  type="text"
                  required
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161924] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Identifiant URL portfolio
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ex: patrick-kabasele"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161924] px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Numéro WhatsApp (privé)
                </label>
                <input
                  type="tel"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="+243 812 345 678"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161924] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Pays
                </label>
                <select
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161924] px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                >
                  {AFRICAN_COUNTRIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Ville
                </label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Kinshasa"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161924] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Profil professionnel
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161924] px-3 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                >
                  {PROFESSIONAL_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Présentation professionnelle
              </label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                maxLength={1200}
                placeholder="Décrivez votre expertise, vos réalisations et les services que vous proposez..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#161924] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading || uploadingPhoto}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1D4ED8] transition-colors disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              <span>Activer mon compte KONGO DIGITAL</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
