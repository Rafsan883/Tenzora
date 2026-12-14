// TenZora server buttons — single source of truth.
// Numbered servers keep their existing numeric ids (stream fetch logic
// already keys off them). Named servers are config slots: each one gets
// its endpoint from an env var the site owner sets. Until that env var
// is set the button is a placeholder and does not play anything by
// itself — connect a source first, then it behaves like any server.
// Watch2Gather: every server below is allowed in a room. The player
// adapter (src/utils/w2gPlayerAdapter.js) decides sync mode from the
// resolved stream: native HLS/MP4 = full sync, iframe embed = manual.

// Section labels chosen by the owner 2026-12-14.
export const CLASSIC_SERVERS_LABEL = "CLASSIC SERVERS";
export const NAKAMA_SERVERS_LABEL = "NAKAMA SERVERS";

export const NUMBERED_SERVERS = [1, 2, 3, 4, 5, 6].map((n) => ({
  id: n,
  label: `SERVER ${n}`,
  named: false,
  watchTogether: true,
}));

export const NAMED_SERVERS = [
  { id: "luffy", label: "LUFFY", endpointEnv: "VITE_SERVER_LUFFY_API" },
  { id: "zoro", label: "ZORO", endpointEnv: "VITE_SERVER_ZORO_API" },
  { id: "sanji", label: "SANJI", endpointEnv: "VITE_SERVER_SANJI_API" },
  { id: "jinbe", label: "JINBE", endpointEnv: "VITE_SERVER_JINBE_API" },
  { id: "ace", label: "ACE", endpointEnv: "VITE_SERVER_ACE_API" },
  { id: "sabo", label: "SABO", endpointEnv: "VITE_SERVER_SABO_API" },
].map((s) => ({ ...s, named: true, watchTogether: true }));

export const ALL_SERVERS = [...NUMBERED_SERVERS, ...NAMED_SERVERS];

export const WATCH_TOGETHER_SERVER_IDS = ALL_SERVERS
  .filter((s) => s.watchTogether)
  .map((s) => s.id);

export function isWatchTogetherServer(serverId) {
  return WATCH_TOGETHER_SERVER_IDS.includes(serverId);
}

export function serverLabel(serverId) {
  return ALL_SERVERS.find((s) => s.id === serverId)?.label ?? `SERVER ${serverId}`;
}

export function namedServer(serverId){return NAMED_SERVERS.find(s=>s.id===serverId)||null;}
export function isNamedServer(serverId){return !!namedServer(serverId);}
