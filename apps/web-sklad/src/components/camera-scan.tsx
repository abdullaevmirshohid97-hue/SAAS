import { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { Button } from '@clary/ui-web';

import { Modal } from './ui';

// =============================================================================
// Kamera bilan shtrix-kod / QR o'qish (telefon, planshet, noutbuk kamerasi).
// Brauzerda BarcodeDetector bo'lsa (Android Chrome) — u; aks holda ZXing.
// =============================================================================

type Detector = { detect: (src: CanvasImageSource) => Promise<Array<{ rawValue: string }>> };

const FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'qr_code',
  'data_matrix',
  'itf',
];

export function CameraScanDialog({
  open,
  onClose,
  onResult,
}: {
  open: boolean;
  onClose: () => void;
  onResult: (code: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let zxingStop: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const done = (code: string) => {
      if (stopped) return;
      stopped = true;
      onResult(code);
      onClose();
    };
    (async () => {
      setErr(null);
      try {
        const BD = (
          window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }
        ).BarcodeDetector;
        if (BD) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment' },
            audio: false,
          });
          if (stopped || !video.current) return;
          video.current.srcObject = stream;
          await video.current.play();
          const det = new BD({ formats: FORMATS });
          const loop = async () => {
            if (stopped || !video.current) return;
            try {
              const r = await det.detect(video.current);
              if (r[0]?.rawValue) return done(r[0].rawValue);
            } catch {
              /* keyingi kadr */
            }
            timer = setTimeout(() => void loop(), 180);
          };
          void loop();
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          const reader = new BrowserMultiFormatReader();
          if (!video.current) return;
          const controls = await reader.decodeFromConstraints(
            { video: { facingMode: 'environment' }, audio: false },
            video.current,
            (res) => {
              if (res) done(res.getText());
            },
          );
          zxingStop = () => controls.stop();
          if (stopped) controls.stop();
        }
      } catch (e) {
        setErr(
          (e as Error).name === 'NotAllowedError'
            ? 'Kameraga ruxsat berilmadi — brauzer sozlamasida ruxsat bering'
            : `Kamera ochilmadi: ${(e as Error).message}`,
        );
      }
    })();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      zxingStop?.();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, onClose, onResult]);

  return (
    <Modal open={open} onClose={onClose} title="Kamera bilan skanerlash">
      <div className="space-y-2">
        <div className="relative overflow-hidden rounded-lg bg-black">
          <video ref={video} className="aspect-video w-full object-cover" muted playsInline />
          <div className="pointer-events-none absolute inset-x-8 top-1/2 h-0.5 -translate-y-1/2 bg-rose-500/80" />
        </div>
        {err ? (
          <p className="text-sm text-rose-600">{err}</p>
        ) : (
          <p className="text-muted-foreground text-xs">Shtrix-kod yoki QR ni ramkaga tuting.</p>
        )}
      </div>
    </Modal>
  );
}

export function CameraButton({
  onResult,
  className,
}: {
  onResult: (code: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className={className}
        title="Kamera bilan skanerlash"
        onClick={() => setOpen(true)}
      >
        <Camera className="h-4 w-4" />
      </Button>
      <CameraScanDialog open={open} onClose={() => setOpen(false)} onResult={onResult} />
    </>
  );
}
