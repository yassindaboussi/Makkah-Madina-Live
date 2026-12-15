// Returns the video id of the current live broadcast for Makkah or Madina.
// A live video gets a new id each time the broadcast restarts, but the channel id never
// changes, so the current id is looked up with the YouTube Data API (search, eventType=live).
// Channels are tried in order: the official one first, then a backup that re-streams 24/7.
// GET /.netlify/functions/live?ch=makkah|madina  ->  { "id": "xxxxxxxxxxx" } or { "id": null }
//
// Needs the env variable YOUTUBE_API_KEY (Netlify > Site configuration > Environment variables).
// Quota: one search = 100 units, free limit = 10,000/day. Netlify's CDN keeps each answer
// 1 hour, so at worst (Madina needs both channels) 3 searches x 24 = ~7,200 units/day.

const CHANNELS = {
  makkah: [{ channel: "UCos52azQNBgW63_9uDJoPDA" }], // youtube.com/@SaudiQuranTv
  madina: [
    { channel: "UCROKYPep-UuODNwyipe6JMw" }, // youtube.com/@SaudiSunnahTv (official)
    // youtube.com/@NaimatIslamic: 24/7 backup. It also streams Makkah, so pick by title.
    { channel: "UCFrVnrQF6kTrkDdFZoT9CTQ", title: /medina|madinah|النبوية|المدينة/i },
  ],
};
const CACHE_OK = 3600; // 1 hour, also used for "not live" to protect the quota
const CACHE_ERROR = 900; // API error: retry after 15 minutes

function json(body, status, cacheSeconds) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      // durable: one cached answer shared by all Netlify edge nodes.
      // stale-while-revalidate: visitors get the last answer instantly while it refreshes.
      "Netlify-CDN-Cache-Control": `public, durable, s-maxage=${cacheSeconds}, stale-while-revalidate=86400`,
      "Cache-Control": "public, max-age=60",
    },
  });
}

async function findLiveId({ channel: channelId, title }, key) {
  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.search = new URLSearchParams({
    part: "snippet", // same cost as "id", and gives the titles
    channelId,
    eventType: "live",
    type: "video",
    maxResults: "10",
    key,
  });
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
  const live = (data.items || []).filter((v) => !title || title.test(v.snippet?.title || ""));
  return live[0]?.id?.videoId || null;
}

export default async (req) => {
  const ch = new URL(req.url).searchParams.get("ch");
  const channels = CHANNELS[ch];
  if (!channels) return json({ error: "unknown channel" }, 400, CACHE_OK);

  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return json({ error: "YOUTUBE_API_KEY is not set" }, 500, CACHE_ERROR);

  try {
    for (const source of channels) {
      const id = await findLiveId(source, key);
      if (id) return json({ id, channel: source.channel }, 200, CACHE_OK);
    }
    return json({ id: null, error: "not live now" }, 200, CACHE_OK);
  } catch (err) {
    // the page then falls back to YouTube's channel embed
    return json({ error: err.message }, 502, CACHE_ERROR);
  }
};
