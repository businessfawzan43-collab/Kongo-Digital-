import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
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
  Bookmark,
  Flag,
  Heart,
  ImagePlus,
  Link2,
  Loader2,
  MessageCircle,
  MessageSquare,
  Pencil,
  Search,
  Send,
  Share2,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import type { CommentDoc, PostDoc, PostType } from '../../lib/types';
import {
  extractHashtags,
  formatRelative,
  GENERATED_ASSETS,
  sanitizeUrl,
  uploadFileToServer,
} from '../../lib/utils';
import { SafeAvatar, SafeImage } from '../ui/SafeImage';

const POST_TYPES: { id: PostType; label: string }[] = [
  { id: 'text', label: 'Texte' },
  { id: 'project', label: 'Projet' },
  { id: 'tip', label: 'Conseil' },
  { id: 'achievement', label: 'Réalisation' },
  { id: 'offer', label: 'Offre commerciale' },
  { id: 'news', label: 'Actualité' },
  { id: 'image', label: 'Image / Photo' },
  { id: 'video', label: 'Vidéo (lien)' },
  { id: 'link', label: 'Lien externe' },
];

type FeedTab = 'all' | 'following' | 'saved' | 'mine';

interface FeedViewProps {
  onOpenPortfolio: (username: string) => void;
  onContactUser?: (uid: string, name: string) => void;
}

export const FeedView: React.FC<FeedViewProps> = ({ onOpenPortfolio, onContactUser }) => {
  const { publicProfile, isAdmin, openAuthModal } = useAuth();
  const [posts, setPosts] = useState<PostDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedTab, setFeedTab] = useState<FeedTab>('all');
  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  // Composer state
  const [content, setContent] = useState('');
  const [postType, setPostType] = useState<PostType>('text');
  const [mediaUrl, setMediaUrl] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Inline post editing state
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editPostType, setEditPostType] = useState<PostType>('text');
  const [editMediaUrl, setEditMediaUrl] = useState('');
  const [editLinkUrl, setEditLinkUrl] = useState('');
  const [editUploading, setEditUploading] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Persistent interaction state
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>({});
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [followedIds, setFollowedIds] = useState<Record<string, boolean>>({});
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, CommentDoc[]>>({});
  const [commentDraft, setCommentDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const loadPostsAndStates = async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(40))
      );
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PostDoc, 'id'>) }));
      setPosts(list);

      if (publicProfile) {
        const uid = publicProfile.uid;
        // Fetch follows
        try {
          const fSnap = await getDocs(
            query(collection(db, 'follows'), where('followerId', '==', uid), limit(100))
          );
          const fMap: Record<string, boolean> = {};
          for (const d of fSnap.docs) {
            const targetId = String(d.data().targetId || '');
            if (targetId) fMap[targetId] = true;
          }
          setFollowedIds(fMap);
        } catch {
          // non-blocking
        }

        // Fetch like & bookmark status for loaded posts in parallel
        const checks = await Promise.all(
          list.map(async (p) => {
            try {
              const [lSnap, bSnap] = await Promise.all([
                getDoc(doc(db, 'posts', p.id, 'likes', uid)),
                getDoc(doc(db, 'posts', p.id, 'bookmarks', uid)),
              ]);
              return { id: p.id, liked: lSnap.exists(), saved: bSnap.exists() };
            } catch {
              return { id: p.id, liked: false, saved: false };
            }
          })
        );
        const lMap: Record<string, boolean> = {};
        const sMap: Record<string, boolean> = {};
        for (const c of checks) {
          lMap[c.id] = c.liked;
          sMap[c.id] = c.saved;
        }
        setLikedIds(lMap);
        setSavedIds(sMap);
      }
    } catch (err) {
      console.error('Error loading posts:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPostsAndStates();
  }, [publicProfile?.uid]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  };

  const handleMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const res = await uploadFileToServer(file);
      setMediaUrl(res.url);
      setPostType('image');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du téléversement.');
    } finally {
      setUploading(false);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    if (!content.trim()) {
      setError('Écrivez votre publication avant de publier.');
      return;
    }
    setPublishing(true);
    setError(null);
    try {
      const hashtags = extractHashtags(content);
      await addDoc(collection(db, 'posts'), {
        authorId: publicProfile.uid,
        authorName: publicProfile.displayName,
        authorUsername: publicProfile.username,
        authorAvatar: sanitizeUrl(publicProfile.photoUrl),
        authorCategory: publicProfile.category,
        authorVerified: Boolean(publicProfile.verified),
        content: content.trim(),
        postType,
        mediaUrl: sanitizeUrl(mediaUrl),
        linkUrl: sanitizeUrl(linkUrl),
        hashtags,
        likesCount: 0,
        commentsCount: 0,
        sharesCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setContent('');
      setMediaUrl('');
      setLinkUrl('');
      setPostType('text');
      showToast('Publication partagée sur le réseau.');
      await loadPostsAndStates();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'posts');
    } finally {
      setPublishing(false);
    }
  };

  const handleStartEdit = (post: PostDoc) => {
    setConfirmDeleteId(null);
    setEditingPostId(post.id);
    setEditContent(post.content);
    setEditPostType(post.postType);
    setEditMediaUrl(post.mediaUrl || '');
    setEditLinkUrl(post.linkUrl || '');
  };

  const handleEditMediaUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setEditUploading(true);
    try {
      const res = await uploadFileToServer(file);
      setEditMediaUrl(res.url);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Échec du téléversement.');
    } finally {
      setEditUploading(false);
    }
  };

  const handleSaveEdit = async (post: PostDoc) => {
    const cleanContent = editContent.trim();
    if (!cleanContent) {
      showToast('Le texte de la publication ne peut pas être vide.');
      return;
    }
    setSavingEdit(true);
    try {
      const hashtags = extractHashtags(cleanContent);
      const cleanMedia = sanitizeUrl(editMediaUrl);
      const cleanLink = sanitizeUrl(editLinkUrl);
      await updateDoc(doc(db, 'posts', post.id), {
        content: cleanContent,
        mediaUrl: cleanMedia,
        linkUrl: cleanLink,
        hashtags,
        postType: editPostType,
        updatedAt: serverTimestamp(),
      });
      setPosts((prev) =>
        prev.map((x) =>
          x.id === post.id
            ? {
                ...x,
                content: cleanContent,
                mediaUrl: cleanMedia,
                linkUrl: cleanLink,
                hashtags,
                postType: editPostType,
              }
            : x
        )
      );
      setEditingPostId(null);
      showToast('Publication modifiée avec succès.');
    } catch (err) {
      console.error('Update post error:', err);
      showToast('Impossible de modifier cette publication.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeletePost = async (postId: string) => {
    try {
      await deleteDoc(doc(db, 'posts', postId));
      setPosts((prev) => prev.filter((p) => p.id !== postId));
      setConfirmDeleteId(null);
      if (editingPostId === postId) setEditingPostId(null);
      showToast('Publication supprimée.');
    } catch (err) {
      console.error('Delete post error:', err);
      showToast('Impossible de supprimer cette publication.');
    }
  };

  const toggleLike = async (post: PostDoc) => {
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    const uid = publicProfile.uid;
    const likeRef = doc(db, 'posts', post.id, 'likes', uid);
    const postRef = doc(db, 'posts', post.id);
    try {
      const snap = await getDoc(likeRef);
      if (snap.exists()) {
        await deleteDoc(likeRef);
        await updateDoc(postRef, { likesCount: increment(-1), updatedAt: serverTimestamp() });
        setLikedIds((p) => ({ ...p, [post.id]: false }));
        setPosts((prev) =>
          prev.map((x) => (x.id === post.id ? { ...x, likesCount: Math.max(0, x.likesCount - 1) } : x))
        );
      } else {
        await setDoc(likeRef, { uid, createdAt: serverTimestamp() });
        await updateDoc(postRef, { likesCount: increment(1), updatedAt: serverTimestamp() });
        setLikedIds((p) => ({ ...p, [post.id]: true }));
        setPosts((prev) =>
          prev.map((x) => (x.id === post.id ? { ...x, likesCount: x.likesCount + 1 } : x))
        );
      }
    } catch (err) {
      console.error('Like error:', err);
    }
  };

  const toggleBookmark = async (post: PostDoc) => {
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    const ref = doc(db, 'posts', post.id, 'bookmarks', publicProfile.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await deleteDoc(ref);
        setSavedIds((p) => ({ ...p, [post.id]: false }));
        showToast('Retiré des enregistrements.');
      } else {
        await setDoc(ref, {
          uid: publicProfile.uid,
          postId: post.id,
          createdAt: serverTimestamp(),
        });
        setSavedIds((p) => ({ ...p, [post.id]: true }));
        showToast('Publication enregistrée.');
      }
    } catch (err) {
      console.error('Bookmark error:', err);
    }
  };

  const handleFollow = async (targetUid: string, targetName: string) => {
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    if (targetUid === publicProfile.uid) return;
    const followId = `${publicProfile.uid}_${targetUid}`;
    const ref = doc(db, 'follows', followId);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await deleteDoc(ref);
        await updateDoc(doc(db, 'publicProfiles', targetUid), {
          followersCount: increment(-1),
          updatedAt: serverTimestamp(),
        });
        setFollowedIds((p) => ({ ...p, [targetUid]: false }));
        showToast(`Vous ne suivez plus ${targetName}.`);
      } else {
        await setDoc(ref, {
          followerId: publicProfile.uid,
          targetId: targetUid,
          createdAt: serverTimestamp(),
        });
        await updateDoc(doc(db, 'publicProfiles', targetUid), {
          followersCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        try {
          await addDoc(collection(db, 'notifications'), {
            recipientId: targetUid,
            actorId: publicProfile.uid,
            actorName: publicProfile.displayName.slice(0, 100),
            type: 'follow',
            title: 'Nouvel abonné',
            body: `${publicProfile.displayName} suit désormais votre profil.`.slice(0, 120),
            targetView: 'portfolio',
            read: false,
            createdAt: serverTimestamp(),
          });
        } catch {
          // non-blocking notification write
        }
        setFollowedIds((p) => ({ ...p, [targetUid]: true }));
        showToast(`Vous suivez ${targetName}.`);
      }
    } catch (err) {
      console.error('Follow error:', err);
    }
  };

  const handleShare = async (post: PostDoc) => {
    const shareText = `${post.authorName} sur KONGO DIGITAL : ${post.content.slice(0, 120)}`;
    try {
      await navigator.clipboard.writeText(`${shareText} — ${window.location.origin}/?profil=${post.authorUsername}`);
      await updateDoc(doc(db, 'posts', post.id), {
        sharesCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      setPosts((prev) =>
        prev.map((x) => (x.id === post.id ? { ...x, sharesCount: x.sharesCount + 1 } : x))
      );
      showToast('Lien de partage copié.');
    } catch {
      showToast('Impossible de copier automatiquement.');
    }
  };

  const handleReport = async (post: PostDoc) => {
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: publicProfile.uid,
        targetType: 'post',
        targetId: post.id,
        reason: 'Signalement depuis le fil',
        details: `Publication de ${post.authorName} signalée pour vérification.`,
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      showToast('Signalement transmis à la modération.');
    } catch (err) {
      console.error('Report error:', err);
    }
  };

  const loadComments = async (postId: string) => {
    if (openCommentsPostId === postId) {
      setOpenCommentsPostId(null);
      return;
    }
    setOpenCommentsPostId(postId);
    try {
      const snap = await getDocs(
        query(collection(db, 'posts', postId, 'comments'), orderBy('createdAt', 'asc'), limit(50))
      );
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentDoc, 'id'>) })),
      }));
    } catch (err) {
      console.error('Comments error:', err);
    }
  };

  const submitComment = async (post: PostDoc) => {
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    if (!commentDraft.trim()) return;
    try {
      await addDoc(collection(db, 'posts', post.id, 'comments'), {
        authorId: publicProfile.uid,
        authorName: publicProfile.displayName,
        authorAvatar: sanitizeUrl(publicProfile.photoUrl),
        content: commentDraft.trim(),
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'posts', post.id), {
        commentsCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      if (post.authorId !== publicProfile.uid) {
        await addDoc(collection(db, 'notifications'), {
          recipientId: post.authorId,
          actorId: publicProfile.uid,
          actorName: publicProfile.displayName,
          type: 'comment',
          title: 'Nouveau commentaire',
          body: `${publicProfile.displayName} a commenté votre publication.`,
          targetView: 'feed',
          read: false,
          createdAt: serverTimestamp(),
        });
      }
      setCommentDraft('');
      setPosts((prev) =>
        prev.map((x) => (x.id === post.id ? { ...x, commentsCount: x.commentsCount + 1 } : x))
      );
      const snap = await getDocs(
        query(collection(db, 'posts', post.id, 'comments'), orderBy('createdAt', 'asc'), limit(50))
      );
      setCommentsByPost((prev) => ({
        ...prev,
        [post.id]: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<CommentDoc, 'id'>) })),
      }));
    } catch (err) {
      console.error('Comment submit error:', err);
    }
  };

  const popularHashtags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of posts) {
      for (const t of p.hashtags || []) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [posts]);

  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      if (feedTab === 'following' && !followedIds[p.authorId]) return false;
      if (feedTab === 'saved' && !savedIds[p.id]) return false;
      if (feedTab === 'mine' && (!publicProfile || p.authorId !== publicProfile.uid)) return false;
      if (selectedTag && !(p.hashtags || []).includes(selectedTag)) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        p.content.toLowerCase().includes(q) ||
        p.authorName.toLowerCase().includes(q) ||
        p.authorCategory.toLowerCase().includes(q) ||
        (p.hashtags || []).some((h) => h.includes(q))
      );
    });
  }, [posts, feedTab, followedIds, savedIds, publicProfile, search, selectedTag]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Réseau social professionnel
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Partagez vos projets, conseils, actualités et offres commerciales avec la communauté.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un post ou #hashtag"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1118] pl-9 pr-3 py-2 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
          />
        </div>
      </div>

      {/* Feed personalization tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-200/70 dark:bg-[#141722] p-1 w-fit">
        {[
          { id: 'all', label: 'Tout le fil' },
          { id: 'following', label: 'Abonnements' },
          { id: 'saved', label: 'Enregistrés' },
          { id: 'mine', label: 'Mes publications' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFeedTab(t.id as FeedTab)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              feedTab === t.id
                ? 'bg-white dark:bg-[#222638] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {toast && (
        <div className="rounded-xl border border-[#2563EB]/30 bg-[#2563EB]/10 px-4 py-2.5 text-sm text-[#2563EB] dark:text-[#60A5FA]">
          {toast}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Composer */}
          <form
            onSubmit={handlePublish}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Nouvelle publication
              </p>
              <select
                value={postType}
                onChange={(e) => setPostType(e.target.value as PostType)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 focus:outline-none"
              >
                {POST_TYPES.map((t) => (
                  <option key={t.id} value={t.id} className="dark:bg-[#0F1118]">
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            {error && <p className="text-xs text-red-500">{error}</p>}

            <textarea
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              maxLength={2400}
              placeholder="Partagez un projet, un conseil ou une offre... utilisez #hashtags pour plus de visibilité."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#141722] px-4 py-3 text-sm text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none resize-none"
            />

            {(postType === 'link' || postType === 'video' || linkUrl) && (
              <div className="flex items-center gap-2">
                <Link2 className="h-4 w-4 text-slate-400 shrink-0" />
                <input
                  type="url"
                  value={linkUrl}
                  onChange={(e) => setLinkUrl(e.target.value)}
                  placeholder="https://... (lien projet ou vidéo)"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:outline-none"
                />
              </div>
            )}

            {mediaUrl && (
              <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                <SafeImage
                  src={mediaUrl}
                  fallbackSrc={GENERATED_ASSETS.hero}
                  alt="Aperçu média"
                  className="max-h-64 w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => setMediaUrl('')}
                  className="absolute right-2 top-2 rounded-lg bg-black/70 px-2.5 py-1 text-xs text-white"
                >
                  Retirer
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>{uploading ? 'Import...' : 'Image'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleMediaUpload}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setPostType('link')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Lien
                </button>
              </div>

              <button
                type="submit"
                disabled={publishing || uploading}
                className="inline-flex items-center gap-2 rounded-xl bg-[#2563EB] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8] transition-colors disabled:opacity-60"
              >
                {publishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                <span>Publier</span>
              </button>
            </div>
          </form>

          {/* Feed Stream */}
          {loading ? (
            <div className="space-y-4">
              {[1, 2].map((i) => (
                <div
                  key={i}
                  className="h-40 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] animate-pulse"
                />
              ))}
            </div>
          ) : filteredPosts.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Aucune publication dans cette vue pour le moment.
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Publiez votre premier conseil, projet ou offre commerciale ci-dessus.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredPosts.map((post) => {
                const isMine = publicProfile?.uid === post.authorId;
                const canManage = isMine || isAdmin;
                const isEditingThis = editingPostId === post.id;
                return (
                  <article
                    key={post.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenPortfolio(post.authorUsername)}
                        className="flex items-center gap-3 text-left min-w-0"
                      >
                        <SafeAvatar
                          src={post.authorAvatar}
                          name={post.authorName}
                          className="h-10 w-10 rounded-xl object-cover shrink-0"
                          fallbackClassName="h-10 w-10 rounded-xl bg-[#2563EB]/15 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center text-xs font-bold shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {post.authorName} {post.authorVerified ? '· Vérifié' : ''}
                          </p>
                          <p className="text-xs text-slate-500 truncate">
                            {post.authorCategory} · {formatRelative(post.createdAt)}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        {publicProfile && !isMine && (
                          <>
                            {onContactUser && (
                              <button
                                type="button"
                                onClick={() => onContactUser(post.authorId, post.authorName)}
                                aria-label={`Envoyer un message à ${post.authorName}`}
                                title="Envoyer un message"
                                className="inline-flex items-center gap-1 rounded-lg bg-[#FFF6CC] dark:bg-[#FFC400]/15 px-2.5 py-1 text-xs font-semibold text-[#191E3B] dark:text-[#FFD43B] hover:bg-[#FFE98A] dark:hover:bg-[#FFC400]/25 whitespace-nowrap"
                              >
                                <MessageSquare className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Écrire</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleFollow(post.authorId, post.authorName)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              <UserPlus className="h-3.5 w-3.5" />
                              <span>{followedIds[post.authorId] ? 'Abonné' : 'Suivre'}</span>
                            </button>
                          </>
                        )}
                        {canManage && !isEditingThis && confirmDeleteId !== post.id && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartEdit(post)}
                              aria-label="Modifier la publication"
                              className="rounded-lg p-1.5 text-slate-400 hover:text-[#191E3B] dark:hover:text-[#FFD43B]"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(post.id)}
                              aria-label="Supprimer la publication"
                              className="rounded-lg p-1.5 text-slate-400 hover:text-red-500"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                        {canManage && confirmDeleteId === post.id && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeletePost(post.id)}
                              className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Confirmer
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-[11px] text-slate-500 px-1"
                            >
                              Annuler
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {isEditingThis ? (
                      <div className="space-y-3 rounded-xl border border-[#FFC400]/40 bg-[#FFFDF4] dark:bg-[#141722] p-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#191E3B] dark:text-[#FFD43B]">Modifier la publication</span>
                          <select
                            value={editPostType}
                            onChange={(e) => setEditPostType(e.target.value as PostType)}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1118] px-2 py-1 text-xs"
                          >
                            {POST_TYPES.map((t) => (
                              <option key={t.id} value={t.id}>{t.label}</option>
                            ))}
                          </select>
                        </div>
                        <textarea
                          rows={3}
                          maxLength={2400}
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1118] px-3 py-2 text-sm resize-none"
                        />
                        <input
                          type="url"
                          value={editLinkUrl}
                          onChange={(e) => setEditLinkUrl(e.target.value)}
                          placeholder="Lien externe (optionnel)"
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1118] px-3 py-1.5 text-xs"
                        />
                        {editMediaUrl && (
                          <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                            <SafeImage src={editMediaUrl} fallbackSrc={GENERATED_ASSETS.hero} alt="Aperçu média" className="max-h-52 w-full object-cover" />
                            <button
                              type="button"
                              onClick={() => setEditMediaUrl('')}
                              className="absolute right-2 top-2 rounded-lg bg-black/70 px-2 py-1 text-[11px] text-white inline-flex items-center gap-1"
                            >
                              <X className="h-3 w-3" /> Retirer
                            </button>
                          </div>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800">
                            <ImagePlus className="h-3.5 w-3.5" />
                            <span>{editUploading ? 'Import...' : editMediaUrl ? 'Changer image' : 'Ajouter image'}</span>
                            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleEditMediaUpload} className="hidden" />
                          </label>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingPostId(null)}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs"
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              disabled={savingEdit || editUploading}
                              onClick={() => handleSaveEdit(post)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                            >
                              {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                              Enregistrer
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                          {post.content}
                        </p>

                        {post.mediaUrl && (
                          <SafeImage
                            src={post.mediaUrl}
                            fallbackSrc={GENERATED_ASSETS.hero}
                            alt="Média de la publication"
                            className="w-full max-h-96 rounded-xl object-cover border border-slate-200 dark:border-slate-800"
                          />
                        )}
                      </>
                    )}

                    {post.linkUrl && (
                      <a
                        href={post.linkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline break-all"
                      >
                        <Link2 className="h-3.5 w-3.5 shrink-0" />
                        {post.linkUrl}
                      </a>
                    )}

                    {post.hashtags && post.hashtags.length > 0 && (
                      <div className="flex flex-wrap gap-2 text-xs text-[#2563EB] dark:text-[#60A5FA]">
                        {post.hashtags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setSelectedTag(selectedTag === tag ? null : tag)}
                            className="hover:underline"
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-3 text-xs text-slate-500">
                      <div className="flex items-center gap-4">
                        <button
                          type="button"
                          onClick={() => toggleLike(post)}
                          className={`inline-flex items-center gap-1.5 transition-colors ${
                            likedIds[post.id] ? 'text-rose-500 font-semibold' : 'hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          <Heart className={`h-4 w-4 ${likedIds[post.id] ? 'fill-rose-500' : ''}`} />
                          <span className="tabular-nums">{post.likesCount}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => loadComments(post.id)}
                          className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white"
                        >
                          <MessageCircle className="h-4 w-4" />
                          <span className="tabular-nums">{post.commentsCount}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleShare(post)}
                          className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white"
                        >
                          <Share2 className="h-4 w-4" />
                          <span className="tabular-nums">{post.sharesCount}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => toggleBookmark(post)}
                          aria-label="Enregistrer"
                          className={`inline-flex items-center gap-1 ${
                            savedIds[post.id] ? 'text-[#D4AF37]' : 'hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          <Bookmark className={`h-4 w-4 ${savedIds[post.id] ? 'fill-[#D4AF37]' : ''}`} />
                        </button>
                        {!isMine && (
                          <button
                            type="button"
                            onClick={() => handleReport(post)}
                            aria-label="Signaler"
                            className="hover:text-red-500"
                          >
                            <Flag className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {openCommentsPostId === post.id && (
                      <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-3">
                        <div className="space-y-2 max-h-56 overflow-y-auto">
                          {(commentsByPost[post.id] || []).length === 0 ? (
                            <p className="text-xs text-slate-500">Aucun commentaire pour le moment.</p>
                          ) : (
                            (commentsByPost[post.id] || []).map((c) => (
                              <div
                                key={c.id}
                                className="rounded-xl bg-slate-50 dark:bg-[#141722] px-3.5 py-2.5 text-xs"
                              >
                                <p className="font-semibold text-slate-900 dark:text-white">
                                  {c.authorName}{' '}
                                  <span className="font-normal text-slate-400">
                                    · {formatRelative(c.createdAt)}
                                  </span>
                                </p>
                                <p className="mt-1 text-slate-700 dark:text-slate-300">{c.content}</p>
                              </div>
                            ))
                          )}
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={commentDraft}
                            onChange={(e) => setCommentDraft(e.target.value)}
                            placeholder="Ajouter un commentaire..."
                            className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-[#2563EB] focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => submitComment(post)}
                            className="rounded-xl bg-[#2563EB] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                          >
                            Envoyer
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Hashtags Sidebar */}
        <aside className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Hashtags actifs</h2>
            {selectedTag && (
              <button
                type="button"
                onClick={() => setSelectedTag(null)}
                className="text-xs text-[#2563EB] dark:text-[#60A5FA]"
              >
                Réinitialiser
              </button>
            )}
          </div>
          {popularHashtags.length === 0 ? (
            <p className="text-xs text-slate-500">
              Ajoutez des #hashtags dans vos publications pour alimenter la découverte.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {popularHashtags.map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(selectedTag === tag ? null : tag)}
                  className={`w-full py-2.5 flex items-center justify-between text-sm ${
                    selectedTag === tag
                      ? 'text-[#2563EB] dark:text-[#60A5FA] font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>#{tag}</span>
                  <span className="font-mono text-xs text-slate-400 tabular-nums">{count}</span>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
