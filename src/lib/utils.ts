export function slugifyUsername(input: string): string {
  const base = input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return base.length >= 3 ? base : `talent-${Math.random().toString(36).slice(2, 7)}`;
}

export function sanitizeUrl(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/api/uploads/')
  ) {
    return trimmed;
  }
  return '';
}

export function computeCommission(amountUsd: number) {
  const safe = Math.max(0, Math.round(amountUsd * 100) / 100);
  const commissionUsd = Math.round(safe * 0.1 * 100) / 100;
  const sellerNetUsd = Math.round((safe - commissionUsd) * 100) / 100;
  return { amountUsd: safe, commissionUsd, sellerNetUsd };
}

export function formatUsd(value: number): string {
  return new Intl.NumberFormat('fr-FR', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatDate(value: unknown): string {
  if (!value) return '—';
  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    date = (value as { toDate: () => Date }).toDate();
  } else if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) date = parsed;
  }
  if (!date) return 'À l’instant';
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatRelative(value: unknown): string {
  if (!value) return 'À l’instant';
  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    date = (value as { toDate: () => Date }).toDate();
  }
  if (!date) return 'À l’instant';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'À l’instant';
  if (diffSec < 3600) return `Il y a ${Math.floor(diffSec / 60)} min`;
  if (diffSec < 86400) return `Il y a ${Math.floor(diffSec / 3600)} h`;
  return formatDate(date);
}

export function extractHashtags(text: string): string[] {
  const matches = text.match(/#([a-zA-Z0-9À-ÿ_-]{2,32})/g) || [];
  return Array.from(new Set(matches.map((m) => m.slice(1).toLowerCase()))).slice(0, 10);
}

export async function uploadFileToServer(file: File): Promise<{
  url: string;
  originalName: string;
  sizeBytes: number;
  mimeType: string;
}> {
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('La taille maximale autorisée est de 5 Mo.');
  }
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error('Impossible de lire le fichier.'));
    reader.readAsDataURL(file);
  });

  const response = await fetch('/api/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type,
      dataBase64: base64,
    }),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || 'Échec du téléversement.');
  }
  return payload;
}

export async function uploadDeliverableToServer(file: File): Promise<{
  storedName: string;
  originalName: string;
  sizeBytes: number;
  mimeType: string;
}> {
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('La taille maximale autorisée est de 5 Mo.');
  }
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIndex = result.indexOf(',');
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error('Impossible de lire le fichier.'));
    reader.readAsDataURL(file);
  });

  const response = await fetch('/api/uploads/deliverable', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type,
      dataBase64: base64,
    }),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || 'Échec du téléversement du fichier livrable.');
  }
  return payload;
}

export function paymentMethodLabel(id: string): string {
  const map: Record<string, string> = {
    mpesa: 'M-Pesa',
    orange_money: 'Orange Money',
    airtel_money: 'Airtel Money',
    afrimoney: 'Afrimoney',
    visa: 'Visa',
    mastercard: 'Mastercard',
    bank_transfer: 'Virement bancaire',
    free: 'Gratuit',
  };
  return map[id] || id;
}

export function paymentStatusLabel(status: string): string {
  const map: Record<string, string> = {
    pending_webhook: 'En attente de confirmation',
    paid: 'Payé (vérifié)',
    failed: 'Échoué',
    refunded: 'Remboursé',
    disputed: 'Litige ouvert',
  };
  return map[status] || status;
}

export function fulfillmentStatusLabel(status: string): string {
  const map: Record<string, string> = {
    received: 'Commande reçue',
    in_progress: 'En cours',
    awaiting_delivery: 'En attente de livraison',
    delivered: 'Livrée',
    completed: 'Terminée',
    cancelled: 'Annulée',
  };
  return map[status] || status;
}

export const GENERATED_ASSETS = {
  hero: '/src/assets/images/hero_kongo_yellow_1798794541694.jpg',
  heroAlt: '/src/assets/images/hero_kongo_digital_1798790310776.jpg',
  courseDev: '/src/assets/images/showcase_courses_yellow_1798794542859.jpg',
  productDesign: '/src/assets/images/showcase_products_yellow_1798794543209.jpg',
  serviceMedia: '/src/assets/images/showcase_services_yellow_1798794541278.jpg',
  avatar1: '/src/assets/images/avatar_creator_1_1798790311319.jpg',
  avatar2: '/src/assets/images/avatar_creator_2_1798790312351.jpg',
};
