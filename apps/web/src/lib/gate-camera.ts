import jsQR from 'jsqr';
import { gateCredential } from './gate-link';

// Decode locally, including on iOS browsers without BarcodeDetector.
export function gateCamera() {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas unavailable');
  let next = 0;
  return (video: HTMLVideoElement) => {
    const now = performance.now();
    if (now < next || !video.videoWidth || !video.videoHeight) return null;
    next = now + 180;
    const scale = Math.min(1, 900 / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.round(video.videoWidth * scale);
    const h = Math.round(video.videoHeight * scale);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.drawImage(video, 0, 0, w, h);
    const found = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
    return found ? gateCredential(found.data) : null;
  };
}
