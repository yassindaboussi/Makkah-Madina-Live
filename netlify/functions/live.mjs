// Returns the video id of the live broadcast on the official channel.
// A live video gets a new id each time the broadcast restarts, but the channel id never
// changes, so the current id is read from the channel's /live page.
// GET /.netlify/functions/live?ch=makkah|madina  ->  { "id": "xxxxxxxxxxx" }

const CHANNELS = {
  makkah: "UCos52azQNBgW63_9uDJoPDA", // youtube.com/@SaudiQuranTv
  madina: "UCROKYPep-UuODNwyipe6JMw", // youtube.com/@SaudiSunnahTv
};

function liveIdIn(page) {
  const details = page.match(/"videoDetails":\{"videoId":"([\w-]{11})"/);
  const isLive = /"isLive(Now)?":true/.test(page);
  if (details && isLive) return details[1];
  // when live, the /live page's canonical link points to the live video
  const canonical = page.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/);
  return canonical ? canonical[1] : null;
}

function json(body, status, cacheSeconds) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      // Netlify's CDN keeps the answer, so YouTube is asked at most once per period per channel
      "Netlify-CDN-Cache-Control": `public, durable, s-maxage=${cacheSeconds}, stale-while-revalidate=86400`,
      "Cache-Control": "public, max-age=60",
    },
  });
}

export default async (req) => {
  const key = new URL(req.url).searchParams.get("ch");
  const channel = CHANNELS[key];
  if (!channel) return json({ error: "unknown channel" }, 400, 3600);

  try {
    const res = await fetch(`https://www.youtube.com/channel/${channel}/live`, {
      signal: AbortSignal.timeout(10000),
      // SOCS: cookie-consent answer, so a European server gets the page, not the consent form
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
        "Accept-Language": "en-US,en;q=0.9",
        Cookie: "SOCS=CAI; CONSENT=YES+",
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const page = await res.text();
    const id = liveIdIn(page);
    if (!id) {
      const title = (page.match(/<title>([^<]*)<\/title>/) || [])[1] || "";
      throw new Error(`no live video found (page: "${title.slice(0, 80)}", ${res.url.slice(0, 80)})`);
    }
    return json({ id, channel }, 200, 1800);
  } catch (err) {
    // short cache so it retries soon; the page falls back to the channel embed
    return json({ error: err.message, channel }, 502, 120);
  }
};
