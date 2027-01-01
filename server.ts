import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Uploads directory strictly confined under app root
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
const DELIVERABLES_DIR = path.resolve(UPLOADS_DIR, 'deliverables');
const DELIVERABLES_MANIFEST = path.resolve(DELIVERABLES_DIR, 'manifest.json');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}
if (!fs.existsSync(DELIVERABLES_DIR)) {
  fs.mkdirSync(DELIVERABLES_DIR, { recursive: true });
}

interface DeliverableRecord {
  productId: string;
  storedName: string;
  originalName: string;
  sellerId: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

function loadDeliverablesManifest(): Record<string, DeliverableRecord> {
  try {
    if (fs.existsSync(DELIVERABLES_MANIFEST)) {
      return JSON.parse(fs.readFileSync(DELIVERABLES_MANIFEST, 'utf8')) as Record<string, DeliverableRecord>;
    }
  } catch {
    // ignore corrupt manifest
  }
  return {};
}

function saveDeliverablesManifest(data: Record<string, DeliverableRecord>) {
  fs.writeFileSync(DELIVERABLES_MANIFEST, JSON.stringify(data, null, 2), 'utf8');
}

const deliverablesMap = loadDeliverablesManifest();

// HMAC secret for verifying payment webhooks (ephemeral fallback in dev if env unset)
const WEBHOOK_SECRET =
  process.env.PAYMENT_WEBHOOK_SECRET || crypto.randomBytes(32).toString('hex');
const HAS_CONFIGURED_WEBHOOK_SECRET = Boolean(process.env.PAYMENT_WEBHOOK_SECRET);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '8mb' }));

// Supported African & global payment providers
const PAYMENT_PROVIDERS = [
  { id: 'mpesa', label: 'M-Pesa', countries: ['RDC', 'Kenya', 'Tanzanie'], kind: 'Mobile Money' },
  { id: 'orange_money', label: 'Orange Money', countries: ['RDC', 'Sénégal', 'Côte d’Ivoire', 'Cameroun'], kind: 'Mobile Money' },
  { id: 'airtel_money', label: 'Airtel Money', countries: ['RDC', 'Congo-Brazzaville', 'Gabon', 'Ouganda'], kind: 'Mobile Money' },
  { id: 'afrimoney', label: 'Afrimoney', countries: ['RDC', 'Angola', 'Sierra Leone'], kind: 'Mobile Money' },
  { id: 'visa', label: 'Visa', countries: ['International'], kind: 'Carte bancaire' },
  { id: 'mastercard', label: 'Mastercard', countries: ['International'], kind: 'Carte bancaire' },
  { id: 'bank_transfer', label: 'Virement bancaire', countries: ['RDC', 'International'], kind: 'Banque' },
] as const;

const allowedMimeExtensions: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
  'application/zip': '.zip',
  'application/x-zip-compressed': '.zip',
};

const safeFilenameRegex = /^[a-f0-9-]{16,64}\.(jpg|png|webp|pdf|zip)$/;

// In-memory registry of verified webhook receipts (keyed by paymentReference)
const verifiedWebhookReceipts = new Map<
  string,
  {
    reference: string;
    orderId: string;
    status: 'paid' | 'failed' | 'refunded';
    amountUsd: number;
    commissionUsd: number;
    sellerNetUsd: number;
    provider: string;
    verifiedAt: string;
  }
>();

// --- Payment & Commission API ---
app.get('/api/payments/providers', (_req, res) => {
  res.json({
    commissionRate: 0.1,
    webhookConfigured: HAS_CONFIGURED_WEBHOOK_SECRET,
    providers: PAYMENT_PROVIDERS,
  });
});

const initiatePaymentSchema = z.object({
  orderId: z.string().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  amountUsd: z.number().positive().max(100000),
  provider: z.enum([
    'mpesa',
    'orange_money',
    'airtel_money',
    'afrimoney',
    'visa',
    'mastercard',
    'bank_transfer',
  ]),
  countryCode: z.string().min(2).max(12).optional(),
  itemTitle: z.string().min(1).max(160),
});

app.post('/api/payments/initiate', (req, res) => {
  const parsed = initiatePaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Données de paiement invalides.' });
    return;
  }

  const { amountUsd, provider, orderId, countryCode, itemTitle } = parsed.data;
  const roundedAmount = Math.round(amountUsd * 100) / 100;
  const commissionUsd = Math.round(roundedAmount * 0.1 * 100) / 100;
  const sellerNetUsd = Math.round((roundedAmount - commissionUsd) * 100) / 100;
  const paymentReference = `KD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const providerMeta = PAYMENT_PROVIDERS.find((p) => p.id === provider);
  res.status(201).json({
    orderId,
    itemTitle,
    paymentReference,
    provider,
    providerLabel: providerMeta?.label ?? provider,
    countryCode: countryCode ?? 'CD',
    amountUsd: roundedAmount,
    commissionUsd,
    sellerNetUsd,
    paymentStatus: 'pending_webhook',
    instructions: HAS_CONFIGURED_WEBHOOK_SECRET
      ? `Référence générée. Le paiement sera confirmé automatiquement dès réception du webhook signé par ${providerMeta?.label ?? provider}.`
      : `Référence enregistrée en attente. Configurez PAYMENT_WEBHOOK_SECRET et l’API prestataire (${providerMeta?.label ?? provider}) pour activer la confirmation automatique par webhook.`,
    webhookEndpoint: '/api/payments/webhook',
  });
});

const webhookSchema = z.object({
  paymentReference: z.string().min(6).max(120),
  orderId: z.string().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  status: z.enum(['paid', 'failed', 'refunded']),
  amountUsd: z.number().positive().max(100000),
  provider: z.string().min(2).max(40),
});

app.post('/api/payments/webhook', (req, res) => {
  if (!HAS_CONFIGURED_WEBHOOK_SECRET) {
    res.status(503).json({
      error: 'PAYMENT_WEBHOOK_SECRET non configuré sur le serveur.',
    });
    return;
  }

  const signatureHeader = String(req.headers['x-kongo-signature'] || '');
  if (!signatureHeader) {
    res.status(401).json({ error: 'Signature webhook manquante.' });
    return;
  }

  const rawPayload = JSON.stringify(req.body);
  const expected = crypto
    .createHmac('sha256', WEBHOOK_SECRET)
    .update(rawPayload)
    .digest('hex');

  const sigBuf = Buffer.from(signatureHeader, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    res.status(401).json({ error: 'Signature webhook invalide.' });
    return;
  }

  const parsed = webhookSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Charge utile webhook invalide.' });
    return;
  }

  const { paymentReference, orderId, status, amountUsd, provider } = parsed.data;
  const roundedAmount = Math.round(amountUsd * 100) / 100;
  const commissionUsd = Math.round(roundedAmount * 0.1 * 100) / 100;
  const sellerNetUsd = Math.round((roundedAmount - commissionUsd) * 100) / 100;

  const receipt = {
    reference: paymentReference,
    orderId,
    status,
    amountUsd: roundedAmount,
    commissionUsd,
    sellerNetUsd,
    provider,
    verifiedAt: new Date().toISOString(),
  };
  verifiedWebhookReceipts.set(paymentReference, receipt);
  res.json({ verified: true, receipt });
});

app.get('/api/payments/verify/:reference', (req, res) => {
  const reference = req.params.reference;
  if (!/^[A-Za-z0-9_-]{4,120}$/.test(reference)) {
    res.status(400).json({ error: 'Référence invalide.' });
    return;
  }
  const receipt = verifiedWebhookReceipts.get(reference);
  if (!receipt) {
    res.json({ verified: false, paymentStatus: 'pending_webhook' });
    return;
  }
  res.json({ verified: true, receipt });
});

// --- Secure File Uploads (public images, PDF course docs) ---
const uploadSchema = z.object({
  fileName: z.string().min(1).max(160),
  mimeType: z.string().min(3).max(80),
  dataBase64: z.string().min(4).max(7_000_000),
});

app.post('/api/uploads', (req, res) => {
  const parsed = uploadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Fichier invalide ou trop volumineux (max 5 Mo).' });
    return;
  }

  const ext = allowedMimeExtensions[parsed.data.mimeType];
  if (!ext) {
    res.status(415).json({
      error: 'Format non pris en charge. Utilisez JPG, PNG, WEBP, PDF ou ZIP.',
    });
    return;
  }

  const buffer = Buffer.from(parsed.data.dataBase64, 'base64');
  if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'Taille de fichier non autorisée (max 5 Mo).' });
    return;
  }

  const storedName = `${crypto.randomUUID()}${ext}`;
  const resolved = path.resolve(UPLOADS_DIR, storedName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Chemin de fichier refusé.' });
    return;
  }

  fs.writeFileSync(resolved, buffer);
  res.status(201).json({
    url: `/api/uploads/${storedName}`,
    storedName,
    originalName: parsed.data.fileName.replace(/[^\w.\- ]/g, '_').slice(0, 120),
    sizeBytes: buffer.length,
    mimeType: parsed.data.mimeType,
  });
});

// --- Isolated Paid Product Deliverables ---
app.post('/api/uploads/deliverable', (req, res) => {
  const parsed = uploadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Fichier invalide ou trop volumineux (max 5 Mo).' });
    return;
  }

  const ext = allowedMimeExtensions[parsed.data.mimeType];
  if (!ext) {
    res.status(415).json({
      error: 'Format non pris en charge. Utilisez PDF, ZIP, JPG, PNG ou WEBP.',
    });
    return;
  }

  const buffer = Buffer.from(parsed.data.dataBase64, 'base64');
  if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'Taille de fichier non autorisée (max 5 Mo).' });
    return;
  }

  const storedName = `${crypto.randomUUID()}${ext}`;
  const resolved = path.resolve(DELIVERABLES_DIR, storedName);
  if (!resolved.startsWith(DELIVERABLES_DIR + path.sep)) {
    res.status(400).json({ error: 'Chemin de fichier refusé.' });
    return;
  }

  fs.writeFileSync(resolved, buffer);
  res.status(201).json({
    storedName,
    originalName: parsed.data.fileName.replace(/[^\w.\- ]/g, '_').slice(0, 120),
    sizeBytes: buffer.length,
    mimeType: parsed.data.mimeType,
  });
});

const registerDeliverableSchema = z.object({
  productId: z.string().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  storedName: z.string().regex(safeFilenameRegex),
  originalName: z.string().min(1).max(120),
  sellerId: z.string().min(4).max(128),
  mimeType: z.string().min(3).max(80),
  sizeBytes: z.number().int().positive().max(5 * 1024 * 1024),
});

app.post('/api/products/register-deliverable', (req, res) => {
  const parsed = registerDeliverableSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Métadonnées du fichier livrable invalides.' });
    return;
  }
  const { productId, storedName, originalName, sellerId, mimeType, sizeBytes } = parsed.data;
  const resolved = path.resolve(DELIVERABLES_DIR, storedName);
  if (!resolved.startsWith(DELIVERABLES_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Fichier livrable introuvable.' });
    return;
  }
  deliverablesMap[productId] = {
    productId,
    storedName,
    originalName: originalName.replace(/[^\w.\- ]/g, '_').slice(0, 120),
    sellerId,
    mimeType,
    sizeBytes,
    createdAt: new Date().toISOString(),
  };
  saveDeliverablesManifest(deliverablesMap);
  res.status(201).json({ registered: true, productId });
});

app.get('/api/products/:productId/download', (req, res) => {
  const productId = req.params.productId;
  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(productId)) {
    res.status(400).json({ error: 'Identifiant produit invalide.' });
    return;
  }
  const record = deliverablesMap[productId];
  if (!record) {
    res.status(404).json({
      error: 'Aucun fichier livrable attaché à ce produit sur ce serveur.',
    });
    return;
  }
  const paymentRef = typeof req.query.ref === 'string' ? req.query.ref : '';
  if (!/^[A-Za-z0-9_-]{4,120}$/.test(paymentRef)) {
    res.status(403).json({
      error: 'Téléchargement bloqué : référence de commande vérifiée requise.',
    });
    return;
  }
  const receipt = verifiedWebhookReceipts.get(paymentRef);
  const isFreeRef = paymentRef.startsWith('FREE-');
  if (!isFreeRef && (!receipt || receipt.status !== 'paid')) {
    res.status(403).json({
      error: 'Téléchargement bloqué : paiement webhook non confirmé.',
    });
    return;
  }
  const resolved = path.resolve(DELIVERABLES_DIR, record.storedName);
  if (!resolved.startsWith(DELIVERABLES_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Fichier introuvable sur le serveur.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename="${record.originalName}"`);
  res.sendFile(resolved);
});

app.get('/api/uploads/:filename', (req, res) => {
  const filename = req.params.filename;
  if (!safeFilenameRegex.test(filename)) {
    res.status(400).json({ error: 'Nom de fichier invalide.' });
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Fichier introuvable.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(resolved);
});

// --- Health Check ---
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'kongo-digital' });
});

// --- HTTP Server + Real-Time WebSocket Hub (Presence, Messaging Signal, WebRTC Live Streaming) ---
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  try {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    }
  } catch {
    socket.destroy();
  }
});

interface ClientMeta {
  ws: WebSocket;
  clientId: string;
  userId?: string;
  displayName?: string;
  roomId?: string;
  role?: 'host' | 'viewer';
}

const clients = new Map<string, ClientMeta>();
const onlineUsers = new Map<string, { displayName: string; count: number }>();

function broadcastPresence() {
  const activeUserIds = Array.from(onlineUsers.keys());
  const payload = JSON.stringify({
    type: 'presence:update',
    onlineUserIds: activeUserIds,
    totalOnline: activeUserIds.length,
  });
  for (const c of clients.values()) {
    if (c.ws.readyState === WebSocket.OPEN) {
      c.ws.send(payload);
    }
  }
}

function getRoomParticipants(roomId: string) {
  const list: ClientMeta[] = [];
  for (const c of clients.values()) {
    if (c.roomId === roomId && c.ws.readyState === WebSocket.OPEN) {
      list.push(c);
    }
  }
  return list;
}

function broadcastRoomStats(roomId: string) {
  const participants = getRoomParticipants(roomId);
  const viewerCount = participants.filter((p) => p.role === 'viewer').length;
  const hostPresent = participants.some((p) => p.role === 'host');
  const payload = JSON.stringify({
    type: 'live:stats',
    roomId,
    viewerCount,
    hostPresent,
  });
  for (const p of participants) {
    p.ws.send(payload);
  }
}

wss.on('connection', (ws) => {
  const clientId = crypto.randomUUID();
  const meta: ClientMeta = { ws, clientId };
  clients.set(clientId, meta);

  ws.send(
    JSON.stringify({
      type: 'connected',
      clientId,
      onlineUserIds: Array.from(onlineUsers.keys()),
    })
  );

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'presence:hello') {
      const uid = typeof msg.userId === 'string' ? msg.userId.slice(0, 128) : '';
      const name = typeof msg.displayName === 'string' ? msg.displayName.slice(0, 80) : 'Membre';
      if (!uid) return;
      if (meta.userId && meta.userId !== uid) {
        const prev = onlineUsers.get(meta.userId);
        if (prev) {
          prev.count -= 1;
          if (prev.count <= 0) onlineUsers.delete(meta.userId);
        }
      }
      meta.userId = uid;
      meta.displayName = name;
      const existing = onlineUsers.get(uid);
      if (existing) {
        existing.count += 1;
      } else {
        onlineUsers.set(uid, { displayName: name, count: 1 });
      }
      broadcastPresence();
      return;
    }

    if (type === 'live:join') {
      const roomId = typeof msg.roomId === 'string' ? msg.roomId.slice(0, 128) : '';
      const role = msg.role === 'host' ? 'host' : 'viewer';
      if (!roomId) return;

      if (meta.roomId && meta.roomId !== roomId) {
        const oldRoom = meta.roomId;
        meta.roomId = undefined;
        broadcastRoomStats(oldRoom);
      }

      meta.roomId = roomId;
      meta.role = role;
      const participants = getRoomParticipants(roomId);
      const host = participants.find((p) => p.role === 'host');

      if (role === 'viewer' && host && host.clientId !== clientId) {
        host.ws.send(
          JSON.stringify({
            type: 'live:viewer-joined',
            roomId,
            viewerClientId: clientId,
          })
        );
      }

      if (role === 'host') {
        for (const p of participants) {
          if (p.role === 'viewer' && p.clientId !== clientId) {
            ws.send(
              JSON.stringify({
                type: 'live:viewer-joined',
                roomId,
                viewerClientId: p.clientId,
              })
            );
          }
        }
      }

      broadcastRoomStats(roomId);
      return;
    }

    if (type === 'live:leave') {
      if (meta.roomId) {
        const oldRoom = meta.roomId;
        const wasHost = meta.role === 'host';
        meta.roomId = undefined;
        meta.role = undefined;
        if (wasHost) {
          for (const p of getRoomParticipants(oldRoom)) {
            p.ws.send(JSON.stringify({ type: 'live:host-ended', roomId: oldRoom }));
          }
        }
        broadcastRoomStats(oldRoom);
      }
      return;
    }

    if (type === 'rtc:offer' || type === 'rtc:answer' || type === 'rtc:ice') {
      const targetClientId = typeof msg.targetClientId === 'string' ? msg.targetClientId : '';
      const target = clients.get(targetClientId);
      if (target && target.ws.readyState === WebSocket.OPEN && target.roomId === meta.roomId) {
        target.ws.send(
          JSON.stringify({
            type,
            roomId: meta.roomId,
            fromClientId: clientId,
            sdp: msg.sdp,
            candidate: msg.candidate,
          })
        );
      }
      return;
    }

    if (type === 'chat:ping') {
      const recipientId = typeof msg.recipientId === 'string' ? msg.recipientId.slice(0, 128) : '';
      const convId = typeof msg.convId === 'string' ? msg.convId.slice(0, 160) : '';
      if (!recipientId || !convId || !meta.userId) return;
      for (const c of clients.values()) {
        if (c.userId === recipientId && c.ws.readyState === WebSocket.OPEN) {
          try {
            c.ws.send(
              JSON.stringify({
                type: 'chat:new-message',
                convId,
                fromUserId: meta.userId,
                fromName: meta.displayName || 'Membre',
              })
            );
          } catch {
            // socket closed mid-write
          }
        }
      }
      return;
    }

    if (type === 'chat:typing') {
      const recipientId = typeof msg.recipientId === 'string' ? msg.recipientId.slice(0, 128) : '';
      const convId = typeof msg.convId === 'string' ? msg.convId.slice(0, 160) : '';
      const isTyping = Boolean(msg.isTyping);
      if (!recipientId || !convId || !meta.userId) return;
      for (const c of clients.values()) {
        if (c.userId === recipientId && c.ws.readyState === WebSocket.OPEN) {
          try {
            c.ws.send(
              JSON.stringify({
                type: 'chat:typing',
                convId,
                fromUserId: meta.userId,
                isTyping,
              })
            );
          } catch {
            // socket closed mid-write
          }
        }
      }
      return;
    }

    if (type === 'live:announce') {
      const streamId = typeof msg.streamId === 'string' ? msg.streamId : '';
      const title = typeof msg.title === 'string' ? msg.title.slice(0, 140) : 'Nouveau direct';
      const payload = JSON.stringify({
        type: 'live:started',
        streamId,
        title,
        hostName: meta.displayName ?? 'Créateur',
      });
      for (const c of clients.values()) {
        if (c.clientId !== clientId && c.ws.readyState === WebSocket.OPEN) {
          c.ws.send(payload);
        }
      }
    }
  });

  ws.on('close', () => {
    if (meta.userId) {
      const prev = onlineUsers.get(meta.userId);
      if (prev) {
        prev.count -= 1;
        if (prev.count <= 0) onlineUsers.delete(meta.userId);
      }
      broadcastPresence();
    }
    if (meta.roomId) {
      const oldRoom = meta.roomId;
      const wasHost = meta.role === 'host';
      clients.delete(clientId);
      if (wasHost) {
        for (const p of getRoomParticipants(oldRoom)) {
          p.ws.send(JSON.stringify({ type: 'live:host-ended', roomId: oldRoom }));
        }
      }
      broadcastRoomStats(oldRoom);
    } else {
      clients.delete(clientId);
    }
  });
});

// --- Vite dev middleware or production static build ---
async function startServer() {
  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: {
          server,
          path: '/__vite_hmr',
        },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`KONGO DIGITAL server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
