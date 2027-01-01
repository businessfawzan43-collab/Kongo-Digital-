export const ADMIN_EMAIL = 'businessfawzan43@gmail.com';
export const WHATSAPP_NUMBER = '+243891971523';
export const WHATSAPP_LINK =
  'https://wa.me/243891971523?text=' +
  encodeURIComponent(
    "Bonjour, je contacte le service client de KONGO DIGITAL. J'ai besoin d'assistance concernant la plateforme."
  );

export const COMMISSION_RATE = 0.1;

export const PROFESSIONAL_CATEGORIES = [
  'Créateur de contenu',
  'Entrepreneur digital',
  'Freelance',
  'Graphiste',
  'Développeur',
  'Community manager',
  'Formateur',
  'Consultant',
  'Agence digitale',
  'Marketeur digital',
  'Influenceur',
] as const;

export const PRODUCT_CATEGORIES = [
  'E-book',
  'PDF',
  'Formation',
  'Template Canva',
  'Template graphique',
  'Logiciel',
  'Application',
  'Pack de ressources',
  'Document professionnel',
  'Vidéo éducative',
  'Fichier ZIP',
  'Guide numérique',
] as const;

export const SERVICE_CATEGORIES = [
  'Création de logos',
  'Montage vidéo',
  'Community management',
  'Publicité digitale',
  'Création de sites web',
  'Développement d’applications',
  'Automatisation IA',
  'Rédaction web',
  'Traduction',
  'Marketing digital',
  'Graphisme',
  'Formation',
  'Consulting',
] as const;

export const AFRICAN_COUNTRIES = [
  'RD Congo',
  'Congo-Brazzaville',
  'Côte d’Ivoire',
  'Sénégal',
  'Cameroun',
  'Gabon',
  'Rwanda',
  'Burundi',
  'Kenya',
  'Maroc',
  'Bénin',
  'Togo',
  'Mali',
  'Burkina Faso',
  'Autre',
] as const;

export const PAYMENT_METHODS = [
  { id: 'mpesa', label: 'M-Pesa', kind: 'Mobile Money (RDC / Est Afrique)' },
  { id: 'orange_money', label: 'Orange Money', kind: 'Mobile Money (RDC / Afrique Ouest)' },
  { id: 'airtel_money', label: 'Airtel Money', kind: 'Mobile Money (RDC / Afrique Centrale)' },
  { id: 'afrimoney', label: 'Afrimoney', kind: 'Mobile Money (RDC / Angola)' },
  { id: 'visa', label: 'Visa', kind: 'Carte bancaire' },
  { id: 'mastercard', label: 'Mastercard', kind: 'Carte bancaire' },
  { id: 'bank_transfer', label: 'Virement bancaire', kind: 'Banque' },
] as const;

export type PaymentMethodId = (typeof PAYMENT_METHODS)[number]['id'] | 'free';

export type PlanId = 'free' | 'pro' | 'business';

export type AppView =
  | 'landing'
  | 'dashboard'
  | 'feed'
  | 'products'
  | 'courses'
  | 'services'
  | 'portfolio'
  | 'messages'
  | 'lives'
  | 'wallet'
  | 'plans'
  | 'notifications'
  | 'admin';

export interface ExperienceItem {
  role: string;
  company: string;
  period: string;
  summary: string;
}

export interface ProjectItem {
  title: string;
  description: string;
  url: string;
  mediaUrl?: string;
}

export interface TestimonialItem {
  author: string;
  role: string;
  quote: string;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  username: string;
  category: string;
  bio: string;
  country: string;
  city: string;
  photoUrl?: string;
  websiteUrl?: string;
  skills?: string[];
  experiences?: ExperienceItem[];
  projects?: ProjectItem[];
  testimonials?: TestimonialItem[];
  availableForHire?: boolean;
  verified: boolean;
  suspended: boolean;
  plan: PlanId;
  followersCount: number;
  viewsCount: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PrivateUserInfo {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  whatsapp: string;
  role: 'member' | 'admin';
  plan: PlanId;
  planStatus: 'active' | 'pending_renewal' | 'expired';
  planExpiresAt?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type PostType =
  | 'text'
  | 'image'
  | 'video'
  | 'link'
  | 'project'
  | 'news'
  | 'tip'
  | 'achievement'
  | 'offer';

export interface PostDoc {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorAvatar?: string;
  authorCategory: string;
  authorVerified?: boolean;
  content: string;
  postType: PostType;
  mediaUrl?: string;
  linkUrl?: string;
  hashtags: string[];
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CommentDoc {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar?: string;
  content: string;
  createdAt: unknown;
}

export interface ProductDoc {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerUsername: string;
  title: string;
  description: string;
  category: string;
  priceUsd: number;
  coverUrl?: string;
  fileFormat: string;
  fileSizeLabel?: string;
  deliveryFileName?: string;
  hasStockLimit: boolean;
  stock: number;
  salesCount: number;
  active: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CourseDoc {
  id: string;
  instructorId: string;
  instructorName: string;
  instructorUsername: string;
  title: string;
  description: string;
  category: string;
  level: 'Débutant' | 'Intermédiaire' | 'Avancé' | 'Tous niveaux';
  priceUsd: number;
  isFree: boolean;
  coverUrl?: string;
  durationLabel?: string;
  studentsCount: number;
  active: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface CourseModuleDoc {
  id: string;
  title: string;
  summary: string;
  videoUrl?: string;
  pdfUrl?: string;
  exercisePrompt?: string;
  orderIndex: number;
  durationMin: number;
  createdAt: unknown;
}

export interface EnrollmentDoc {
  id: string;
  learnerId: string;
  courseId: string;
  instructorId: string;
  learnerName?: string;
  courseTitle?: string;
  completedModuleIds: string[];
  progressPercent: number;
  certificateIssued: boolean;
  certificateId?: string;
  status: 'active' | 'completed';
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ServiceDoc {
  id: string;
  providerId: string;
  providerName: string;
  providerUsername: string;
  title: string;
  description: string;
  category: string;
  priceUsd: number;
  deliveryDays: number;
  coverUrl?: string;
  portfolioUrl?: string;
  ratingSum: number;
  ratingCount: number;
  ordersCount: number;
  active: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ReviewDoc {
  id: string;
  authorId: string;
  authorName: string;
  rating: number;
  comment: string;
  createdAt: unknown;
}

export interface OrderDoc {
  id: string;
  buyerId: string;
  sellerId: string;
  buyerName: string;
  sellerName: string;
  itemType: 'product' | 'course' | 'service' | 'subscription';
  itemId: string;
  itemTitle: string;
  amountUsd: number;
  commissionUsd: number;
  sellerNetUsd: number;
  paymentMethod: PaymentMethodId;
  paymentStatus: 'pending_webhook' | 'paid' | 'failed' | 'refunded' | 'disputed';
  fulfillmentStatus:
    | 'received'
    | 'in_progress'
    | 'awaiting_delivery'
    | 'delivered'
    | 'completed'
    | 'cancelled';
  paymentReference: string;
  note?: string;
  countryCode?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface WithdrawalDoc {
  id: string;
  sellerId: string;
  sellerName: string;
  amountUsd: number;
  method: 'mpesa' | 'orange_money' | 'airtel_money' | 'afrimoney' | 'bank_transfer';
  accountDestination: string;
  status: 'pending' | 'processing' | 'paid' | 'rejected';
  adminNote?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface LiveStreamDoc {
  id: string;
  hostId: string;
  hostName: string;
  hostUsername: string;
  hostAvatar?: string;
  title: string;
  description: string;
  visibility: 'public' | 'private' | 'subscribers';
  status: 'live' | 'ended';
  viewersCount: number;
  startedAt: unknown;
  endedAt?: unknown;
}

export interface ConversationDoc {
  id: string;
  participantIds: string[];
  participantNames: Record<string, string>;
  lastMessageText: string;
  lastMessageSenderId?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface MessageDoc {
  id: string;
  senderId: string;
  text: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentType?: string;
  linkUrl?: string;
  createdAt: unknown;
}

export interface NotificationDoc {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  type:
    | 'message'
    | 'comment'
    | 'order'
    | 'sale'
    | 'payment'
    | 'follow'
    | 'course'
    | 'live'
    | 'withdrawal'
    | 'system';
  title: string;
  body: string;
  targetView: string;
  read: boolean;
  createdAt: unknown;
}

export interface ReportDoc {
  id: string;
  reporterId: string;
  targetType: 'user' | 'post' | 'comment' | 'product' | 'course' | 'service' | 'order' | 'message';
  targetId: string;
  reason: string;
  details: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  adminNote?: string;
  createdAt: unknown;
  updatedAt: unknown;
}
