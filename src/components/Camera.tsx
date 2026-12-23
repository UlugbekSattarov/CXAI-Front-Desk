import { useEffect, useRef, useState } from "react";

interface Props {
  facing: "user" | "environment";
  round?: boolean;
  onCapture: (jpeg: Blob, previewUrl: string) => void;
  captureLabel?: string;
  /** Longest side of the saved photo, in pixels. */
  maxSize?: number;
  /** Called with a live frame about twice a second, for reading barcodes. Return true to stop. */
  onFrame?: (frame: ImageData) => Promise<boolean>;
}

/** Live camera preview with a capture button. Photos are scaled down and saved as JPEG. */
export default function Camera({ facing, round, onCapture, captureLabel = "Take photo", maxSize = 720, onFrame }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: facing, width: { ideal: maxSize > 1280 ? 1920 : 1280 } }, audio: false })
      .then((s) => {
        if (stopped) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        video.current!.srcObject = s;
        video.current!.play().then(() => setReady(true)).catch(() => setReady(true));
      })
      .catch(() => setError("The camera isn't available. Check that this app is allowed to use it."));
    if (!navigator.mediaDevices) setError("This browser can't use the camera.");
    return () => {
      stopped = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [facing, maxSize]);

  const frameHandler = useRef(onFrame);
  frameHandler.current = onFrame;
  const scans = !!onFrame;
  useEffect(() => {
    if (!ready || !scans) return;
    let live = true;
    const canvas = document.createElement("canvas");
    (async () => {
      while (live) {
        const v = video.current;
        if (v?.videoWidth) {
          canvas.width = v.videoWidth;
          canvas.height = v.videoHeight;
          const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(v, 0, 0);
          const done = await frameHandler.current?.(ctx.getImageData(0, 0, canvas.width, canvas.height)).catch(() => false);
          if (done) return;
        }
        await new Promise((r) => setTimeout(r, 450));
      }
    })();
    return () => {
      live = false;
    };
  }, [ready, scans]);

  function capture() {
    const v = video.current!;
    const scale = Math.min(1, maxSize / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    const ctx = c.getContext("2d")!;
    if (facing === "user") {
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((b) => b && onCapture(b, URL.createObjectURL(b)), "image/jpeg", maxSize > 720 ? 0.85 : 0.75);
  }

  if (error) return <p className="k-err">{error}</p>;
  return (
    <div className="cam">
      <video ref={video} playsInline muted className={`${round ? "round" : "rect"} ${facing === "user" ? "mirror" : ""}`} />
      <button type="button" className="k-btn primary" disabled={!ready} onClick={capture}>
        {captureLabel}
      </button>
    </div>
  );
}
