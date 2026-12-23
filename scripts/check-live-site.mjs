// Waits until the live website is running this commit. Cloudflare builds it after prod moves.
const url = "https://cxai-front-desk.ulugbek-sattarov.workers.dev/version.txt";
const wanted = process.env.GITHUB_SHA;
let seen = "";
for (let i = 0; i < 40; i++) {
  try {
    const text = (await (await fetch(`${url}?t=${Date.now()}`)).text()).trim();
    seen = /^[0-9a-f]{40}$/.test(text) ? text : "a version from before this check existed";
  } catch (e) {
    seen = `no answer (${e.message})`;
  }
  if (seen === wanted) {
    console.log(`Live site is running ${wanted}.`);
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 10_000));
}
console.log(`::error title=Not live yet::prod has ${wanted}, but the live site shows ${seen}. Check the build in Cloudflare, and that its production branch is prod.`);
process.exit(1);
