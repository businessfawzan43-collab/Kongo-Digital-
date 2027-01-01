import { useCallback, useEffect, useRef, useState } from 'react';

type RealtimeHandler = (payload: Record<string, unknown>) => void;

export function useRealtimeSocket(userId?: string, displayName?: string) {
  const wsRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef<Set<RealtimeHandler>>(new Set());
  const [connected, setConnected] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [clientId, setClientId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let reconnectTimer: number | null = null;
    let retryDelay = 2500;

    const connect = () => {
      if (!active) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      let socket: WebSocket;
      try {
        socket = new WebSocket(url);
      } catch {
        if (active) {
          reconnectTimer = window.setTimeout(connect, retryDelay);
          retryDelay = Math.min(retryDelay * 1.5, 15000);
        }
        return;
      }
      wsRef.current = socket;

      socket.onopen = () => {
        if (!active) return;
        retryDelay = 2500;
        setConnected(true);
        if (userId) {
          socket.send(
            JSON.stringify({
              type: 'presence:hello',
              userId,
              displayName: displayName || 'Membre',
            })
          );
        }
      };

      socket.onmessage = (event) => {
        if (!active) return;
        try {
          const data = JSON.parse(String(event.data)) as Record<string, unknown>;
          if (data.type === 'connected') {
            setClientId(typeof data.clientId === 'string' ? data.clientId : null);
            if (Array.isArray(data.onlineUserIds)) {
              setOnlineUserIds(data.onlineUserIds.map(String));
            }
          } else if (data.type === 'presence:update' && Array.isArray(data.onlineUserIds)) {
            setOnlineUserIds(data.onlineUserIds.map(String));
          }
          for (const handler of listenersRef.current) {
            handler(data);
          }
        } catch {
          // ignore malformed messages
        }
      };

      socket.onerror = () => {
        // Handled cleanly by onclose retry logic
      };

      socket.onclose = () => {
        if (!active) return;
        setConnected(false);
        reconnectTimer = window.setTimeout(connect, retryDelay);
        retryDelay = Math.min(retryDelay * 1.5, 15000);
      };
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [userId, displayName]);

  const send = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const subscribe = useCallback((handler: RealtimeHandler) => {
    listenersRef.current.add(handler);
    return () => {
      listenersRef.current.delete(handler);
    };
  }, []);

  return { connected, onlineUserIds, clientId, send, subscribe };
}
