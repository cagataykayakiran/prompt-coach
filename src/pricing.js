export const PRICES_AS_OF = '2026-11';

const TABLE = {
  'claude-fable-5-2': { input: 8, output: 40, cacheRead: 0.2 },
  'claude-mythos-5-2': { input: 8, output: 40, cacheRead: 0.2 },
  'claude-fable-5-1': { input: 10, output: 50, cacheRead: 1 },
  'claude-mythos-5-1': { input: 10, output: 50, cacheRead: 1 },
  'claude-fable-5': { input: 10, output: 50, cacheRead: 1 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-opus-4-8': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-opus-4-7': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-opus-4-6': { input: 5, output: 25, cacheRead: 0.5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2 },
  'claude-sonnet-4-6': { input: 3, output: 15, cacheRead: 0.3 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
  'claude-haiku-4-5': { input: 1, output: 5, cacheRead: 0.1 },
};

const WEB_SEARCH_PER_REQUEST = 0.01;

export function priceFor(model) {
  if (!model) return null;
  if (TABLE[model]) return TABLE[model];
  const key = Object.keys(TABLE)
    .sort((a, b) => b.length - a.length)
    .find((k) => model.includes(k));
  return key ? TABLE[key] : null;
}

export function costOf(model, usage = {}) {
  const cc = usage.cache_creation;
  const write5m = cc ? cc.ephemeral_5m_input_tokens || 0 : usage.cache_creation_input_tokens || 0;
  const write1h = cc ? cc.ephemeral_1h_input_tokens || 0 : 0;
  const tokens = {
    input: usage.input_tokens || 0,
    output: usage.output_tokens || 0,
    cacheRead: usage.cache_read_input_tokens || 0,
    cacheWrite: write5m + write1h,
  };
  const p = priceFor(model);
  if (!p) return { tokens, cost: null };
  const speed = usage.speed === 'fast' ? 2 : 1;
  const searches = usage.server_tool_use?.web_search_requests || 0;
  const cost =
    (speed *
      (tokens.input * p.input +
        tokens.output * p.output +
        tokens.cacheRead * p.cacheRead +
        write5m * p.input * 1.25 +
        write1h * p.input * 2)) /
      1e6 +
    searches * WEB_SEARCH_PER_REQUEST;
  return { tokens, cost };
}
