import type { ReactNode } from "react";
import { siteAssetUrl } from "../lib/supabase";
import { needsLightText, type Welcome } from "../lib/welcome";

interface Props {
  welcome: Welcome;
  siteName?: string;
  now: Date;
  /** Overrides the saved picture, for previewing one that isn't uploaded yet. */
  imageUrl?: string | null;
  onSignIn?: () => void;
  onSignOut?: () => void;
  onClock?: () => void;
  children?: ReactNode;
}

/** The tablet's first screen. The dashboard shows the same thing as a preview. */
export default function WelcomeScreen({ welcome: w, siteName, now, imageUrl, onSignIn, onSignOut, onClock, children }: Props) {
  const image = w.background === "image" ? (imageUrl ?? siteAssetUrl(w.imagePath)) : null;
  const light = !!image || (w.background === "colour" && needsLightText(w.colour));
  const style = image
    ? { backgroundImage: `linear-gradient(rgba(8, 16, 26, .62), rgba(8, 16, 26, .62)), url(${JSON.stringify(image)})` }
    : w.background === "colour"
      ? { background: w.colour }
      : undefined;
  return (
    <div className={`k-welcome ${w.background} ${light ? "light" : ""}`} style={style}>
      <header>
        <img src="/logo.png" alt="NCRi / CXAi" />
        <span className="k-clock" onClick={onClock}>{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
      </header>
      <div className="k-hello">
        <h1>
          <span>{w.headline}</span>
          {w.subhead}
        </h1>
        {w.message && <p className="k-message">{w.message}</p>}
        <p>{siteName}</p>
      </div>
      <div className="k-choices">
        <button type="button" className="k-big in" onClick={onSignIn}>
          {w.signIn} <small>I've just arrived</small>
        </button>
        <button type="button" className="k-big out" onClick={onSignOut}>
          {w.signOut} <small>I'm leaving</small>
        </button>
      </div>
      {children}
    </div>
  );
}
