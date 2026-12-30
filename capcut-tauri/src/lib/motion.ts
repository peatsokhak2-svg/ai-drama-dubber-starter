/**
 * Precision Motion Tokens (inspired by Emil Kowalski / Linear / Vercel UI Craft)
 * - Always ease-out under 300ms (never sluggish ease-in)
 * - Animate only GPU-composited properties (transform, opacity, filter <= 2px)
 * - Natural spring physics for shared-element tabs & indicators
 */

export const EASE_OUT_EXPO: [number, number, number, number] = [0.22, 1, 0.36, 1];

export const SPRING_SNAPPY = {
  type: "spring" as const,
  stiffness: 440,
  damping: 34,
  mass: 0.75,
};

export const PANEL_TRANSITION = {
  initial: { opacity: 0, y: 6, filter: "blur(2px)" },
  animate: { opacity: 1, y: 0, filter: "blur(0px)" },
  exit: { opacity: 0, y: -4, filter: "blur(2px)" },
  transition: { duration: 0.16, ease: EASE_OUT_EXPO },
};

const KHMER_CLUSTER_RE = /[\u1780-\u17B3](?:\u17D2[\u1780-\u17B3])*[\u17B4-\u17D1\u17D3\u17DD]*|[^\s\u200b]+/g;

/**
 * Split Khmer or multilingual text into natural mouth-synced karaoke tokens
 * (matches pipeline/subtitle_styler.py split_khmer_karaoke_tokens so live preview == FFmpeg ASS).
 */
export function splitKhmerKaraokeTokens(text: string): string[] {
  const cleaned = text.trim();
  if (!cleaned) return [];
  const rawParts = cleaned.split(/([\s\u200b]+)/).filter(Boolean);
  const wordCount = rawParts.filter((p) => p.trim() && p !== "\u200b").length;
  if (wordCount >= 3) {
    const out: string[] = [];
    for (const p of rawParts) {
      if (!p.trim() || p === "\u200b") {
        if (out.length) out[out.length - 1] += p;
      } else {
        out.push(p);
      }
    }
    return out;
  }
  const out: string[] = [];
  for (const p of rawParts) {
    if (!p.trim() || p === "\u200b") {
      if (out.length) out[out.length - 1] += p;
      continue;
    }
    const clusters = p.match(KHMER_CLUSTER_RE) ?? [p];
    if (clusters.length <= 2) {
      out.push(p);
    } else {
      for (let i = 0; i < clusters.length; i += 2) {
        out.push(clusters.slice(i, i + 2).join(""));
      }
    }
  }
  return out.length ? out : [cleaned];
}
