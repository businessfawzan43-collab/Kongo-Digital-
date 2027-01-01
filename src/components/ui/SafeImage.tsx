import React, { useEffect, useRef, useState } from 'react';
import { sanitizeUrl } from '../../lib/utils';

interface SafeImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  fallbackSrc: string;
  alt: string;
}

/**
 * Displays an image safely with URL sanitization, lazy decoding, cache-aware fade-in,
 * and automatic fallback when a URL is missing, broken, or blocked.
 */
export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  fallbackSrc,
  alt,
  className = '',
  loading = 'lazy',
  ...rest
}) => {
  const cleanSrc = sanitizeUrl(src || '') || fallbackSrc;
  const [currentSrc, setCurrentSrc] = useState<string>(cleanSrc);
  const [usedFallback, setUsedFallback] = useState<boolean>(cleanSrc === fallbackSrc);
  const [loaded, setLoaded] = useState<boolean>(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    const next = sanitizeUrl(src || '') || fallbackSrc;
    setCurrentSrc(next);
    setUsedFallback(next === fallbackSrc);
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src, fallbackSrc]);

  const handleError = () => {
    if (!usedFallback && currentSrc !== fallbackSrc) {
      setUsedFallback(true);
      setCurrentSrc(fallbackSrc);
      setLoaded(true);
    } else {
      setLoaded(true);
    }
  };

  return (
    <img
      {...rest}
      ref={imgRef}
      src={currentSrc}
      alt={alt}
      loading={loading}
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={() => setLoaded(true)}
      onError={handleError}
      className={`${className} transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-90'}`}
    />
  );
};

interface SafeAvatarProps {
  src?: string | null;
  name: string;
  className?: string;
  fallbackClassName?: string;
}

/**
 * Displays a user avatar image and automatically renders initials if the URL is
 * missing, invalid, or fails to load.
 */
export const SafeAvatar: React.FC<SafeAvatarProps> = ({
  src,
  name,
  className = 'h-10 w-10 rounded-full object-cover',
  fallbackClassName = 'h-10 w-10 rounded-full bg-[#191E3B] text-[#FFD43B] flex items-center justify-center text-xs font-bold',
}) => {
  const cleanSrc = sanitizeUrl(src || '');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [cleanSrc]);

  const initials = (name || 'KD')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase() || 'KD';

  if (!cleanSrc || failed) {
    return (
      <div className={fallbackClassName} aria-label={name}>
        {initials}
      </div>
    );
  }

  return (
    <img
      src={cleanSrc}
      alt={name}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
