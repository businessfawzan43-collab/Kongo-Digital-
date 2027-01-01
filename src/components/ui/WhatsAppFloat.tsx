import React from 'react';
import { MessageCircle } from 'lucide-react';
import { WHATSAPP_LINK, WHATSAPP_NUMBER } from '../../lib/types';

export const WhatsAppFloat: React.FC = () => {
  return (
    <a
      href={WHATSAPP_LINK}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Contacter le service client KONGO DIGITAL sur WhatsApp (${WHATSAPP_NUMBER})`}
      className="no-print fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-full bg-[#16A34A] px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-[#16A34A]/25 transition-transform duration-200 hover:-translate-y-0.5 hover:bg-[#15803D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16A34A]"
    >
      <MessageCircle className="h-5 w-5 shrink-0" />
      <span className="hidden sm:inline whitespace-nowrap">Support WhatsApp</span>
    </a>
  );
};
