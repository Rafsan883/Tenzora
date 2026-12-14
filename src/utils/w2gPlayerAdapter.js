// Generic Watch2Gather player capability adapter.
// Any server works in a room IF its stream resolves to a native
// HLS/MP4 source (full sync) or an iframe with a postMessage API
// (adapter sync). Plain cross-origin iframes expose no control API:
// browsers forbid reading/seeking their video, so those can only
// use manual-sync mode (host timestamp + countdown + member seek).

export function classifyStream(streamData, activeSubServer = 0) {
  if (!streamData) return { mode: 'none', sync: 'none' };
  const streams = streamData.all_streams || [];
  const current = streams[activeSubServer] || streams[0];
  const nativeInList = streams.find(s => s && (s.type === 'hls' || s.type === 'mp4' || /\.m3u8(\?|$)/.test(s.url || '')));
  if (current && (current.type === 'hls' || current.type === 'mp4' || /\.m3u8(\?|$)/.test(current.url || '')))
    return { mode: 'native', sync: 'full', stream: current };
  if (nativeInList) return { mode: 'native', sync: 'full', stream: nativeInList, preferIndex: streams.indexOf(nativeInList) };
  if (Array.isArray(streamData.sources) && streamData.sources[0]?.url)
    return { mode: 'native', sync: 'full', stream: streamData.sources[0] };
  if (current?.type === 'embed' || streamData.iframe_url || streamData.iframeUrl)
    return { mode: 'iframe', sync: 'manual', stream: current || null };
  return { mode: 'none', sync: 'none' };
}

// Drift correction decision for native players (pure, testable).
export function syncDecision(localTime, hostState, now = Date.now()) {
  if (!hostState) return { action: 'none' };
  const elapsed = hostState.playing && hostState.lastUpdate ? (now - hostState.lastUpdate) / 1000 : 0;
  const target = (hostState.time || 0) + elapsed;
  const drift = Math.abs((localTime || 0) - target);
  return {
    action: drift > 1.5 ? 'seek' : 'none',
    target, drift,
    playing: !!hostState.playing,
  };
}

// Room state must carry the exact source identity so every member
// loads the same server/sub-server/language, not just episode.
export function roomSourceState({ activeServer, activeSubServer, playerLang, episode }) {
  return { server: activeServer, subServer: activeSubServer ?? 0, lang: playerLang || 'sub', episode };
}

// Badge shown in a Watch2Gather room for the current stream.
export function syncBadge(streamData, activeSubServer = 0) {
  const { sync } = classifyStream(streamData, activeSubServer);
  if (sync === 'full') return { sync, label: 'Watch Together · Full sync' };
  if (sync === 'manual') return { sync, label: 'Watch Together · Manual sync' };
  return { sync, label: 'Watch Together' };
}

// Apply a host source change on a member client. Returns the fields to
// set, or null when nothing changed (avoids refetch loops).
export function sourceChangeToApply(current, incoming) {
  if (!incoming || incoming.server == null) return null;
  const next = {
    server: incoming.server,
    lang: incoming.lang || 'sub',
    episode: incoming.episode,
  };
  if (current.server === next.server && current.lang === next.lang &&
      (next.episode == null || current.episode === next.episode)) return null;
  return next;
}
