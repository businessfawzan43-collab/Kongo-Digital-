import React, { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  MessageCircle,
  MessageSquare,
  Pencil,
  Plus,
  Quote,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../lib/firebase';
import {
  type ExperienceItem,
  PROFESSIONAL_CATEGORIES,
  type ProjectItem,
  type PublicProfile,
  type ServiceDoc,
  type TestimonialItem,
} from '../../lib/types';
import { formatUsd, sanitizeUrl, uploadFileToServer } from '../../lib/utils';
import { SafeAvatar } from '../ui/SafeImage';

interface PortfolioViewProps {
  targetUsername?: string | null;
  onContactUser: (uid: string, name: string) => void;
}

export const PortfolioView: React.FC<PortfolioViewProps> = ({ targetUsername, onContactUser }) => {
  const { publicProfile, isAdmin, refreshProfile } = useAuth();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [userServices, setUserServices] = useState<ServiceDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [confirmResetPortfolio, setConfirmResetPortfolio] = useState(false);
  const [confirmDeleteServiceId, setConfirmDeleteServiceId] = useState<string | null>(null);

  // Edit drafts
  const [displayName, setDisplayName] = useState('');
  const [category, setCategory] = useState<string>(PROFESSIONAL_CATEGORIES[0]);
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [bio, setBio] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [availableForHire, setAvailableForHire] = useState(false);
  const [experiences, setExperiences] = useState<ExperienceItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [testimonials, setTestimonials] = useState<TestimonialItem[]>([]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        let loaded: PublicProfile | null = null;
        if (targetUsername) {
          const snap = await getDocs(
            query(collection(db, 'publicProfiles'), where('username', '==', targetUsername), limit(1))
          );
          if (!snap.empty) {
            loaded = snap.docs[0].data() as PublicProfile;
          }
        } else if (publicProfile) {
          loaded = publicProfile;
        }
        if (!active) return;
        setProfile(loaded);

        if (loaded) {
          setDisplayName(loaded.displayName || '');
          setCategory(loaded.category || PROFESSIONAL_CATEGORIES[0]);
          setCity(loaded.city || '');
          setCountry(loaded.country || '');
          setPhotoUrl(loaded.photoUrl || '');
          setBio(loaded.bio || '');
          setWebsiteUrl(loaded.websiteUrl || '');
          setSkillsText((loaded.skills || []).join(', '));
          setAvailableForHire(Boolean(loaded.availableForHire));
          setExperiences(loaded.experiences || []);
          setProjects(loaded.projects || []);
          setTestimonials(loaded.testimonials || []);

          const sSnap = await getDocs(
            query(collection(db, 'services'), where('providerId', '==', loaded.uid), limit(12))
          );
          if (active) {
            setUserServices(
              sSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ServiceDoc, 'id'>) }))
            );
          }

          if (publicProfile && publicProfile.uid !== loaded.uid) {
            try {
              await updateDoc(doc(db, 'publicProfiles', loaded.uid), {
                viewsCount: increment(1),
                updatedAt: serverTimestamp(),
              });
            } catch {
              // ignore view counter errors
            }
          }
        }
      } catch (err) {
        console.error('Portfolio load error:', err);
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [targetUsername, publicProfile]);

  const isOwn = Boolean(publicProfile && profile && publicProfile.uid === profile.uid);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setErrorNotice(null);
    try {
      const up = await uploadFileToServer(file);
      setPhotoUrl(up.url);
    } catch (err) {
      setErrorNotice(err instanceof Error ? err.message : 'Erreur lors du téléversement de la photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSave = async () => {
    if (!publicProfile || !isOwn) return;
    const cleanName = displayName.trim();
    if (cleanName.length < 2) {
      setErrorNotice('Le nom affiché doit contenir au moins 2 caractères.');
      return;
    }
    setSaving(true);
    setErrorNotice(null);
    try {
      const cleanCategory = category.trim() || PROFESSIONAL_CATEGORIES[0];
      const cleanCity = city.trim();
      const cleanCountry = country.trim();
      const cleanPhoto = sanitizeUrl(photoUrl);
      const cleanBio = bio.trim();
      const cleanWebsite = sanitizeUrl(websiteUrl);
      const skills = skillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 25);
      const cleanExperiences = experiences.filter((e) => e.role.trim()).slice(0, 20);
      const cleanProjects = projects.filter((p) => p.title.trim()).slice(0, 24);
      const cleanTestimonials = testimonials.filter((t) => t.author.trim() && t.quote.trim()).slice(0, 20);
      await updateDoc(doc(db, 'publicProfiles', publicProfile.uid), {
        displayName: cleanName,
        category: cleanCategory,
        city: cleanCity,
        country: cleanCountry,
        photoUrl: cleanPhoto,
        bio: cleanBio,
        websiteUrl: cleanWebsite,
        skills,
        availableForHire,
        experiences: cleanExperiences,
        projects: cleanProjects,
        testimonials: cleanTestimonials,
        updatedAt: serverTimestamp(),
      });
      await refreshProfile();
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              displayName: cleanName,
              category: cleanCategory,
              city: cleanCity,
              country: cleanCountry,
              photoUrl: cleanPhoto,
              bio: cleanBio,
              websiteUrl: cleanWebsite,
              skills,
              availableForHire,
              experiences: cleanExperiences,
              projects: cleanProjects,
              testimonials: cleanTestimonials,
            }
          : prev
      );
      setEditing(false);
      setSavedNotice('Portfolio mis à jour avec succès.');
      window.setTimeout(() => setSavedNotice(null), 3000);
    } catch (err) {
      console.error('Save portfolio error:', err);
      setErrorNotice('Impossible d’enregistrer le portfolio. Vérifiez votre connexion et que votre e-mail est vérifié.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPortfolio = async () => {
    if (!publicProfile || !isOwn) return;
    setSaving(true);
    setErrorNotice(null);
    try {
      await updateDoc(doc(db, 'publicProfiles', publicProfile.uid), {
        bio: '',
        websiteUrl: '',
        skills: [],
        availableForHire: false,
        experiences: [],
        projects: [],
        testimonials: [],
        updatedAt: serverTimestamp(),
      });
      await refreshProfile();
      setBio('');
      setWebsiteUrl('');
      setSkillsText('');
      setAvailableForHire(false);
      setExperiences([]);
      setProjects([]);
      setTestimonials([]);
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              bio: '',
              websiteUrl: '',
              skills: [],
              availableForHire: false,
              experiences: [],
              projects: [],
              testimonials: [],
            }
          : prev
      );
      setConfirmResetPortfolio(false);
      setEditing(false);
      setSavedNotice('Contenu du portfolio vidé avec succès.');
      window.setTimeout(() => setSavedNotice(null), 3000);
    } catch (err) {
      console.error('Reset portfolio error:', err);
      setErrorNotice('Impossible de vider le portfolio pour le moment.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteUserService = async (serviceId: string) => {
    try {
      await deleteDoc(doc(db, 'services', serviceId));
      setUserServices((prev) => prev.filter((s) => s.id !== serviceId));
      setConfirmDeleteServiceId(null);
      setSavedNotice('Service supprimé.');
      window.setTimeout(() => setSavedNotice(null), 3000);
    } catch (err) {
      console.error('Delete service from portfolio error:', err);
      setErrorNotice('Impossible de supprimer ce service.');
    }
  };

  const shareUrl = profile ? `${window.location.origin}/?profil=${profile.username}` : '';
  const whatsappShareUrl = profile
    ? `https://wa.me/?text=${encodeURIComponent(
        `Découvrez le portfolio professionnel de ${profile.displayName} (${profile.category}) sur KONGO DIGITAL : ${shareUrl}`
      )}`
    : '#';

  const copyLink = async () => {
    if (!profile) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  if (loading) {
    return <div className="h-64 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] animate-pulse" />;
  }

  if (!profile) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Profil introuvable. Connectez-vous pour créer et personnaliser votre portfolio public.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {savedNotice && (
        <div className="rounded-xl border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          {savedNotice}
        </div>
      )}

      {errorNotice && (
        <div className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
          {errorNotice}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6">
          <div className="flex items-start gap-5">
            <SafeAvatar
              src={profile.photoUrl}
              name={profile.displayName}
              className="h-20 w-20 rounded-2xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
              fallbackClassName="h-20 w-20 rounded-2xl bg-[#2563EB]/15 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center text-2xl font-bold shrink-0"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                  {profile.displayName}
                </h1>
                {profile.verified && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#D4AF37]">
                    <CheckCircle2 className="h-4 w-4" /> Vérifié
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {profile.category} · {profile.city}, {profile.country}
                {profile.availableForHire ? ' · Disponible pour missions' : ''}
              </p>
              <p className="mt-1 font-mono text-xs text-[#2563EB] dark:text-[#60A5FA]">
                kongodigital.com/profil/{profile.username}
              </p>
              <p className="mt-2 text-xs text-slate-500 tabular-nums">
                {profile.followersCount} abonnés · {profile.viewsCount} vues portfolio
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={copyLink}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Copy className="h-3.5 w-3.5" />
              {copied ? 'Lien copié' : 'Copier l’URL'}
            </button>
            <a
              href={whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#16A34A]/40 bg-[#16A34A]/10 px-3.5 py-2 text-xs font-semibold text-[#15803D] dark:text-[#4ADE80] hover:bg-[#16A34A]/20"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              WhatsApp
            </a>
            {isOwn ? (
              <button
                type="button"
                onClick={() => setEditing(!editing)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                <Pencil className="h-3.5 w-3.5" />
                {editing ? 'Annuler' : 'Modifier'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onContactUser(profile.uid, profile.displayName)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Contacter
              </button>
            )}
          </div>
        </div>

        {editing ? (
          <div className="mt-6 space-y-5 border-t border-slate-200 dark:border-slate-800 pt-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              <SafeAvatar
                src={photoUrl}
                name={displayName || profile.displayName}
                className="h-16 w-16 rounded-2xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                fallbackClassName="h-16 w-16 rounded-2xl bg-[#2563EB]/15 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center text-lg font-bold shrink-0"
              />
              <div className="flex flex-wrap items-center gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                  {uploadingPhoto ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                  <span>{photoUrl ? 'Changer la photo' : 'Importer une photo'}</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoUpload} className="hidden" />
                </label>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => setPhotoUrl('')}
                    className="inline-flex items-center gap-1 rounded-xl border border-red-200 dark:border-red-900/60 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400"
                  >
                    <X className="h-3.5 w-3.5" /> Retirer
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">Nom affiché</label>
                <input
                  type="text"
                  minLength={2}
                  maxLength={100}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Métier / Catégorie</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141722] px-3.5 py-2 text-sm"
                >
                  {PROFESSIONAL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Ville</label>
                <input
                  type="text"
                  maxLength={80}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Pays</label>
                <input
                  type="text"
                  maxLength={80}
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1.5">Présentation</label>
              <textarea
                rows={3}
                maxLength={1200}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1.5">Site web / lien pro</label>
                <input
                  type="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1.5">Compétences (séparées par virgule)</label>
                <input
                  type="text"
                  value={skillsText}
                  onChange={(e) => setSkillsText(e.target.value)}
                  placeholder="Branding, React, Montage vidéo, SEO..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={availableForHire}
                onChange={(e) => setAvailableForHire(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
              />
              Afficher que je suis disponible pour de nouvelles missions / collaborations
            </label>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold">Projets & réalisations</span>
                <button
                  type="button"
                  onClick={() =>
                    setProjects((p) => [...p, { title: '', description: '', url: '' }])
                  }
                  className="inline-flex items-center gap-1 text-xs text-[#2563EB]"
                >
                  <Plus className="h-3.5 w-3.5" /> Ajouter un projet
                </button>
              </div>
              <div className="space-y-2">
                {projects.map((proj, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      value={proj.title}
                      onChange={(e) =>
                        setProjects((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x))
                        )
                      }
                      placeholder="Titre du projet"
                      className="sm:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                    />
                    <input
                      value={proj.description}
                      onChange={(e) =>
                        setProjects((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))
                        )
                      }
                      placeholder="Brève description"
                      className="sm:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                    />
                    <input
                      value={proj.url}
                      onChange={(e) =>
                        setProjects((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x))
                        )
                      }
                      placeholder="https://..."
                      className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setProjects((prev) => prev.filter((_, i) => i !== idx))}
                      className="sm:col-span-1 flex items-center justify-center text-red-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold">Expériences</span>
                <button
                  type="button"
                  onClick={() =>
                    setExperiences((p) => [...p, { role: '', company: '', period: '', summary: '' }])
                  }
                  className="inline-flex items-center gap-1 text-xs text-[#2563EB]"
                >
                  <Plus className="h-3.5 w-3.5" /> Ajouter
                </button>
              </div>
              <div className="space-y-2">
                {experiences.map((exp, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      value={exp.role}
                      onChange={(e) =>
                        setExperiences((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, role: e.target.value } : x))
                        )
                      }
                      placeholder="Poste"
                      className="sm:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                    />
                    <input
                      value={exp.company}
                      onChange={(e) =>
                        setExperiences((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, company: e.target.value } : x))
                        )
                      }
                      placeholder="Entreprise / Client"
                      className="sm:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                    />
                    <input
                      value={exp.period}
                      onChange={(e) =>
                        setExperiences((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, period: e.target.value } : x))
                        )
                      }
                      placeholder="2023 - 2026"
                      className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setExperiences((prev) => prev.filter((_, i) => i !== idx))}
                      className="sm:col-span-1 flex items-center justify-center text-red-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold">Témoignages clients</span>
                <button
                  type="button"
                  onClick={() =>
                    setTestimonials((t) => [...t, { author: '', role: '', quote: '' }])
                  }
                  className="inline-flex items-center gap-1 text-xs text-[#2563EB]"
                >
                  <Plus className="h-3.5 w-3.5" /> Ajouter un témoignage
                </button>
              </div>
              <div className="space-y-2">
                {testimonials.map((item, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      value={item.author}
                      onChange={(e) =>
                        setTestimonials((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, author: e.target.value } : x))
                        )
                      }
                      placeholder="Nom du client"
                      className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                    />
                    <input
                      value={item.role}
                      onChange={(e) =>
                        setTestimonials((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, role: e.target.value } : x))
                        )
                      }
                      placeholder="Fonction / Société"
                      className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                    />
                    <input
                      value={item.quote}
                      onChange={(e) =>
                        setTestimonials((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, quote: e.target.value } : x))
                        )
                      }
                      placeholder="Citation / retour..."
                      className="sm:col-span-5 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setTestimonials((prev) => prev.filter((_, i) => i !== idx))}
                      className="sm:col-span-1 flex items-center justify-center text-red-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || uploadingPhoto}
                className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                Enregistrer mon portfolio
              </button>

              {confirmResetPortfolio ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-red-600 dark:text-red-400 font-medium">Vider tout le portfolio ?</span>
                  <button
                    type="button"
                    onClick={handleResetPortfolio}
                    disabled={saving}
                    className="rounded-xl bg-red-600 px-3 py-2 text-xs font-semibold text-white"
                  >
                    Confirmer
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetPortfolio(false)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs"
                  >
                    Annuler
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetPortfolio(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400 hover:underline"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Vider le contenu du portfolio
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-6 space-y-6 border-t border-slate-200 dark:border-slate-800 pt-6">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">À propos</h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                {profile.bio || 'Aucune présentation renseignée pour le moment.'}
              </p>
              {profile.websiteUrl && (
                <a
                  href={profile.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline"
                >
                  <Globe className="h-3.5 w-3.5" /> {profile.websiteUrl}
                </a>
              )}
            </div>

            {profile.skills && profile.skills.length > 0 && (
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Compétences</h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  {profile.skills.join(' · ')}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Projects & Services */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Réalisations & Projets</h2>
          {(profile.projects || []).length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">Aucun projet ajouté pour le moment.</p>
          ) : (
            <div className="mt-4 space-y-4">
              {(profile.projects || []).map((proj, idx) => (
                <div key={idx} className="border-b border-slate-200 dark:border-slate-800 pb-3 last:border-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-sm text-slate-900 dark:text-white">{proj.title}</p>
                    {proj.url && sanitizeUrl(proj.url) && (
                      <a href={sanitizeUrl(proj.url)} target="_blank" rel="noopener noreferrer" className="text-[#2563EB]">
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{proj.description}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Services proposés</h2>
          {userServices.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">Aucun service actif pour ce profil.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {userServices.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3 last:border-0">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{s.title}</p>
                    <p className="text-xs text-slate-500">{s.category} · {s.deliveryDays} jours</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono text-sm font-bold tabular-nums">{formatUsd(s.priceUsd)}</span>
                    {(isOwn || isAdmin) && (
                      confirmDeleteServiceId === s.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteUserService(s.id)}
                            className="rounded-lg bg-red-600 px-2 py-1 text-[11px] font-semibold text-white"
                          >
                            Confirmer
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteServiceId(null)}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px]"
                          >
                            Annuler
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteServiceId(s.id)}
                          aria-label="Supprimer ce service"
                          className="rounded-lg p-1.5 text-slate-400 hover:text-red-500"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {(profile.experiences || []).length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Expériences</h2>
          <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
            {(profile.experiences || []).map((exp, idx) => (
              <div key={idx} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {exp.role} · <span className="font-normal text-slate-500">{exp.company}</span>
                </p>
                <span className="font-mono text-xs text-slate-500">{exp.period}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {(profile.testimonials || []).length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Témoignages</h2>
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            {(profile.testimonials || []).map((t, idx) => (
              <blockquote
                key={idx}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#141722] p-4 space-y-2"
              >
                <Quote className="h-4 w-4 text-[#D4AF37]" />
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  « {t.quote} »
                </p>
                <footer className="text-xs text-slate-500">
                  <strong className="text-slate-900 dark:text-white">{t.author}</strong>
                  {t.role ? ` · ${t.role}` : ''}
                </footer>
              </blockquote>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
