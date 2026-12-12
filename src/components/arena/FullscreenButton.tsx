import { useEffect, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';

type WebkitFullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type WebkitFullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

function hasFullscreenElement() {
  return Boolean(document.fullscreenElement || (document as WebkitFullscreenDocument).webkitFullscreenElement);
}

export function FullscreenButton({ onError }: { onError: (message: string) => void }) {
  const [isFullscreen, setIsFullscreen] = useState(hasFullscreenElement);
  const label = isFullscreen ? 'الخروج من ملء الشاشة' : 'ملء الشاشة';

  useEffect(() => {
    const syncFullscreen = () => setIsFullscreen(hasFullscreenElement());
    document.addEventListener('fullscreenchange', syncFullscreen);
    document.addEventListener('webkitfullscreenchange', syncFullscreen);
    syncFullscreen();
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen);
      document.removeEventListener('webkitfullscreenchange', syncFullscreen);
    };
  }, []);

  const toggleFullscreen = async () => {
    const fullscreenDocument = document as WebkitFullscreenDocument;
    const fullscreenRoot = document.documentElement as WebkitFullscreenElement;
    try {
      if (hasFullscreenElement()) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else await fullscreenDocument.webkitExitFullscreen?.();
      } else if (fullscreenRoot.requestFullscreen) {
        await fullscreenRoot.requestFullscreen();
      } else if (fullscreenRoot.webkitRequestFullscreen) {
        await fullscreenRoot.webkitRequestFullscreen();
      } else {
        onError('ملء الشاشة غير مدعوم في هذا المتصفح.');
      }
    } catch {
      onError('تعذر تفعيل ملء الشاشة. جرّب من قائمة المتصفح.');
    }
  };

  return (
    <button
      type="button"
      onClick={() => { void toggleFullscreen(); }}
      title={label}
      aria-label={label}
      aria-pressed={isFullscreen}
      className="fixed left-3 top-3 z-[80] flex h-9 w-9 items-center justify-center rounded-xl border border-[#1F112E]/25 bg-[#FFF9E9]/85 text-[#1F112E]/75 shadow-sm backdrop-blur-sm transition hover:bg-[#FFE047] hover:text-[#1F112E] hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#7042A1]"
    >
      {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
    </button>
  );
}
