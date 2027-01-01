import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { sendEmailVerification } from 'firebase/auth';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  ExternalLink,
  FileText,
  Flag,
  Loader2,
  MessageSquarePlus,
  Paperclip,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../lib/firebase';
import type { ConversationDoc, MessageDoc, PublicProfile } from '../../lib/types';
import { formatRelative, sanitizeUrl, uploadFileToServer } from '../../lib/utils';

interface MessagesViewProps {
  onlineUserIds: string[];
  initialRecipient?: { uid: string; name: string } | null;
  onClearRecipient?: () => void;
  onWsSend: (payload: Record<string, unknown>) => void;
  wsSubscribe?: (handler: (payload: Record<string, unknown>) => void) => () => void;
  onOpenPortfolio?: (username: string) => void;
}

interface PendingConversation {
  id: string;
  peerId: string;
  peerName: string;
}

function getTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const t = Date.parse(value);
    return Number.isNaN(t) ? 0 : t;
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'seconds' in value &&
    typeof (value as { seconds: number }).seconds === 'number'
  ) {
    return (value as { seconds: number }).seconds * 1000;
  }
  return 0;
}

function normalizeAttachmentType(mimeType?: string, fileName?: string): string {
  const clean = (mimeType || '').trim().toLowerCase();
  if (clean.startsWith('image/') && clean.length <= 40) return clean;
  if (clean === 'application/pdf') return 'application/pdf';
  if (clean.length > 0 && clean.length <= 40) return clean;
  const ext = (fileName || '').split('.').pop()?.toLowerCase() || '';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext)) return `image/${ext === 'jpg' ? 'jpeg' : ext}`;
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'zip') return 'application/zip';
  return 'application/octet-stream';
}

function isImageAttachment(type?: string, url?: string, name?: string): boolean {
  if (type && type.startsWith('image/')) return true;
  const target = `${name || ''} ${url || ''}`.toLowerCase();
  return /\.(png|jpe?g|webp|gif)(\?|#|$)/.test(target);
}

function buildConversationId(uidA: string, uidB: string): { convId: string; sorted: [string, string] } {
  const sorted = [uidA, uidB].sort() as [string, string];
  return { convId: `${sorted[0]}_${sorted[1]}`, sorted };
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'KD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function friendlyFirestoreError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  if (code === 'permission-denied' || msg.includes('permission-denied')) {
    return 'Accès refusé par les règles de sécurité. Vérifiez que votre adresse e-mail est bien vérifiée.';
  }
  if (code === 'unavailable' || msg.includes('offline')) {
    return 'Connexion temporairement indisponible. Vérifiez votre réseau et réessayez.';
  }
  return 'Une erreur est survenue lors de la synchronisation. Veuillez réessayer.';
}

export const MessagesView: React.FC<MessagesViewProps> = ({
  onlineUserIds,
  initialRecipient,
  onClearRecipient,
  onWsSend,
  wsSubscribe,
  onOpenPortfolio,
}) => {
  const { firebaseUser, publicProfile, openAuthModal } = useAuth();
  const [conversations, setConversations] = useState<ConversationDoc[]>([]);
  const [conversationsLoaded, setConversationsLoaded] = useState(false);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [convRetryKey, setConvRetryKey] = useState(0);

  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [pendingConv, setPendingConv] = useState<PendingConversation | null>(null);
  const [confirmedConvIds, setConfirmedConvIds] = useState<Record<string, boolean>>({});
  const [creatingConv, setCreatingConv] = useState(false);

  const [messages, setMessages] = useState<MessageDoc[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [convSearch, setConvSearch] = useState('');
  const [mobileShowChat, setMobileShowChat] = useState(false);

  const [statusNotice, setStatusNotice] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [blockedIds, setBlockedIds] = useState<Record<string, boolean>>({});
  const [peerTyping, setPeerTyping] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [confirmReport, setConfirmReport] = useState(false);

  // Member directory picker
  const [pickerOpen, setPickerOpen] = useState(false);
  const [members, setMembers] = useState<PublicProfile[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [memberSearch, setMemberSearch] = useState('');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const peerTypingTimerRef = useRef<number | null>(null);
  const handledRecipientRef = useRef<string | null>(null);

  const emailVerified = firebaseUser ? firebaseUser.emailVerified : true;

  const showNotice = useCallback((text: string, type: 'info' | 'error' = 'info', durationMs = 3200) => {
    setStatusNotice({ type, text });
    window.setTimeout(() => {
      setStatusNotice((curr) => (curr?.text === text ? null : curr));
    }, durationMs);
  }, []);

  // Member directory map for avatars & usernames inside conversation list
  const memberById = useMemo(() => {
    const map: Record<string, PublicProfile> = {};
    for (const m of members) {
      map[m.uid] = m;
    }
    return map;
  }, [members]);

  // Preload lightweight member directory once logged in so avatars/usernames resolve
  const loadMembers = useCallback(async () => {
    if (!publicProfile) return;
    setMembersLoading(true);
    setMembersError(null);
    try {
      const snap = await getDocs(
        query(collection(db, 'publicProfiles'), where('suspended', '==', false), limit(80))
      );
      const list = snap.docs
        .map((d) => d.data() as PublicProfile)
        .filter((p) => p.uid && p.uid !== publicProfile.uid)
        .sort((a, b) => a.displayName.localeCompare(b.displayName, 'fr'));
      setMembers(list);
    } catch (err) {
      setMembersError(friendlyFirestoreError(err));
    } finally {
      setMembersLoading(false);
    }
  }, [publicProfile]);

  useEffect(() => {
    if (!publicProfile) return;
    void loadMembers();
  }, [publicProfile, loadMembers]);

  // Subscribe to current user's conversations
  useEffect(() => {
    if (!publicProfile) return;
    setConversationsError(null);
    const q = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', publicProfile.uid),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ConversationDoc, 'id'>),
          }))
          .sort((a, b) => getTimestampMs(b.updatedAt || b.createdAt) - getTimestampMs(a.updatedAt || a.createdAt));
        setConversations(list);
        setConversationsLoaded(true);
        setConversationsError(null);
        setConfirmedConvIds((prev) => {
          const next = { ...prev };
          let changed = false;
          for (const c of list) {
            if (!next[c.id]) {
              next[c.id] = true;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      },
      (err) => {
        setConversationsLoaded(true);
        setConversationsError(friendlyFirestoreError(err));
      }
    );
    return () => unsub();
  }, [publicProfile, convRetryKey]);

  // Load blocked users list for current member
  useEffect(() => {
    if (!publicProfile) {
      setBlockedIds({});
      return;
    }
    const q = query(
      collection(db, 'blockedUsers'),
      where('blockerId', '==', publicProfile.uid),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const map: Record<string, boolean> = {};
        for (const d of snap.docs) {
          const data = d.data() as { blockedId?: string };
          if (data.blockedId) map[data.blockedId] = true;
        }
        setBlockedIds(map);
      },
      () => {
        // non-blocking
      }
    );
    return () => unsub();
  }, [publicProfile]);

  // Safely open or create a conversation without ever violating Firestore update rules
  const startConversationWith = useCallback(
    async (peerUid: string, peerName: string) => {
      if (!publicProfile || !peerUid || peerUid === publicProfile.uid) return;
      if (!emailVerified) {
        showNotice('Veuillez vérifier votre adresse e-mail avant de démarrer une conversation.', 'error', 5000);
        return;
      }

      const safePeerName = (peerName || 'Membre').trim().slice(0, 100);
      const { convId, sorted } = buildConversationId(publicProfile.uid, peerUid);

      setPendingConv({ id: convId, peerId: peerUid, peerName: safePeerName });
      setActiveConvId(convId);
      setMobileShowChat(true);
      setPickerOpen(false);
      setConfirmReport(false);
      setMessagesError(null);

      // Already loaded in snapshot list — no write or read needed
      if (conversations.some((c) => c.id === convId) || confirmedConvIds[convId]) {
        return;
      }

      setCreatingConv(true);
      const convRef = doc(db, 'conversations', convId);
      try {
        // Attempt to read first: succeeds if doc exists and user is a participant
        let exists = false;
        try {
          const snap = await getDoc(convRef);
          exists = snap.exists();
        } catch {
          // Firestore returns permission-denied on non-existent docs because resource is null
          exists = false;
        }

        if (!exists) {
          await setDoc(convRef, {
            participantIds: sorted,
            participantNames: {
              [publicProfile.uid]: publicProfile.displayName.slice(0, 100),
              [peerUid]: safePeerName,
            },
            lastMessageText: 'Conversation démarrée',
            lastMessageSenderId: publicProfile.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        setConfirmedConvIds((prev) => ({ ...prev, [convId]: true }));
      } catch (err) {
        // If create failed because doc already exists concurrently, verify via getDoc
        try {
          const retrySnap = await getDoc(convRef);
          if (retrySnap.exists()) {
            setConfirmedConvIds((prev) => ({ ...prev, [convId]: true }));
            return;
          }
        } catch {
          // fall through to show error
        }
        setMessagesError(friendlyFirestoreError(err));
        showNotice(friendlyFirestoreError(err), 'error', 5000);
      } finally {
        setCreatingConv(false);
      }
    },
    [publicProfile, emailVerified, conversations, confirmedConvIds, showNotice]
  );

  // Handle incoming initialRecipient from Services, Portfolio, or Feed
  useEffect(() => {
    if (!publicProfile || !initialRecipient || !conversationsLoaded) return;
    if (initialRecipient.uid === publicProfile.uid) {
      onClearRecipient?.();
      return;
    }
    const key = `${initialRecipient.uid}`;
    if (handledRecipientRef.current === key) return;
    handledRecipientRef.current = key;
    void startConversationWith(initialRecipient.uid, initialRecipient.name).finally(() => {
      onClearRecipient?.();
      handledRecipientRef.current = null;
    });
  }, [publicProfile, initialRecipient, conversationsLoaded, startConversationWith, onClearRecipient]);

  // Clear pendingConv once Firestore snapshot includes it
  useEffect(() => {
    if (pendingConv && conversations.some((c) => c.id === pendingConv.id)) {
      setPendingConv(null);
    }
  }, [conversations, pendingConv]);

  // Subscribe to messages of the confirmed active conversation
  useEffect(() => {
    if (!activeConvId || !confirmedConvIds[activeConvId]) {
      setMessages([]);
      setMessagesLoading(Boolean(activeConvId && creatingConv));
      return;
    }
    setMessagesLoading(true);
    setMessagesError(null);
    const q = query(
      collection(db, 'conversations', activeConvId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(150)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMessages(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<MessageDoc, 'id'>),
          }))
        );
        setMessagesLoading(false);
        setMessagesError(null);
      },
      (err) => {
        setMessagesLoading(false);
        setMessagesError(friendlyFirestoreError(err));
      }
    );
    return () => unsub();
  }, [activeConvId, confirmedConvIds, creatingConv]);

  // Auto-scroll to latest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, activeConvId, peerTyping]);

  // Real-time WebSocket typing indicator listener
  useEffect(() => {
    setPeerTyping(false);
    if (!wsSubscribe || !activeConvId || !publicProfile) return;
    return wsSubscribe((payload) => {
      if (
        payload.type === 'chat:typing' &&
        payload.convId === activeConvId &&
        payload.fromUserId !== publicProfile.uid
      ) {
        const isTyping = Boolean(payload.isTyping);
        setPeerTyping(isTyping);
        if (peerTypingTimerRef.current) window.clearTimeout(peerTypingTimerRef.current);
        if (isTyping) {
          peerTypingTimerRef.current = window.setTimeout(() => setPeerTyping(false), 3500);
        }
      }
    });
  }, [wsSubscribe, activeConvId, publicProfile]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      if (peerTypingTimerRef.current) window.clearTimeout(peerTypingTimerRef.current);
    };
  }, []);

  if (!publicProfile) {
    return (
      <div className="rounded-3xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#11131B] p-10 text-center max-w-xl mx-auto">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FFF6CC] dark:bg-[#FFC400]/15 text-[#191E3B] dark:text-[#FFD43B]">
          <MessageSquarePlus className="h-7 w-7" />
        </div>
        <h1 className="text-xl font-bold text-[#191E3B] dark:text-white">
          Messagerie entre membres
        </h1>
        <p className="mt-2 text-sm text-[#5E6375] dark:text-slate-400">
          Connectez-vous pour dialoguer en temps réel avec les créateurs, freelances et entrepreneurs de KONGO DIGITAL.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal('signin')}
          className="mt-5 rounded-full kd-yellow-cta px-6 py-2.5 text-sm font-bold"
        >
          Se connecter
        </button>
      </div>
    );
  }

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;
  const activePeerId = activeConv
    ? activeConv.participantIds.find((id) => id !== publicProfile.uid) || ''
    : pendingConv && pendingConv.id === activeConvId
      ? pendingConv.peerId
      : '';
  const activePeerProfile = activePeerId ? memberById[activePeerId] : undefined;
  const activePeerName = activeConv
    ? (activePeerId && activeConv.participantNames?.[activePeerId]) || activePeerProfile?.displayName || 'Membre'
    : pendingConv && pendingConv.id === activeConvId
      ? pendingConv.peerName
      : 'Membre';
  const activePeerOnline = Boolean(activePeerId && onlineUserIds.includes(activePeerId));
  const isPeerBlocked = Boolean(activePeerId && blockedIds[activePeerId]);
  const hasActiveThread = Boolean(activeConvId && (activeConv || (pendingConv && pendingConv.id === activeConvId)));

  const filteredConversations = conversations.filter((c) => {
    const q = convSearch.trim().toLowerCase();
    if (!q) return true;
    const peerId = c.participantIds.find((id) => id !== publicProfile.uid) || '';
    const peerName = ((peerId && c.participantNames?.[peerId]) || memberById[peerId]?.displayName || '').toLowerCase();
    return peerName.includes(q) || (c.lastMessageText || '').toLowerCase().includes(q);
  });

  const filteredMembers = members.filter((m) => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      m.displayName.toLowerCase().includes(q) ||
      m.username.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q) ||
      m.city.toLowerCase().includes(q) ||
      m.country.toLowerCase().includes(q)
    );
  });

  const emitTyping = (isTyping: boolean) => {
    if (!activeConvId || !activePeerId) return;
    onWsSend({
      type: 'chat:typing',
      recipientId: activePeerId,
      convId: activeConvId,
      isTyping,
    });
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!activeConvId || !activePeerId) return;
    const now = Date.now();
    if (val.trim().length > 0 && now - lastTypingSentRef.current > 1800) {
      lastTypingSentRef.current = now;
      emitTyping(true);
    }
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => emitTyping(false), 2000);
  };

  const sendMessage = async (
    textInput: string,
    attachment?: { url: string; name: string; type: string }
  ) => {
    if (!activeConvId || sending) return;
    if (!emailVerified) {
      showNotice('Vérifiez votre adresse e-mail pour envoyer des messages.', 'error', 4500);
      return;
    }
    if (isPeerBlocked) {
      showNotice('Vous avez bloqué ce membre. Débloquez-le pour reprendre la discussion.', 'error');
      return;
    }
    const cleanText = (textInput.trim() || (attachment ? `Pièce jointe : ${attachment.name}` : '')).slice(0, 2000);
    if (!cleanText) return;

    const previousDraft = draft;
    setSending(true);
    setDraft('');
    emitTyping(false);

    try {
      // Ensure conversation doc exists before creating message subdocument
      if (!confirmedConvIds[activeConvId] && activePeerId) {
        await startConversationWith(activePeerId, activePeerName);
      }

      const messagePayload: Record<string, unknown> = {
        senderId: publicProfile.uid,
        text: cleanText,
        createdAt: serverTimestamp(),
      };
      if (attachment?.url) {
        messagePayload.attachmentUrl = attachment.url.slice(0, 500);
        messagePayload.attachmentName = attachment.name.slice(0, 200);
        messagePayload.attachmentType = normalizeAttachmentType(attachment.type, attachment.name);
      }

      await addDoc(collection(db, 'conversations', activeConvId, 'messages'), messagePayload);

      // Update conversation preview (strictly only allowed keys per firestore.rules)
      try {
        await updateDoc(doc(db, 'conversations', activeConvId), {
          lastMessageText: cleanText.slice(0, 140),
          lastMessageSenderId: publicProfile.uid,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking if conversation metadata lags briefly
      }

      if (activePeerId) {
        onWsSend({ type: 'chat:ping', recipientId: activePeerId, convId: activeConvId });

        // Notification write is isolated so it can never fail a delivered message
        try {
          await addDoc(collection(db, 'notifications'), {
            recipientId: activePeerId,
            actorId: publicProfile.uid,
            actorName: publicProfile.displayName.slice(0, 100),
            type: 'message',
            title: `Message de ${publicProfile.displayName}`.slice(0, 140),
            body: cleanText.slice(0, 120),
            targetView: 'messages',
            read: false,
            createdAt: serverTimestamp(),
          });
        } catch {
          // ignore notification rule failure
        }
      }
    } catch (err) {
      if (!attachment) setDraft(previousDraft);
      showNotice(friendlyFirestoreError(err), 'error', 5000);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(draft);
  };

  const handleFileAttach = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file || !activeConvId) return;
    if (!emailVerified) {
      showNotice('Vérifiez votre adresse e-mail pour partager des fichiers.', 'error');
      return;
    }
    setUploading(true);
    try {
      const up = await uploadFileToServer(file);
      await sendMessage(draft, {
        url: up.url,
        name: up.originalName,
        type: normalizeAttachmentType(up.mimeType, up.originalName),
      });
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Échec de l’envoi du fichier.', 'error', 4500);
    } finally {
      setUploading(false);
    }
  };

  const handleToggleBlock = async () => {
    if (!activePeerId) return;
    const blockRef = doc(db, 'blockedUsers', `${publicProfile.uid}_${activePeerId}`);
    try {
      if (isPeerBlocked) {
        await deleteDoc(blockRef);
        showNotice(`${activePeerName} a été débloqué.`);
      } else {
        await setDoc(blockRef, {
          blockerId: publicProfile.uid,
          blockedId: activePeerId,
          createdAt: serverTimestamp(),
        });
        showNotice(`${activePeerName} a été bloqué.`);
      }
    } catch (err) {
      showNotice(friendlyFirestoreError(err), 'error');
    }
  };

  const handleReport = async () => {
    if (!activeConvId) return;
    try {
      await addDoc(collection(db, 'reports'), {
        reporterId: publicProfile.uid,
        targetType: 'message',
        targetId: activeConvId,
        reason: 'Signalement conversation',
        details: `Conversation avec ${activePeerName} signalée.`,
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setConfirmReport(false);
      showNotice('Conversation signalée à la modération.');
    } catch (err) {
      showNotice(friendlyFirestoreError(err), 'error');
    }
  };

  const handleResendVerification = async () => {
    if (!firebaseUser) return;
    setResendingEmail(true);
    try {
      await sendEmailVerification(firebaseUser);
      showNotice('Un e-mail de vérification vient de vous être renvoyé.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Impossible d’envoyer l’e-mail.', 'error');
    } finally {
      setResendingEmail(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!firebaseUser) return;
    try {
      await firebaseUser.reload();
      await firebaseUser.getIdToken(true);
      setConvRetryKey((k) => k + 1);
      if (firebaseUser.emailVerified) {
        showNotice('Adresse e-mail confirmée. Votre messagerie est active.');
      } else {
        showNotice('Votre adresse e-mail n’est pas encore confirmée.', 'error');
      }
    } catch {
      showNotice('Impossible de vérifier le statut pour le moment.', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#191E3B] dark:text-white">
            Messagerie privée
          </h1>
          <p className="text-sm text-[#5E6375] dark:text-slate-400">
            Dialoguez en direct avec les membres, partagez vos fichiers et suivez leur présence en ligne.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setPickerOpen(true);
            if (members.length === 0) void loadMembers();
          }}
          className="inline-flex items-center gap-2 rounded-full kd-yellow-cta px-5 py-2.5 text-sm font-bold whitespace-nowrap"
        >
          <MessageSquarePlus className="h-4 w-4" />
          Nouveau message
        </button>
      </div>

      {!emailVerified && (
        <div className="rounded-2xl border border-[#FFC400]/50 bg-[#FFF8DC] dark:bg-[#FFC400]/10 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#191E3B] dark:text-[#FFE066]">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#C98E00] dark:text-[#FFD43B]" />
            <p>
              <strong>Vérification requise :</strong> confirmez votre adresse e-mail ({firebaseUser?.email}) pour échanger en privé avec les autres membres.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResendVerification}
              disabled={resendingEmail}
              className="rounded-full border border-[#191E3B]/20 dark:border-[#FFD43B]/40 bg-white dark:bg-[#191E3B] px-3.5 py-1.5 font-semibold hover:opacity-90 disabled:opacity-60"
            >
              {resendingEmail ? 'Envoi…' : 'Renvoyer le lien'}
            </button>
            <button
              type="button"
              onClick={handleRefreshVerification}
              className="rounded-full kd-yellow-cta px-3.5 py-1.5 font-bold"
            >
              J’ai vérifié
            </button>
          </div>
        </div>
      )}

      {statusNotice && (
        <div
          className={`rounded-2xl border px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3 ${
            statusNotice.type === 'error'
              ? 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
              : 'border-[#FFC400]/45 bg-[#FFF8DC] dark:bg-[#FFC400]/10 text-[#191E3B] dark:text-[#FFD43B]'
          }`}
        >
          <span className="flex items-center gap-2">
            {statusNotice.type === 'error' && <AlertCircle className="h-4 w-4 shrink-0" />}
            {statusNotice.text}
          </span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Fermer"
            className="opacity-70 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-3xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#11131B] overflow-hidden shadow-sm min-h-[560px]">
        {/* Conversation list */}
        <aside
          className={`lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#EBEBEB] dark:border-slate-800 flex flex-col ${
            mobileShowChat ? 'hidden lg:flex' : 'flex'
          }`}
        >
          <div className="p-4 border-b border-[#EBEBEB] dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-[#5E6375] dark:text-slate-400">
                Discussions ({conversations.length})
              </span>
              <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                {onlineUserIds.length} en ligne
              </span>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={convSearch}
                onChange={(e) => setConvSearch(e.target.value)}
                placeholder="Rechercher une discussion…"
                className="w-full rounded-full border border-[#E2E4EC] dark:border-slate-700 bg-[#F8F9FC] dark:bg-[#171A26] pl-9 pr-3.5 py-2 text-xs text-[#191E3B] dark:text-white placeholder:text-slate-400 focus:border-[#FFC400] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto kd-scrollbar max-h-[500px]">
            {conversationsError ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-xs text-red-600 dark:text-red-400">{conversationsError}</p>
                <button
                  type="button"
                  onClick={() => setConvRetryKey((k) => k + 1)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E2E4EC] dark:border-slate-700 px-3.5 py-1.5 text-xs font-semibold text-[#191E3B] dark:text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Réessayer
                </button>
              </div>
            ) : !conversationsLoaded ? (
              <div className="flex items-center justify-center p-10 text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-xs text-[#5E6375] dark:text-slate-400 leading-relaxed">
                  {conversations.length === 0
                    ? 'Aucune conversation pour le moment. Sélectionnez un membre pour lancer un dialogue.'
                    : 'Aucune discussion ne correspond à votre recherche.'}
                </p>
                {conversations.length === 0 && (
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-full kd-yellow-cta px-4 py-2 text-xs font-bold"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    Choisir un membre
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#F0F1F5] dark:divide-slate-800/80">
                {filteredConversations.map((c) => {
                  const peerId = c.participantIds.find((id) => id !== publicProfile.uid) || '';
                  const peerProf = memberById[peerId];
                  const peerName = (peerId && c.participantNames?.[peerId]) || peerProf?.displayName || 'Membre';
                  const peerOnline = Boolean(peerId && onlineUserIds.includes(peerId));
                  const isActive = activeConvId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setActiveConvId(c.id);
                        setPendingConv(null);
                        setConfirmReport(false);
                        setMobileShowChat(true);
                      }}
                      className={`w-full text-left px-4 py-3.5 flex items-center gap-3 transition-colors ${
                        isActive
                          ? 'bg-[#FFF6CC]/80 dark:bg-[#FFC400]/12 border-l-4 border-[#FFC400]'
                          : 'hover:bg-[#F8F9FC] dark:hover:bg-[#171A26] border-l-4 border-transparent'
                      }`}
                    >
                      <div className="relative shrink-0">
                        {peerProf?.photoUrl ? (
                          <img
                            src={peerProf.photoUrl}
                            alt={peerName}
                            referrerPolicy="no-referrer"
                            className="h-11 w-11 rounded-full object-cover border border-[#E2E4EC] dark:border-slate-700"
                          />
                        ) : (
                          <div className="h-11 w-11 rounded-full bg-[#191E3B] text-[#FFD43B] flex items-center justify-center text-xs font-bold">
                            {getInitials(peerName)}
                          </div>
                        )}
                        <span
                          className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white dark:border-[#11131B] ${
                            peerOnline ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                          }`}
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-bold text-[#191E3B] dark:text-white truncate">
                            {peerName}
                          </p>
                          <span className="text-[10px] text-slate-400 whitespace-nowrap">
                            {formatRelative(c.updatedAt || c.createdAt)}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#5E6375] dark:text-slate-400 truncate">
                          {c.lastMessageSenderId === publicProfile.uid ? 'Vous : ' : ''}
                          {c.lastMessageText || 'Conversation démarrée'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        {/* Active chat */}
        <section
          className={`lg:col-span-8 flex flex-col min-h-[520px] ${
            !mobileShowChat && !hasActiveThread ? 'hidden lg:flex' : !mobileShowChat ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {hasActiveThread ? (
            <>
              {/* Thread Header */}
              <div className="flex items-center justify-between gap-3 border-b border-[#EBEBEB] dark:border-slate-800 px-4 sm:px-5 py-3.5 bg-white dark:bg-[#11131B]">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileShowChat(false)}
                    aria-label="Retour aux discussions"
                    className="lg:hidden rounded-full p-1.5 text-[#191E3B] dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>

                  <div className="relative shrink-0">
                    {activePeerProfile?.photoUrl ? (
                      <img
                        src={activePeerProfile.photoUrl}
                        alt={activePeerName}
                        referrerPolicy="no-referrer"
                        className="h-10 w-10 rounded-full object-cover border border-[#E2E4EC] dark:border-slate-700"
                      />
                    ) : (
                      <div className="h-10 w-10 rounded-full bg-[#191E3B] text-[#FFD43B] flex items-center justify-center text-xs font-bold">
                        {getInitials(activePeerName)}
                      </div>
                    )}
                    <span
                      className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-[#11131B] ${
                        activePeerOnline ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-[#191E3B] dark:text-white truncate">
                        {activePeerName}
                      </p>
                      {activePeerProfile?.username && onOpenPortfolio && (
                        <button
                          type="button"
                          onClick={() => onOpenPortfolio(activePeerProfile.username)}
                          className="text-[11px] font-semibold text-[#1668E3] dark:text-[#60A5FA] hover:underline whitespace-nowrap"
                        >
                          Voir profil
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-[#5E6375] dark:text-slate-400 truncate">
                      {peerTyping
                        ? 'Est en train d’écrire…'
                        : activePeerOnline
                          ? `En ligne${activePeerProfile?.category ? ` · ${activePeerProfile.category}` : ''}`
                          : activePeerProfile?.category || 'Hors ligne'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleBlock}
                    title={isPeerBlocked ? 'Débloquer ce membre' : 'Bloquer ce membre'}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                      isPeerBlocked
                        ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300'
                        : 'border-[#E2E4EC] dark:border-slate-700 text-[#5E6375] dark:text-slate-300 hover:border-red-300 hover:text-red-600'
                    }`}
                  >
                    <Ban className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{isPeerBlocked ? 'Débloquer' : 'Bloquer'}</span>
                  </button>

                  {confirmReport ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleReport}
                        className="rounded-full bg-amber-500 px-3 py-1.5 text-xs font-bold text-[#191E3B]"
                      >
                        Confirmer
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReport(false)}
                        className="rounded-full px-2 py-1.5 text-xs text-slate-500"
                      >
                        Annuler
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmReport(true)}
                      aria-label="Signaler la conversation"
                      title="Signaler la conversation"
                      className="rounded-full border border-[#E2E4EC] dark:border-slate-700 p-2 text-[#5E6375] dark:text-slate-300 hover:border-amber-400 hover:text-amber-500"
                    >
                      <Flag className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Messages List */}
              <div className="flex-1 overflow-y-auto kd-scrollbar p-4 sm:p-5 space-y-3 bg-[#FAFAFC] dark:bg-[#0D0F16] max-h-[420px]">
                {messagesError && (
                  <div className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                    {messagesError}
                  </div>
                )}

                {messagesLoading || creatingConv ? (
                  <div className="flex items-center justify-center py-16 text-slate-400 gap-2 text-xs">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Ouverture de la conversation…</span>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center space-y-2">
                    <p className="text-sm font-bold text-[#191E3B] dark:text-white">
                      Démarrez la discussion avec {activePeerName}
                    </p>
                    <p className="text-xs text-[#5E6375] dark:text-slate-400 max-w-sm">
                      Vos messages et pièces jointes sont synchronisés instantanément en privé.
                    </p>
                  </div>
                ) : (
                  messages.map((m) => {
                    const mine = m.senderId === publicProfile.uid;
                    const safeAttachment = sanitizeUrl(m.attachmentUrl);
                    const isImg = Boolean(safeAttachment && isImageAttachment(m.attachmentType, safeAttachment, m.attachmentName));
                    return (
                      <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[82%] sm:max-w-[74%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                            mine
                              ? 'bg-[#191E3B] text-white rounded-br-sm'
                              : 'bg-white dark:bg-[#171A26] border border-[#EBEBEB] dark:border-slate-800 text-[#191E3B] dark:text-white rounded-bl-sm'
                          }`}
                        >
                          {isImg && safeAttachment && (
                            <a
                              href={safeAttachment}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block mb-2 overflow-hidden rounded-xl border border-white/10"
                            >
                              <img
                                src={safeAttachment}
                                alt={m.attachmentName || 'Image partagée'}
                                referrerPolicy="no-referrer"
                                className="max-h-60 w-auto object-cover"
                              />
                            </a>
                          )}

                          {m.text && (
                            <p className="whitespace-pre-wrap break-words leading-relaxed">{m.text}</p>
                          )}

                          {safeAttachment && !isImg && (
                            <a
                              href={safeAttachment}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`mt-2 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium ${
                                mine
                                  ? 'bg-white/10 text-[#FFD43B] hover:bg-white/15'
                                  : 'bg-[#F8F9FC] dark:bg-[#11131B] text-[#191E3B] dark:text-[#FFD43B] hover:bg-[#FFF6CC]/60'
                              }`}
                            >
                              <FileText className="h-4 w-4 shrink-0" />
                              <span className="truncate">{m.attachmentName || 'Ouvrir la pièce jointe'}</span>
                              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-75" />
                            </a>
                          )}

                          <p
                            className={`mt-1 text-[10px] ${
                              mine ? 'text-slate-300 text-right' : 'text-slate-400'
                            }`}
                          >
                            {formatRelative(m.createdAt)}
                          </p>
                        </div>
                      </div>
                    );
                  })
                )}

                {peerTyping && (
                  <div className="flex justify-start">
                    <div className="rounded-2xl rounded-bl-sm border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#171A26] px-4 py-2 text-xs text-[#5E6375] dark:text-slate-400">
                      {activePeerName} écrit…
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              {isPeerBlocked ? (
                <div className="border-t border-[#EBEBEB] dark:border-slate-800 p-4 bg-white dark:bg-[#11131B] flex flex-wrap items-center justify-between gap-3 text-xs text-[#5E6375] dark:text-slate-400">
                  <span>Ce membre est bloqué. Vous ne pouvez pas lui envoyer de message.</span>
                  <button
                    type="button"
                    onClick={handleToggleBlock}
                    className="rounded-full kd-yellow-cta px-4 py-1.5 font-bold"
                  >
                    Débloquer
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={handleSubmit}
                  className="border-t border-[#EBEBEB] dark:border-slate-800 p-3.5 sm:p-4 bg-white dark:bg-[#11131B] space-y-2"
                >
                  <div className="flex items-end gap-2">
                    <label
                      title="Joindre un fichier (max 5 Mo)"
                      className={`cursor-pointer rounded-full border border-[#E2E4EC] dark:border-slate-700 p-2.5 text-[#191E3B] dark:text-slate-200 hover:bg-[#FFF6CC] dark:hover:bg-slate-800 transition-colors shrink-0 ${
                        uploading || !emailVerified ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      {uploading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Paperclip className="h-4 w-4" />
                      )}
                      <input
                        ref={fileInputRef}
                        type="file"
                        onChange={handleFileAttach}
                        className="hidden"
                        disabled={uploading || !emailVerified}
                      />
                    </label>

                    <textarea
                      rows={1}
                      maxLength={2000}
                      value={draft}
                      onChange={(e) => handleDraftChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void sendMessage(draft);
                        }
                      }}
                      placeholder={`Écrire un message à ${activePeerName}…`}
                      className="flex-1 resize-none rounded-2xl border border-[#E2E4EC] dark:border-slate-700 bg-[#F8F9FC] dark:bg-[#171A26] px-4 py-2.5 text-sm text-[#191E3B] dark:text-white placeholder:text-slate-400 focus:border-[#FFC400] focus:outline-none max-h-28"
                    />

                    <button
                      type="submit"
                      disabled={sending || uploading || (!draft.trim() && !uploading) || !emailVerified}
                      className="rounded-full kd-yellow-cta px-4 sm:px-5 py-2.5 text-sm font-bold inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
                    >
                      {sending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      <span className="hidden sm:inline">Envoyer</span>
                    </button>
                  </div>

                  {draft.length > 1600 && (
                    <p className="text-right text-[10px] text-slate-400 tabular-nums">
                      {draft.length} / 2000
                    </p>
                  )}
                </form>
              )}
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-[#FFF6CC] dark:bg-[#FFC400]/15 text-[#191E3B] dark:text-[#FFD43B]">
                <MessageSquarePlus className="h-8 w-8" />
              </div>
              <div className="space-y-1">
                <p className="text-base font-bold text-[#191E3B] dark:text-white">
                  Sélectionnez une discussion
                </p>
                <p className="text-sm text-[#5E6375] dark:text-slate-400 max-w-sm">
                  Ouvrez une conversation existante ou recherchez un membre pour démarrer un échange direct.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPickerOpen(true);
                  if (members.length === 0) void loadMembers();
                }}
                className="inline-flex items-center gap-2 rounded-full kd-yellow-cta px-5 py-2.5 text-sm font-bold"
              >
                <MessageSquarePlus className="h-4 w-4" />
                Nouveau message
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Member Picker Modal */}
      {pickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Choisir un membre à contacter"
        >
          <div className="w-full max-w-lg rounded-3xl border border-[#EBEBEB] dark:border-slate-800 bg-white dark:bg-[#11131B] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#EBEBEB] dark:border-slate-800">
              <div>
                <h2 className="text-base font-extrabold text-[#191E3B] dark:text-white">
                  Nouveau message
                </h2>
                <p className="text-xs text-[#5E6375] dark:text-slate-400">
                  Choisissez un membre de la communauté KONGO DIGITAL.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                aria-label="Fermer"
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-4 border-b border-[#EBEBEB] dark:border-slate-800">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  autoFocus
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Nom, @pseudo, métier ou ville…"
                  className="w-full rounded-full border border-[#E2E4EC] dark:border-slate-700 bg-[#F8F9FC] dark:bg-[#171A26] pl-10 pr-4 py-2.5 text-sm text-[#191E3B] dark:text-white focus:border-[#FFC400] focus:outline-none"
                />
              </div>
            </div>

            <div className="max-h-[360px] overflow-y-auto kd-scrollbar divide-y divide-[#F0F1F5] dark:divide-slate-800/80">
              {membersLoading ? (
                <div className="flex items-center justify-center p-10 text-slate-400 gap-2 text-xs">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Chargement des membres…</span>
                </div>
              ) : membersError ? (
                <div className="p-6 text-center text-xs text-red-600 dark:text-red-400">
                  {membersError}
                </div>
              ) : filteredMembers.length === 0 ? (
                <p className="p-8 text-center text-xs text-[#5E6375] dark:text-slate-400">
                  {members.length === 0
                    ? 'Aucun autre membre inscrit pour le moment.'
                    : 'Aucun membre ne correspond à votre recherche.'}
                </p>
              ) : (
                filteredMembers.map((m) => {
                  const isOnline = onlineUserIds.includes(m.uid);
                  return (
                    <button
                      key={m.uid}
                      type="button"
                      onClick={() => void startConversationWith(m.uid, m.displayName)}
                      className="w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left hover:bg-[#FFF8DC]/60 dark:hover:bg-[#171A26] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative shrink-0">
                          {m.photoUrl ? (
                            <img
                              src={m.photoUrl}
                              alt={m.displayName}
                              referrerPolicy="no-referrer"
                              className="h-10 w-10 rounded-full object-cover border border-[#E2E4EC] dark:border-slate-700"
                            />
                          ) : (
                            <div className="h-10 w-10 rounded-full bg-[#191E3B] text-[#FFD43B] flex items-center justify-center text-xs font-bold">
                              {getInitials(m.displayName)}
                            </div>
                          )}
                          <span
                            className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-[#11131B] ${
                              isOnline ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#191E3B] dark:text-white truncate">
                            {m.displayName}
                          </p>
                          <p className="text-xs text-[#5E6375] dark:text-slate-400 truncate">
                            {m.category}
                            {m.city ? ` · ${m.city}` : ''}
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full bg-[#FFF6CC] dark:bg-[#FFC400]/15 px-3 py-1 text-xs font-bold text-[#191E3B] dark:text-[#FFD43B] shrink-0">
                        Écrire
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
