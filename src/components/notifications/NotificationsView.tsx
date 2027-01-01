import React, { useEffect, useState } from 'react';
import { collection, doc, limit, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { Bell, CheckCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { db } from '../../lib/firebase';
import type { AppView, NotificationDoc } from '../../lib/types';
import { formatRelative } from '../../lib/utils';

interface NotificationsViewProps {
  onNavigate: (view: AppView) => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({ onNavigate }) => {
  const { publicProfile } = useAuth();
  const [items, setItems] = useState<NotificationDoc[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!publicProfile) return;
    setError(null);
    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', publicProfile.uid),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setError(null);
        setItems(
          snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationDoc, 'id'>) }))
            .sort((a, b) => {
              const ta = (a.createdAt as { seconds?: number } | null)?.seconds || 0;
              const tb = (b.createdAt as { seconds?: number } | null)?.seconds || 0;
              return tb - ta;
            })
        );
      },
      () => {
        setError('Impossible de charger les notifications pour le moment. Vérifiez votre connexion ou votre adresse e-mail.');
      }
    );
    return unsub;
  }, [publicProfile]);

  const markRead = async (n: NotificationDoc) => {
    if (!n.read) {
      try {
        await updateDoc(doc(db, 'notifications', n.id), { read: true });
      } catch {
        // non-blocking navigation
      }
    }
    const target = n.targetView as AppView;
    if (target) onNavigate(target);
  };

  const markAllRead = async () => {
    try {
      await Promise.all(
        items.filter((i) => !i.read).map((i) => updateDoc(doc(db, 'notifications', i.id), { read: true }))
      );
    } catch {
      setError('Impossible de marquer toutes les notifications comme lues.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Notifications
          </h1>
          <p className="text-sm text-slate-500">Alertes en temps réel sur votre activité.</p>
        </div>
        {items.some((i) => !i.read) && (
          <button
            type="button"
            onClick={markAllRead}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold"
          >
            <CheckCheck className="h-4 w-4" /> Tout marquer lu
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-12 text-center">
          <Bell className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-3 text-sm text-slate-500">Aucune notification pour le moment.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1118] divide-y divide-slate-200 dark:divide-slate-800">
          {items.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => markRead(n)}
              className={`w-full text-left px-5 py-4 transition-colors ${
                n.read ? 'opacity-70' : 'bg-[#2563EB]/5'
              } hover:bg-slate-50 dark:hover:bg-[#141722]`}
            >
              <div className="flex items-center justify-between gap-4">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{n.title}</p>
                <span className="text-xs text-slate-400">{formatRelative(n.createdAt)}</span>
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{n.body}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
