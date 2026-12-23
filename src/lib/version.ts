declare const __VERSION__: string;

/** True when the website has been updated since this page was opened. */
export async function updateReady(): Promise<boolean> {
  try {
    const res = await fetch("/version.txt", { cache: "no-store" });
    const live = (await res.text()).trim();
    return res.ok && /^[0-9a-f]{40}$/.test(live) && live !== __VERSION__;
  } catch {
    return false; // offline: carry on with what we have
  }
}
