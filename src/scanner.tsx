import { useEffect, useRef, useState } from 'preact/hooks';
import { isValidBarcode } from './barcode';

const FORMATS = ['ean_13', 'ean_8', 'upc_a'];
const SCAN_INTERVAL_MS = 80;

interface Props {
  onScan: (code: string, elapsedMs: number) => void;
  onCancel: () => void;
}

export function Scanner({ onScan, onCancel }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [error, setError] = useState('');
  const [hasTorch, setHasTorch] = useState(false);
  const [torch, setTorch] = useState(false);

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    let stream: MediaStream | undefined;

    async function start() {
      if (!('BarcodeDetector' in window)) {
        setError("This browser can't scan barcodes. Type the number instead.");
        return;
      }
      try {
        const supported = await BarcodeDetector.getSupportedFormats();
        const formats = FORMATS.filter((f) => supported.includes(f));
        if (formats.length === 0) {
          setError("This browser can't read food barcodes. Type the number instead.");
          return;
        }
        const detector = new BarcodeDetector({ formats });
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        // The user may have closed the scanner while the permission prompt was open.
        if (stopped || !video.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        track.current = stream.getVideoTracks()[0] ?? null;
        const capabilities = track.current?.getCapabilities?.() as { torch?: boolean } | undefined;
        setHasTorch(Boolean(capabilities?.torch));
        video.current.srcObject = stream;
        await video.current.play();

        const startedAt = performance.now();
        const tick = async () => {
          if (stopped || !video.current) return;
          const codes = await detector.detect(video.current).catch(() => []);
          if (stopped) return;
          const match = codes.find((c) => isValidBarcode(c.rawValue));
          if (match) {
            navigator.vibrate?.(60);
            onScan(match.rawValue, Math.round(performance.now() - startedAt));
            return;
          }
          timer = window.setTimeout(tick, SCAN_INTERVAL_MS);
        };
        tick();
      } catch (e) {
        if (stopped) return;
        const denied = e instanceof DOMException && e.name === 'NotAllowedError';
        setError(
          denied
            ? 'Camera access is blocked. Allow it in the site settings, then try again.'
            : "The camera couldn't start. Close other camera apps and try again.",
        );
      }
    }

    start();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function toggleTorch() {
    const next = !torch;
    try {
      await track.current?.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorch(next);
    } catch {
      setHasTorch(false);
    }
  }

  return (
    <section class="scanner">
      {error ? (
        <p class="notice" role="alert">{error}</p>
      ) : (
        <div class="viewfinder">
          <video ref={video} playsInline muted />
          <div class="guide" />
        </div>
      )}
      <div class="row">
        {hasTorch && !error && (
          <button type="button" onClick={toggleTorch}>{torch ? 'Torch off' : 'Torch on'}</button>
        )}
        <button type="button" onClick={onCancel}>Close camera</button>
      </div>
    </section>
  );
}
