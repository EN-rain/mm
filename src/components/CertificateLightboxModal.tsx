import { useEffect, useState, type SyntheticEvent } from 'react';
import type { CertificatePreviewItem } from '../types/scene';

interface CertificateLightboxModalProps {
  certs: CertificatePreviewItem[];
  activeIndex: number;
  open: boolean;
  onChangeIndex?: (index: number) => void;
  onClose: () => void;
}

export function CertificateLightboxModal({
  certs,
  activeIndex,
  open,
  onClose,
}: CertificateLightboxModalProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const current = open && certs.length > 0 ? (certs[activeIndex] ?? certs[0]) : null;

  useEffect(() => {
    setImgFailed(false);
  }, [current?.src]);

  const stopProp = (e: SyntheticEvent) => {
    e.stopPropagation();
  };

  if (!open || !current) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={current.title}
      onPointerDown={stopProp}
      onPointerUp={stopProp}
      onWheel={stopProp}
      onClick={onClose}
      className="fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-[#180f18]/78 p-4 backdrop-blur-sm sm:p-8"
    >
      {!imgFailed ? (
        <img
          src={current.src}
          alt={`${current.title} — ${current.issuer}`}
          referrerPolicy="no-referrer"
          draggable={false}
          onClick={stopProp}
          onError={() => setImgFailed(true)}
          className="block max-h-[90vh] max-w-[92vw] cursor-default rounded-md object-contain shadow-[0_28px_80px_rgba(0,0,0,0.58)]"
        />
      ) : (
        <div
          onClick={stopProp}
          className="flex h-[320px] w-[480px] max-w-[85vw] cursor-default flex-col items-center justify-center rounded-md bg-[#faf5ed] px-6 text-center text-[#3d2f36] shadow-[0_28px_80px_rgba(0,0,0,0.5)]"
        >
          <p className="font-serif text-lg font-semibold">{current.title}</p>
          <p className="mt-1 text-sm text-[#7b636b]">{current.issuer}</p>
        </div>
      )}
    </div>
  );
}
