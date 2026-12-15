// Returns the video id of the live broadcast on the official channel.
// A live video gets a new id each time the broadcast restarts, but the channel id never
// changes, so the current id is looked up with the YouTube Data API (search, eventType=live).
// GET /.netlify/functions/live?ch=makkah|madina  ->  { "id": "xxxxxxxxxxx" }
//
// Needs the env variable YOUTUBE_API_KEY (Netlify > Site configuration > Environment variables).
// Quota: one search = 100 units, free limit = 10,000/day. Netlify's CDN keeps each answer
// 1 hour, so 2 channels x 24 = ~4,800 units/day.

const CHANNELS = {
  makkah: "UCos52azQNBgW63_9uDJoPDA", // youtube.com/@SaudiQuranTv
  madina: "UCROKYPep-UuODNwyipe6JMw", // youtube.com/@SaudiSunnahTv
};
const CACHE_OK = 3600; // 1 hour
const CACHE_ERROR = 300; // retry after 5 minutes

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

async function findLiveId(channelId, key) {
  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.search = new URLSearchParams({
    part: "id",
    channelId,
    eventType: "live",
    type: "video",
    maxResults: "1",
    key,
  });
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
  const id = data.items?.[0]?.id?.videoId;
  if (!id) throw new Error("channel is not live now");
  return id;
}

export default async (req) => {
  const ch = new URL(req.url).searchParams.get("ch");
  const channel = CHANNELS[ch];
  if (!channel) return json({ error: "unknown channel" }, 400, CACHE_OK);

  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return json({ error: "YOUTUBE_API_KEY is not set", channel }, 500, CACHE_ERROR);

  try {
    const id = await findLiveId(channel, key);
    return json({ id, channel }, 200, CACHE_OK);
  } catch (err) {
    // the page then falls back to YouTube's channel embed
    return json({ error: err.message, channel }, 502, CACHE_ERROR);
  }
};
