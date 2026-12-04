import { useEffect, useRef, useState } from "react";

interface Props {
  facing: "user" | "environment";
  round?: boolean;
  onCapture: (jpeg: Blob, previewUrl: string) => void;
  captureLabel?: string;
}

/** Live camera preview with a capture button. Photos are scaled to 720 px and saved as JPEG. */
export default function Camera({ facing, round, onCapture, captureLabel = "Take photo" }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 } }, audio: false })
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
  }, [facing]);

  function capture() {
    const v = video.current!;
    const scale = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    const ctx = c.getContext("2d")!;
    if (facing === "user") {
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((b) => b && onCapture(b, URL.createObjectURL(b)), "image/jpeg", 0.75);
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
