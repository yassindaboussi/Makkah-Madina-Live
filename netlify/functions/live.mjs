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
  return details && isLive ? details[1] : null;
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
      headers: { "Accept-Language": "en", Cookie: "SOCS=CAI" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const id = liveIdIn(await res.text());
    if (!id) throw new Error("no live video found");
    return json({ id, channel }, 200, 1800);
  } catch (err) {
    // short cache so it retries soon; the page falls back to the channel embed
    return json({ error: err.message, channel }, 502, 120);
  }
};
