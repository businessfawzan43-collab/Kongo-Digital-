import React from 'react';

export const BRAND_LOGO_SRC = '/assets/aistudio/Congo_K_Logo_Cutout-1798795650063_c4a110bf.png';

interface BrandLogoProps {
  compact?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showTagline?: boolean;
  variant?: 'plain' | 'badge';
  tone?: 'auto' | 'light';
  className?: string;
}

const SIZE_CLASSES: Record<
  NonNullable<BrandLogoProps['size']>,
  { mark: string; badgePad: string; text: string; tagline: string; gap: string }
> = {
  sm: {
    mark: 'w-9',
    badgePad: 'px-1.5 py-1 rounded-xl',
    text: 'text-[15px]',
    tagline: 'text-[10px]',
    gap: 'gap-2',
  },
  md: {
    mark: 'w-11',
    badgePad: 'px-2 py-1.5 rounded-xl',
    text: 'text-[17px]',
    tagline: 'text-[10px]',
    gap: 'gap-2.5',
  },
  lg: {
    mark: 'w-14',
    badgePad: 'px-2.5 py-2 rounded-2xl',
    text: 'text-[20px]',
    tagline: 'text-[11px]',
    gap: 'gap-3',
  },
  xl: {
    mark: 'w-[72px]',
    badgePad: 'px-3 py-2.5 rounded-2xl',
    text: 'text-[24px]',
    tagline: 'text-xs',
    gap: 'gap-3.5',
  },
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  compact = false,
  size = 'md',
  showTagline = false,
  variant = 'plain',
  tone = 'auto',
  className = '',
}) => {
  const s = SIZE_CLASSES[size];
  const isLightTone = tone === 'light';

  const markNode = (
    <span
      className={`relative block overflow-hidden shrink-0 ${
        variant === 'badge'
          ? `${s.badgePad} bg-white/95 border border-[#FFC400]/45 shadow-[0_8px_24px_rgba(0,0,0,0.22)]`
          : 'rounded-md'
      }`}
    >
      {/* Crops cleanly at y=5%..75% to frame the 3D golden K without the lower source shadow */}
      <span className={`relative block ${s.mark} aspect-[100/70] overflow-hidden`}>
        <img
          src={BRAND_LOGO_SRC}
          alt="Logo KONGO DIGITAL"
          draggable={false}
          className="w-full h-auto max-w-none block select-none -translate-y-[5%] drop-shadow-[0_2px_6px_rgba(25,30,59,0.16)]"
        />
      </span>
    </span>
  );

  return (
    <span className={`inline-flex items-center ${s.gap} select-none whitespace-nowrap shrink-0 ${className}`}>
      {markNode}
      {!compact && (
        <span className="flex flex-col leading-none">
          <span
            className={`font-display font-extrabold tracking-[-0.02em] ${s.text} whitespace-nowrap ${
              isLightTone ? 'text-white' : 'text-[#191E3B] dark:text-white'
            }`}
          >
            KONGO{' '}
            <span className={isLightTone ? 'text-[#FFD43B]' : 'text-[#C98E00] dark:text-[#FFC400]'}>
              DIGITAL
            </span>
          </span>
          {showTagline && (
            <span
              className={`mt-1 font-medium tracking-wide ${s.tagline} ${
                isLightTone ? 'text-white/75' : 'text-[#6A6A6A] dark:text-slate-400'
              }`}
            >
              Le digital africain, vos talents
            </span>
          )}
        </span>
      )}
    </span>
  );
};
