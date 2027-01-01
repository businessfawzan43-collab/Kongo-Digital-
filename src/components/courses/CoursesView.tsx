import React, { useEffect, useState } from 'react';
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
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Award,
  BookOpen,
  CheckCircle2,
  FileText,
  Heart,
  Loader2,
  Pencil,
  PlayCircle,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import type { CourseDoc, CourseModuleDoc, EnrollmentDoc } from '../../lib/types';
import {
  formatDate,
  formatUsd,
  GENERATED_ASSETS,
  sanitizeUrl,
  uploadFileToServer,
} from '../../lib/utils';
import type { CheckoutItem } from '../checkout/CheckoutModal';
import { SafeImage } from '../ui/SafeImage';

interface CoursesViewProps {
  onCheckout: (item: CheckoutItem) => void;
  initialSearch?: string;
}

const FAVORITES_KEY = 'kd_saved_favorites_v1';

export const CoursesView: React.FC<CoursesViewProps> = ({ onCheckout, initialSearch }) => {
  const { publicProfile, isAdmin, openAuthModal } = useAuth();
  const [courses, setCourses] = useState<CourseDoc[]>([]);
  const [enrollments, setEnrollments] = useState<Record<string, EnrollmentDoc>>({});
  const [instructorEnrollments, setInstructorEnrollments] = useState<EnrollmentDoc[]>([]);
  const [tab, setTab] = useState<'catalog' | 'mine' | 'learners'>('catalog');
  const [searchQuery, setSearchQuery] = useState(initialSearch || '');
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
  const [editingCourse, setEditingCourse] = useState<CourseDoc | null>(null);

  // Course viewer / module manager
  const [activeCourse, setActiveCourse] = useState<CourseDoc | null>(null);
  const [modules, setModules] = useState<CourseModuleDoc[]>([]);
  const [showAddModule, setShowAddModule] = useState(false);
  const [editingModule, setEditingModule] = useState<CourseModuleDoc | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmDeleteModuleId, setConfirmDeleteModuleId] = useState<string | null>(null);
  const [certModal, setCertModal] = useState<{ courseTitle: string; certId: string; issuedAt?: string } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  // Create / Edit course form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Développement');
  const [level, setLevel] = useState<CourseDoc['level']>('Débutant');
  const [isFree, setIsFree] = useState(false);
  const [priceUsd, setPriceUsd] = useState('39');
  const [durationLabel, setDurationLabel] = useState('6 heures');
  const [coverUrl, setCoverUrl] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Module form
  const [modTitle, setModTitle] = useState('');
  const [modSummary, setModSummary] = useState('');
  const [modVideoUrl, setModVideoUrl] = useState('');
  const [modPdfUrl, setModPdfUrl] = useState('');
  const [modPdfName, setModPdfName] = useState('');
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [modExercise, setModExercise] = useState('');
  const [modDuration, setModDuration] = useState('25');
  const [savingModule, setSavingModule] = useState(false);

  const showToast = (type: 'error' | 'success', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => setFeedback(null), 3500);
  };

  const loadCourses = async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'courses'), where('active', '==', true), limit(60))
      );
      setCourses(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourseDoc, 'id'>) })));

      if (publicProfile) {
        const [eSnap, iSnap] = await Promise.all([
          getDocs(query(collection(db, 'enrollments'), where('learnerId', '==', publicProfile.uid), limit(50))),
          getDocs(query(collection(db, 'enrollments'), where('instructorId', '==', publicProfile.uid), limit(100))),
        ]);
        const map: Record<string, EnrollmentDoc> = {};
        for (const docSnap of eSnap.docs) {
          const data = { id: docSnap.id, ...(docSnap.data() as Omit<EnrollmentDoc, 'id'>) };
          map[data.courseId] = data;
        }
        setEnrollments(map);
        setInstructorEnrollments(
          iSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EnrollmentDoc, 'id'>) }))
        );
      } else {
        setEnrollments({});
        setInstructorEnrollments([]);
      }
    } catch (err) {
      console.error('Courses load error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCourses();
  }, [publicProfile]);

  const openCourse = async (course: CourseDoc) => {
    setActiveCourse(course);
    setConfirmDeleteId(null);
    try {
      const snap = await getDocs(
        query(collection(db, 'courses', course.id, 'modules'), orderBy('orderIndex', 'asc'), limit(100))
      );
      setModules(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CourseModuleDoc, 'id'>) })));
    } catch (err) {
      console.error('Modules load error:', err);
      setModules([]);
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    try {
      const up = await uploadFileToServer(file);
      setCoverUrl(up.url);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Échec du téléversement de la couverture.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPdf(true);
    try {
      const up = await uploadFileToServer(file);
      setModPdfUrl(up.url);
      setModPdfName(up.originalName);
      showToast('success', `Support importé : ${up.originalName}`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Échec du téléversement du PDF.');
    } finally {
      setUploadingPdf(false);
    }
  };

  const openCreateCourse = () => {
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    setEditingCourse(null);
    setTitle('');
    setDescription('');
    setCategory('Développement');
    setLevel('Débutant');
    setIsFree(false);
    setPriceUsd('39');
    setDurationLabel('6 heures');
    setCoverUrl('');
    setShowCreate(true);
  };

  const openEditCourse = (cr: CourseDoc) => {
    setConfirmDeleteId(null);
    setEditingCourse(cr);
    setTitle(cr.title);
    setDescription(cr.description);
    setCategory(cr.category || 'Développement');
    setLevel(cr.level || 'Débutant');
    setIsFree(Boolean(cr.isFree));
    setPriceUsd(String(cr.isFree ? 39 : cr.priceUsd));
    setDurationLabel(cr.durationLabel || '6 heures');
    setCoverUrl(cr.coverUrl || '');
    setShowCreate(true);
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    setSubmitting(true);
    try {
      const cleanTitle = title.trim();
      const cleanDesc = description.trim();
      const cleanCat = category.trim() || 'Formation';
      const cleanPrice = isFree ? 0 : Math.max(0, Number(priceUsd) || 0);
      const cleanCover = sanitizeUrl(coverUrl);
      const cleanDuration = durationLabel.trim() || '4 heures';

      if (editingCourse) {
        await updateDoc(doc(db, 'courses', editingCourse.id), {
          title: cleanTitle,
          description: cleanDesc,
          category: cleanCat,
          level,
          priceUsd: cleanPrice,
          isFree,
          coverUrl: cleanCover,
          durationLabel: cleanDuration,
          active: editingCourse.active,
          updatedAt: serverTimestamp(),
        });
        if (activeCourse?.id === editingCourse.id) {
          setActiveCourse({
            ...activeCourse,
            title: cleanTitle,
            description: cleanDesc,
            category: cleanCat,
            level,
            priceUsd: cleanPrice,
            isFree,
            coverUrl: cleanCover,
            durationLabel: cleanDuration,
          });
        }
        showToast('success', 'Formation modifiée avec succès.');
      } else {
        await addDoc(collection(db, 'courses'), {
          instructorId: publicProfile.uid,
          instructorName: publicProfile.displayName,
          instructorUsername: publicProfile.username,
          title: cleanTitle,
          description: cleanDesc,
          category: cleanCat,
          level,
          priceUsd: cleanPrice,
          isFree,
          coverUrl: cleanCover,
          durationLabel: cleanDuration,
          studentsCount: 0,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        showToast('success', 'Formation publiée avec succès.');
      }

      setShowCreate(false);
      setEditingCourse(null);
      setTitle('');
      setDescription('');
      setCoverUrl('');
      await loadCourses();
    } catch (err) {
      showToast('error', 'Impossible d’enregistrer cette formation. Vérifiez que votre e-mail est vérifié.');
      handleFirestoreError(err, editingCourse ? OperationType.UPDATE : OperationType.CREATE, 'courses');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteCourse = async (courseId: string) => {
    try {
      await deleteDoc(doc(db, 'courses', courseId));
      setCourses((prev) => prev.filter((c) => c.id !== courseId));
      if (activeCourse?.id === courseId) setActiveCourse(null);
      setConfirmDeleteId(null);
      showToast('success', 'Formation supprimée.');
    } catch (err) {
      console.error('Course delete error:', err);
      showToast('error', 'Impossible de supprimer cette formation.');
    }
  };

  const openAddModule = () => {
    setEditingModule(null);
    setModTitle('');
    setModSummary('');
    setModVideoUrl('');
    setModPdfUrl('');
    setModPdfName('');
    setModExercise('');
    setModDuration('25');
    setShowAddModule(true);
  };

  const openEditModule = (m: CourseModuleDoc) => {
    setConfirmDeleteModuleId(null);
    setEditingModule(m);
    setModTitle(m.title);
    setModSummary(m.summary || '');
    setModVideoUrl(m.videoUrl || '');
    setModPdfUrl(m.pdfUrl || '');
    setModPdfName(m.pdfUrl ? 'Support actuel conservé' : '');
    setModExercise(m.exercisePrompt || '');
    setModDuration(String(m.durationMin || 15));
    setShowAddModule(true);
  };

  const handleSaveModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCourse) return;
    setSavingModule(true);
    try {
      const cleanTitle = modTitle.trim();
      const cleanSummary = modSummary.trim();
      const cleanVideo = sanitizeUrl(modVideoUrl);
      const cleanPdf = sanitizeUrl(modPdfUrl);
      const cleanExercise = modExercise.trim();
      const cleanDuration = Math.max(1, Number(modDuration) || 15);

      if (editingModule) {
        await updateDoc(doc(db, 'courses', activeCourse.id, 'modules', editingModule.id), {
          title: cleanTitle,
          summary: cleanSummary,
          videoUrl: cleanVideo,
          pdfUrl: cleanPdf,
          exercisePrompt: cleanExercise,
          durationMin: cleanDuration,
        });
        showToast('success', 'Module modifié avec succès.');
      } else {
        await addDoc(collection(db, 'courses', activeCourse.id, 'modules'), {
          title: cleanTitle,
          summary: cleanSummary,
          videoUrl: cleanVideo,
          pdfUrl: cleanPdf,
          exercisePrompt: cleanExercise,
          orderIndex: modules.length,
          durationMin: cleanDuration,
          createdAt: serverTimestamp(),
        });
        showToast('success', 'Module ajouté au programme.');
      }

      setEditingModule(null);
      setModTitle('');
      setModSummary('');
      setModVideoUrl('');
      setModPdfUrl('');
      setModPdfName('');
      setModExercise('');
      setShowAddModule(false);
      await openCourse(activeCourse);
    } catch (err) {
      console.error('Module save error:', err);
      showToast('error', 'Erreur lors de l’enregistrement du module.');
    } finally {
      setSavingModule(false);
    }
  };

  const handleDeleteModule = async (moduleId: string) => {
    if (!activeCourse) return;
    try {
      await deleteDoc(doc(db, 'courses', activeCourse.id, 'modules', moduleId));
      setConfirmDeleteModuleId(null);
      showToast('success', 'Module retiré.');
      await openCourse(activeCourse);
    } catch (err) {
      console.error('Module delete error:', err);
      showToast('error', 'Impossible de supprimer ce module.');
    }
  };

  const enrollFree = async (course: CourseDoc) => {
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    const id = `${publicProfile.uid}_${course.id}`;
    try {
      await setDoc(doc(db, 'enrollments', id), {
        learnerId: publicProfile.uid,
        courseId: course.id,
        instructorId: course.instructorId,
        learnerName: publicProfile.displayName,
        courseTitle: course.title,
        completedModuleIds: [],
        progressPercent: 0,
        certificateIssued: false,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'courses', course.id), {
        studentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      showToast('success', 'Inscription confirmée. Bon apprentissage !');
      await loadCourses();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'enrollments');
    }
  };

  const toggleModuleComplete = async (course: CourseDoc, moduleId: string) => {
    const enr = enrollments[course.id];
    if (!enr) return;
    const set = new Set(enr.completedModuleIds || []);
    if (set.has(moduleId)) set.delete(moduleId);
    else set.add(moduleId);
    const updatedList = Array.from(set);
    const percent = modules.length > 0 ? Math.round((updatedList.length / modules.length) * 100) : 0;
    const isCompleted = percent >= 100 && modules.length > 0;
    const certId = isCompleted
      ? enr.certificateId || `KD-CERT-${course.id.slice(0, 6).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`
      : enr.certificateId || '';

    try {
      await updateDoc(doc(db, 'enrollments', enr.id), {
        completedModuleIds: updatedList,
        progressPercent: percent,
        certificateIssued: isCompleted,
        certificateId: certId,
        status: isCompleted ? 'completed' : 'active',
        updatedAt: serverTimestamp(),
      });
      setEnrollments((prev) => ({
        ...prev,
        [course.id]: {
          ...enr,
          completedModuleIds: updatedList,
          progressPercent: percent,
          certificateIssued: isCompleted,
          certificateId: certId,
          status: isCompleted ? 'completed' : 'active',
        },
      }));
      if (isCompleted) {
        setCertModal({
          courseTitle: course.title,
          certId,
          issuedAt: new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' }).format(new Date()),
        });
      }
    } catch (err) {
      console.error('Progress update error:', err);
    }
  };

  const filteredCourses = courses.filter((cr) => {
    if (tab === 'mine' && publicProfile) {
      const isEnrolled = Boolean(enrollments[cr.id]);
      const isInstructor = cr.instructorId === publicProfile.uid;
      if (!isEnrolled && !isInstructor) return false;
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      cr.title.toLowerCase().includes(q) ||
      cr.description.toLowerCase().includes(q) ||
      cr.category.toLowerCase().includes(q) ||
      cr.instructorName.toLowerCase().includes(q)
    );
  });

  const activeEnrollment = activeCourse ? enrollments[activeCourse.id] : undefined;
  const isInstructorOfActive = Boolean(
    publicProfile && activeCourse && (publicProfile.uid === activeCourse.instructorId || isAdmin)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Formations en ligne
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Créez des modules vidéo/PDF, suivez vos apprenants et délivrez des certificats de réussite.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateCourse}
          className="inline-flex items-center gap-2 rounded-full kd-yellow-cta px-5 py-2.5 text-xs font-bold whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Créer une formation
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
              : 'border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {activeCourse ? (
        <div className="space-y-6">
          <button
            type="button"
            onClick={() => setActiveCourse(null)}
            className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline"
          >
            ← Retour au catalogue des formations
          </button>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#D4AF37]">
                  {activeCourse.category} · {activeCourse.level} · {activeCourse.durationLabel || 'À votre rythme'}
                </p>
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
                  {activeCourse.title}
                </h2>
                <p className="text-xs text-slate-500">
                  Par {activeCourse.instructorName} · {activeCourse.studentsCount} apprenant(s)
                </p>
                <p className="pt-1 text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
                  {activeCourse.description}
                </p>
              </div>
              <div className="shrink-0 flex flex-col sm:items-end gap-2">
                <p className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                  {activeCourse.isFree ? 'Gratuit' : formatUsd(activeCourse.priceUsd)}
                </p>
                {isInstructorOfActive ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={openAddModule}
                      className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                    >
                      Ajouter un module
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditCourse(activeCourse)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-[#191E3B] dark:text-[#FFD43B] hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Modifier
                    </button>
                    {confirmDeleteId === activeCourse.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDeleteCourse(activeCourse.id)}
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
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(activeCourse.id)}
                        className="rounded-xl border border-red-300 dark:border-red-900/60 p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                        aria-label="Supprimer la formation"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ) : activeEnrollment ? (
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    Progression : {activeEnrollment.progressPercent}%
                  </span>
                ) : activeCourse.isFree ? (
                  <button
                    type="button"
                    onClick={() => enrollFree(activeCourse)}
                    className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                  >
                    S’inscrire gratuitement
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      onCheckout({
                        itemType: 'course',
                        itemId: activeCourse.id,
                        itemTitle: activeCourse.title,
                        sellerId: activeCourse.instructorId,
                        sellerName: activeCourse.instructorName,
                        amountUsd: activeCourse.priceUsd,
                      })
                    }
                    className="rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                  >
                    Acheter cette formation
                  </button>
                )}
              </div>
            </div>

            {activeEnrollment && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    Avancement du parcours ({activeEnrollment.completedModuleIds?.length || 0} / {modules.length} module{modules.length > 1 ? 's' : ''})
                  </span>
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    {activeEnrollment.progressPercent}%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#D4AF37] transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(0, activeEnrollment.progressPercent))}%` }}
                  />
                </div>
              </div>
            )}

            {activeEnrollment?.certificateIssued && (
              <div className="rounded-xl border border-[#D4AF37]/40 bg-[#D4AF37]/10 p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Award className="h-5 w-5 text-[#D4AF37]" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    Félicitations ! Votre certificat de réussite est prêt.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setCertModal({
                      courseTitle: activeCourse.title,
                      certId: activeEnrollment.certificateId || 'KD-CERT',
                      issuedAt: formatDate(activeEnrollment.updatedAt),
                    })
                  }
                  className="rounded-lg bg-[#D4AF37] px-3.5 py-2 text-xs font-semibold text-black hover:bg-[#c6a02c]"
                >
                  Voir le certificat
                </button>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Programme ({modules.length} module{modules.length > 1 ? 's' : ''})
            </h3>
            {modules.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">
                Aucun module ajouté pour le moment.
              </div>
            ) : (
              modules.map((m, i) => {
                const done = activeEnrollment?.completedModuleIds?.includes(m.id);
                return (
                  <div
                    key={m.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {String(i + 1).padStart(2, '0')}. {m.title}
                      </p>
                      <p className="text-xs text-slate-500">{m.durationMin} min · {m.summary}</p>
                      <div className="flex flex-wrap gap-3 pt-1 text-xs">
                        {m.videoUrl && (
                          <a href={m.videoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#2563EB] dark:text-[#60A5FA] hover:underline">
                            <PlayCircle className="h-3.5 w-3.5" /> Regarder la vidéo
                          </a>
                        )}
                        {m.pdfUrl && (
                          <a href={m.pdfUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[#7C3AED] dark:text-[#A78BFA] hover:underline">
                            <FileText className="h-3.5 w-3.5" /> Télécharger le support
                          </a>
                        )}
                      </div>
                      {m.exercisePrompt && (
                        <p className="text-xs text-slate-600 dark:text-slate-400 pt-1">
                          Exercice pratique : {m.exercisePrompt}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {activeEnrollment && (
                        <button
                          type="button"
                          onClick={() => toggleModuleComplete(activeCourse, m.id)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                            done
                              ? 'bg-emerald-600 text-white'
                              : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {done ? 'Terminé' : 'Marquer terminé'}
                        </button>
                      )}
                      {isInstructorOfActive && (
                        confirmDeleteModuleId === m.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteModule(m.id)}
                              className="rounded-xl bg-red-600 px-2.5 py-1.5 text-[11px] font-semibold text-white"
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteModuleId(null)}
                              className="rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px]"
                            >
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModule(m)}
                              aria-label="Modifier le module"
                              className="rounded-xl border border-slate-300 dark:border-slate-700 p-2 text-[#191E3B] dark:text-[#FFD43B] hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteModuleId(m.id)}
                              aria-label="Supprimer le module"
                              className="rounded-xl border border-slate-300 dark:border-slate-700 p-2 text-slate-500 hover:text-red-500 hover:border-red-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1 rounded-full bg-white dark:bg-[#141722] border border-[#EBEBEB] dark:border-slate-800 p-1">
              <button
                type="button"
                onClick={() => setTab('catalog')}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                  tab === 'catalog'
                    ? 'bg-[#191E3B] dark:bg-white text-white dark:text-[#191E3B]'
                    : 'text-[#6A6A6A] dark:text-slate-400'
                }`}
              >
                Catalogue ({courses.length})
              </button>
              {publicProfile && (
                <>
                  <button
                    type="button"
                    onClick={() => setTab('mine')}
                    className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-colors ${
                      tab === 'mine'
                        ? 'bg-[#191E3B] dark:bg-white text-white dark:text-[#191E3B]'
                        : 'text-[#6A6A6A] dark:text-slate-400'
                    }`}
                  >
                    Mes cours
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('learners')}
                    className={`rounded-full px-4 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      tab === 'learners'
                        ? 'bg-[#191E3B] dark:bg-white text-white dark:text-[#191E3B]'
                        : 'text-[#6A6A6A] dark:text-slate-400'
                    }`}
                  >
                    <Users className="h-3.5 w-3.5" />
                    Mes apprenants ({instructorEnrollments.length})
                  </button>
                </>
              )}
            </div>

            {tab !== 'learners' && (
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#6A6A6A]" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher une formation..."
                  className="w-full rounded-full border border-[#DDDDDD] dark:border-slate-700 bg-white dark:bg-[#141722] pl-9 pr-4 py-2 text-xs kd-search-shadow focus:outline-none"
                />
              </div>
            )}
          </div>

          {tab === 'learners' ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] overflow-hidden">
              {instructorEnrollments.length === 0 ? (
                <div className="p-10 text-center">
                  <Users className="mx-auto h-8 w-8 text-slate-400" />
                  <p className="mt-3 text-sm text-slate-500">
                    Aucun apprenant inscrit à vos formations pour le moment.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {instructorEnrollments.map((enr) => (
                    <div key={enr.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {enr.learnerName || 'Apprenant'} · <span className="font-normal text-slate-500">{enr.courseTitle || 'Formation'}</span>
                        </p>
                        <p className="text-xs text-slate-500">
                          {enr.completedModuleIds?.length || 0} module(s) validé(s) · Mis à jour : {formatDate(enr.updatedAt)}
                        </p>
                      </div>
                      <div className="flex items-center gap-4 shrink-0 w-full sm:w-auto">
                        <div className="flex-1 sm:w-36 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#2563EB]"
                            style={{ width: `${Math.min(100, Math.max(0, enr.progressPercent))}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums w-10 text-right">
                          {enr.progressPercent}%
                        </span>
                        {enr.certificateIssued && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#D4AF37]">
                            <Award className="h-3.5 w-3.5" /> Certifié
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-64 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] animate-pulse" />
              ))}
            </div>
          ) : filteredCourses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center">
              <BookOpen className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">
                {tab === 'mine'
                  ? 'Vous n’êtes inscrit à aucune formation et n’en avez encore créé aucune.'
                  : 'Aucune formation publiée pour le moment.'}
              </p>
              <button
                type="button"
                onClick={openCreateCourse}
                className="mt-4 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
              >
                Lancer ma première formation
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
              {filteredCourses.map((cr) => {
                const myEnr = enrollments[cr.id];
                const fav = favorites.has(`crs_${cr.id}`);
                const canManage = Boolean(publicProfile && (publicProfile.uid === cr.instructorId || isAdmin));
                return (
                  <article
                    key={cr.id}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#141722] kd-card-shadow"
                  >
                    <div className="relative aspect-[4/3] overflow-hidden bg-[#FFF8DC] dark:bg-slate-900 kd-image-shine">
                      <button
                        type="button"
                        onClick={() => openCourse(cr)}
                        className="h-full w-full block text-left"
                      >
                        <SafeImage
                          src={cr.coverUrl}
                          fallbackSrc={GENERATED_ASSETS.courseDev}
                          alt={cr.title}
                          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const key = `crs_${cr.id}`;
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
                        }}
                        aria-label={fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                        className="absolute right-3 top-3 p-1.5 rounded-full bg-black/35 hover:bg-black/55 text-white transition-colors"
                      >
                        <Heart className={`h-4 w-4 ${fav ? 'fill-[#FF385C] text-[#FF385C]' : ''}`} />
                      </button>
                    </div>
                    <div className="flex flex-1 flex-col p-5">
                      <p className="text-xs text-[#6A6A6A] dark:text-slate-400">
                        {cr.category} · {cr.level} · {cr.studentsCount} apprenant(s)
                      </p>
                      <h3 className="mt-1 text-[16px] font-semibold text-[#222222] dark:text-white line-clamp-1">
                        {cr.title}
                      </h3>
                      <p className="mt-1.5 text-sm text-[#6A6A6A] dark:text-slate-400 line-clamp-2 flex-1">
                        {cr.description}
                      </p>
                      {myEnr && (
                        <div className="mt-3 space-y-1">
                          <div className="h-1.5 w-full rounded-full bg-[#EBEBEB] dark:bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#1668E3]"
                              style={{ width: `${Math.min(100, Math.max(0, myEnr.progressPercent))}%` }}
                            />
                          </div>
                          <p className="text-[11px] font-medium text-[#1668E3] dark:text-[#60A5FA] tabular-nums">
                            Progression : {myEnr.progressPercent}%
                          </p>
                        </div>
                      )}

                      {canManage && (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FFFDF4] dark:bg-slate-900/70 border border-[#EBEBEB] dark:border-slate-800 px-3 py-2">
                          {confirmDeleteId === cr.id ? (
                            <div className="flex items-center gap-2 w-full justify-between">
                              <span className="text-[11px] font-medium text-red-600 dark:text-red-400">Supprimer ?</span>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCourse(cr.id)}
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
                                onClick={() => openEditCourse(cr)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#191E3B] dark:text-[#FFD43B] hover:underline"
                              >
                                <Pencil className="h-3.5 w-3.5" /> Modifier
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(cr.id)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 dark:text-red-400 hover:underline"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Supprimer
                              </button>
                            </>
                          )}
                        </div>
                      )}

                      <div className="mt-4 flex items-center justify-between border-t border-[#EBEBEB] dark:border-slate-800 pt-3.5">
                        <span className="font-mono text-base font-bold text-[#222222] dark:text-white tabular-nums">
                          {cr.isFree ? 'Gratuit' : formatUsd(cr.priceUsd)}
                        </span>
                        <button
                          type="button"
                          onClick={() => openCourse(cr)}
                          className="rounded-full kd-airbnb-cta px-4 py-2 text-xs font-semibold text-white"
                        >
                          Ouvrir
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Create / Edit Course Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveCourse}
            className="relative w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 sm:p-8 space-y-4 my-8"
          >
            <button
              type="button"
              onClick={() => {
                setShowCreate(false);
                setEditingCourse(null);
              }}
              className="absolute right-4 top-4 rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {editingCourse ? 'Modifier la formation' : 'Nouvelle formation en ligne'}
            </h2>
            <input
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Titre de la formation"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm"
            />
            <textarea
              required
              minLength={10}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Objectifs pédagogiques et compétences acquises..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm resize-none"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Catégorie"
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              />
              <select
                value={level}
                onChange={(e) => setLevel(e.target.value as CourseDoc['level'])}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141722] px-3 py-2 text-sm"
              >
                <option value="Débutant">Débutant</option>
                <option value="Intermédiaire">Intermédiaire</option>
                <option value="Avancé">Avancé</option>
                <option value="Tous niveaux">Tous niveaux</option>
              </select>
            </div>
            <div className="flex items-center justify-between gap-4">
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input type="checkbox" checked={isFree} onChange={(e) => setIsFree(e.target.checked)} />
                Formation gratuite
              </label>
              {!isFree && (
                <input
                  type="number"
                  min="1"
                  step="0.5"
                  value={priceUsd}
                  onChange={(e) => setPriceUsd(e.target.value)}
                  className="w-32 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm font-mono"
                />
              )}
            </div>
            <input
              value={durationLabel}
              onChange={(e) => setDurationLabel(e.target.value)}
              placeholder="Durée estimée (ex: 6 heures)"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
            />
            <div className="space-y-2">
              {coverUrl && (
                <div className="relative aspect-[16/7] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
                  <SafeImage src={coverUrl} fallbackSrc={GENERATED_ASSETS.courseDev} alt="Aperçu couverture" className="h-full w-full object-cover" />
                  <button
                    type="button"
                    onClick={() => setCoverUrl('')}
                    className="absolute right-2 top-2 rounded-lg bg-black/70 px-2.5 py-1 text-[11px] text-white"
                  >
                    Retirer
                  </button>
                </div>
              )}
              <label className="cursor-pointer flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-900/50">
                {uploadingCover ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                <span>{coverUrl ? 'Changer la couverture' : 'Importer une couverture (optionnel)'}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleCoverUpload} className="hidden" />
              </label>
              <input
                type="url"
                value={coverUrl}
                onChange={(e) => setCoverUrl(e.target.value)}
                placeholder="Ou coller l’URL https:// d’une image de couverture"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={submitting || uploadingCover}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] px-5 py-3 text-sm font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {editingCourse ? 'Enregistrer les modifications' : 'Publier la formation'}
            </button>
          </form>
        </div>
      )}

      {/* Add / Edit Module Modal */}
      {showAddModule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveModule}
            className="relative w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 space-y-3"
          >
            <button
              type="button"
              onClick={() => {
                setShowAddModule(false);
                setEditingModule(null);
              }}
              className="absolute right-4 top-4 rounded-lg p-2 text-slate-500"
            >
              <X className="h-5 w-5" />
            </button>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              {editingModule ? 'Modifier le module' : 'Ajouter un module'}
            </h3>
            <input required value={modTitle} onChange={(e) => setModTitle(e.target.value)} placeholder="Titre du module" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <textarea rows={2} value={modSummary} onChange={(e) => setModSummary(e.target.value)} placeholder="Résumé du module" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm resize-none" />
            <input type="url" value={modVideoUrl} onChange={(e) => setModVideoUrl(e.target.value)} placeholder="URL vidéo (optionnel)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <div className="space-y-2">
              <label className="cursor-pointer flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-900/50">
                {uploadingPdf ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                <span>{modPdfName ? `Support : ${modPdfName}` : 'Importer un PDF ou image de cours (max 5 Mo)'}</span>
                <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={handlePdfUpload} className="hidden" />
              </label>
              <input type="url" value={modPdfUrl} onChange={(e) => setModPdfUrl(e.target.value)} placeholder="Ou coller l’URL d’un document PDF" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            </div>
            <input value={modExercise} onChange={(e) => setModExercise(e.target.value)} placeholder="Exercice pratique (optionnel)" className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <input type="number" min="1" value={modDuration} onChange={(e) => setModDuration(e.target.value)} placeholder="Durée (min)" className="w-32 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm font-mono" />
            <button
              type="submit"
              disabled={savingModule || uploadingPdf}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {savingModule && <Loader2 className="h-4 w-4 animate-spin" />}
              {editingModule ? 'Enregistrer les modifications' : 'Enregistrer le module'}
            </button>
          </form>
        </div>
      )}

      {/* Printable Gold & Black Certificate Modal */}
      {certModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-2xl rounded-2xl border-4 border-[#D4AF37] bg-[#08090D] p-10 text-center text-white space-y-5 shadow-2xl">
            <div className="border border-[#D4AF37]/40 rounded-xl p-8 space-y-4">
              <Award className="mx-auto h-14 w-14 text-[#D4AF37]" />
              <p className="text-xs font-semibold tracking-[0.25em] text-[#D4AF37]">
                CERTIFICAT DE RÉUSSITE · KONGO DIGITAL
              </p>
              <p className="text-xs text-slate-400">
                La plateforme KONGO DIGITAL certifie par la présente que
              </p>
              <h2 className="text-3xl sm:text-4xl font-bold font-display text-white">
                {publicProfile?.displayName}
              </h2>
              <p className="text-sm text-slate-300">
                a complété avec succès l’ensemble des modules et validations de la formation
              </p>
              <p className="text-xl font-semibold text-[#D4AF37]">{certModal.courseTitle}</p>
              <div className="pt-4 border-t border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400 font-mono">
                <span>Réf : {certModal.certId}</span>
                <span>Délivré le : {certModal.issuedAt || new Intl.DateTimeFormat('fr-FR').format(new Date())}</span>
              </div>
            </div>
            <div className="no-print flex justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#D4AF37] px-5 py-2.5 text-xs font-semibold text-black hover:bg-[#c6a02c]"
              >
                <Printer className="h-4 w-4" /> Imprimer / Enregistrer PDF
              </button>
              <button
                type="button"
                onClick={() => setCertModal(null)}
                className="rounded-xl border border-slate-700 px-5 py-2.5 text-xs text-slate-300 hover:bg-slate-900"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
