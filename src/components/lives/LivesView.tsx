import React, { useEffect, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { Radio, Send, Share2, Square, Users, Video, VideoOff } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../lib/firebase';
import type { LiveStreamDoc } from '../../lib/types';
import { sanitizeUrl } from '../../lib/utils';

interface LivesViewProps {
  wsSend: (payload: Record<string, unknown>) => void;
  wsSubscribe: (handler: (payload: Record<string, unknown>) => void) => () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export const LivesView: React.FC<LivesViewProps> = ({ wsSend, wsSubscribe }) => {
  const { publicProfile, openAuthModal } = useAuth();
  const [streams, setStreams] = useState<LiveStreamDoc[]>([]);
  const [activeStream, setActiveStream] = useState<LiveStreamDoc | null>(null);
  const [isHosting, setIsHosting] = useState(false);
  const [viewerCount, setViewerCount] = useState(0);
  const [chatMessages, setChatMessages] = useState<{ id: string; senderName: string; text: string }[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Start form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<LiveStreamDoc['visibility']>('public');

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const hostPeerRef = useRef<RTCPeerConnection | null>(null);

  const loadStreams = async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'liveStreams'), where('status', '==', 'live'), limit(20))
      );
      setStreams(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LiveStreamDoc, 'id'>) })));
    } catch (err) {
      console.error('Load live streams error:', err);
    }
  };

  useEffect(() => {
    void loadStreams();
  }, []);

  // Subscribe to WebSocket signaling messages
  useEffect(() => {
    return wsSubscribe(async (msg) => {
      const type = String(msg.type || '');
      if (type === 'live:stats' && activeStream && msg.roomId === activeStream.id) {
        setViewerCount(Number(msg.viewerCount || 0));
      }

      if (type === 'live:viewer-joined' && isHosting && activeStream && localStreamRef.current) {
        const viewerClientId = String(msg.viewerClientId || '');
        if (!viewerClientId) return;
        const pc = new RTCPeerConnection(RTC_CONFIG);
        peerConnectionsRef.current.set(viewerClientId, pc);
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!);
        });
        pc.onicecandidate = (e) => {
          if (e.candidate) {
            wsSend({
              type: 'rtc:ice',
              targetClientId: viewerClientId,
              candidate: e.candidate,
            });
          }
        };
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        wsSend({
          type: 'rtc:offer',
          targetClientId: viewerClientId,
          sdp: offer,
        });
      }

      if (type === 'rtc:offer' && !isHosting && activeStream) {
        const fromClientId = String(msg.fromClientId || '');
        const pc = new RTCPeerConnection(RTC_CONFIG);
        hostPeerRef.current = pc;
        pc.ontrack = (e) => {
          if (remoteVideoRef.current && e.streams[0]) {
            remoteVideoRef.current.srcObject = e.streams[0];
          }
        };
        pc.onicecandidate = (e) => {
          if (e.candidate) {
            wsSend({
              type: 'rtc:ice',
              targetClientId: fromClientId,
              candidate: e.candidate,
            });
          }
        };
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        wsSend({
          type: 'rtc:answer',
          targetClientId: fromClientId,
          sdp: answer,
        });
      }

      if (type === 'rtc:answer' && isHosting) {
        const fromClientId = String(msg.fromClientId || '');
        const pc = peerConnectionsRef.current.get(fromClientId);
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
        }
      }

      if (type === 'rtc:ice') {
        const fromClientId = String(msg.fromClientId || '');
        const pc = isHosting ? peerConnectionsRef.current.get(fromClientId) : hostPeerRef.current;
        if (pc && msg.candidate) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate as RTCIceCandidateInit));
          } catch {
            // ignore late candidates
          }
        }
      }

      if (type === 'live:host-ended' && activeStream && msg.roomId === activeStream.id) {
        setError('Le créateur a terminé ce direct.');
        cleanupConnections();
        setActiveStream(null);
        void loadStreams();
      }
    });
  }, [wsSubscribe, wsSend, activeStream, isHosting]);

  // Firestore real-time chat for active stream
  useEffect(() => {
    if (!activeStream) {
      setChatMessages([]);
      return;
    }
    const q = query(
      collection(db, 'liveStreams', activeStream.id, 'chat'),
      orderBy('createdAt', 'asc'),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setChatMessages(
          snap.docs.map((d) => {
            const data = d.data() as { senderName: string; text: string };
            return { id: d.id, senderName: data.senderName, text: data.text };
          })
        );
      },
      () => {
        setChatMessages([]);
      }
    );
    return unsub;
  }, [activeStream]);

  const cleanupConnections = () => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    for (const pc of peerConnectionsRef.current.values()) {
      pc.close();
    }
    peerConnectionsRef.current.clear();
    if (hostPeerRef.current) {
      hostPeerRef.current.close();
      hostPeerRef.current = null;
    }
    wsSend({ type: 'live:leave' });
  };

  useEffect(() => {
    return () => {
      cleanupConnections();
    };
  }, []);

  const startLive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicProfile) {
      openAuthModal('signin');
      return;
    }
    setError(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      localStreamRef.current = media;

      const ref = await addDoc(collection(db, 'liveStreams'), {
        hostId: publicProfile.uid,
        hostName: publicProfile.displayName,
        hostUsername: publicProfile.username,
        hostAvatar: sanitizeUrl(publicProfile.photoUrl),
        title: title.trim(),
        description: description.trim(),
        visibility,
        status: 'live',
        viewersCount: 0,
        startedAt: serverTimestamp(),
      });

      const created: LiveStreamDoc = {
        id: ref.id,
        hostId: publicProfile.uid,
        hostName: publicProfile.displayName,
        hostUsername: publicProfile.username,
        hostAvatar: sanitizeUrl(publicProfile.photoUrl),
        title: title.trim(),
        description: description.trim(),
        visibility,
        status: 'live',
        viewersCount: 0,
        startedAt: new Date(),
      };

      setActiveStream(created);
      setIsHosting(true);
      setTitle('');
      setDescription('');

      window.setTimeout(() => {
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = media;
        }
      }, 60);

      wsSend({ type: 'live:join', roomId: ref.id, role: 'host' });
      wsSend({ type: 'live:announce', streamId: ref.id, title: created.title });
      await loadStreams();
    } catch (err) {
      setError(
        err instanceof Error
          ? `Accès caméra/micro requis pour démarrer un direct : ${err.message}`
          : 'Impossible d’accéder à la caméra ou au micro.'
      );
    }
  };

  const stopLive = async () => {
    if (activeStream && isHosting) {
      try {
        await updateDoc(doc(db, 'liveStreams', activeStream.id), {
          status: 'ended',
          endedAt: serverTimestamp(),
        });
      } catch {
        // ignore
      }
    }
    cleanupConnections();
    setIsHosting(false);
    setActiveStream(null);
    await loadStreams();
  };

  const joinStream = (stream: LiveStreamDoc) => {
    setError(null);
    setIsHosting(false);
    setActiveStream(stream);
    wsSend({ type: 'live:join', roomId: stream.id, role: 'viewer' });
  };

  const sendLiveChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicProfile || !activeStream || !chatDraft.trim()) return;
    const text = chatDraft.trim();
    setChatDraft('');
    await addDoc(collection(db, 'liveStreams', activeStream.id, 'chat'), {
      senderId: publicProfile.uid,
      senderName: publicProfile.displayName,
      text,
      createdAt: serverTimestamp(),
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Directs vidéo (WebRTC)
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Diffusion audio/vidéo réelle entre navigateur hôte et spectateurs avec chat en direct.
          </p>
        </div>
        {activeStream && (
          <button
            type="button"
            onClick={stopLive}
            className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
          >
            <Square className="h-3.5 w-3.5" />
            {isHosting ? 'Terminer le direct' : 'Quitter le direct'}
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {activeStream ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <div className="relative aspect-video overflow-hidden rounded-2xl border border-slate-800 bg-black">
              {isHosting ? (
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="h-full w-full object-cover"
                />
              ) : (
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  controls
                  className="h-full w-full object-cover"
                />
              )}
              <div className="absolute left-4 top-4 flex items-center gap-2 rounded-lg bg-black/75 px-3 py-1.5 text-xs font-semibold text-white">
                <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                EN DIRECT · {activeStream.visibility}
              </div>
              <div className="absolute right-4 top-4 flex items-center gap-1.5 rounded-lg bg-black/75 px-3 py-1.5 text-xs font-mono text-white">
                <Users className="h-3.5 w-3.5" /> {viewerCount}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">{activeStream.title}</h2>
                <p className="text-xs text-slate-500">
                  Par {activeStream.hostName} · {activeStream.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigator.clipboard.writeText(window.location.href)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
              >
                <Share2 className="h-3.5 w-3.5" /> Partager
              </button>
            </div>
          </div>

          {/* Live Chat */}
          <div className="lg:col-span-4 flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] overflow-hidden min-h-[380px]">
            <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-3 text-xs font-bold">
              Chat du direct
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 max-h-[320px]">
              {chatMessages.length === 0 ? (
                <p className="text-xs text-slate-500">Soyez le premier à réagir au direct.</p>
              ) : (
                chatMessages.map((m) => (
                  <div key={m.id} className="text-xs">
                    <span className="font-semibold text-[#2563EB] dark:text-[#60A5FA]">{m.senderName} : </span>
                    <span className="text-slate-700 dark:text-slate-300">{m.text}</span>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={sendLiveChat} className="border-t border-slate-200 dark:border-slate-800 p-3 flex gap-2">
              <input
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                placeholder={publicProfile ? 'Envoyer un commentaire...' : 'Connectez-vous pour commenter'}
                disabled={!publicProfile}
                className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={!publicProfile}
                className="rounded-xl bg-[#2563EB] p-2 text-white disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={startLive}
            className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-6 space-y-4"
          >
            <div className="flex items-center gap-2 text-[#D4AF37] text-xs font-semibold">
              <Video className="h-4 w-4" /> Démarrer une diffusion en direct
            </div>
            <input
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Titre de votre live"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm"
            />
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Sujet abordé, invités ou programme..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm resize-none"
            />
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as LiveStreamDoc['visibility'])}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141722] px-3 py-2.5 text-sm"
            >
              <option value="public">Direct public</option>
              <option value="subscribers">Réservé aux abonnés</option>
              <option value="private">Direct privé</option>
            </select>
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#2563EB] py-3 text-sm font-semibold text-white hover:bg-[#1D4ED8]"
            >
              <Radio className="h-4 w-4" /> Activer caméra & passer en direct
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Directs actifs ({streams.length})
            </h2>
            {streams.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
                <VideoOff className="mx-auto h-8 w-8 text-slate-400" />
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">
                  Aucun direct en cours pour le moment. Lancez le vôtre pour interagir avec votre audience.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {streams.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => joinStream(st)}
                    className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] p-5 hover:border-[#2563EB] transition-colors"
                  >
                    <p className="text-xs font-semibold text-red-500">EN DIRECT · {st.visibility}</p>
                    <h3 className="mt-1 font-bold text-slate-900 dark:text-white">{st.title}</h3>
                    <p className="mt-1 text-xs text-slate-500">Par {st.hostName}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
