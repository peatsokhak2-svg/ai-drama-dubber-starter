import { validateKhmerLine } from "@/lib/khmerGate";
import type { KhmerCaption, SeriesGlossary } from "@/lib/types";

export interface WebAssistChunk {
  index: number;
  ids: number[];
  payload: { id: number; text: string }[];
  prompt: string;
}

export interface WebAssistApplyResult {
  matched: number;
  expected: number;
  tensAutoFixes: number;
  failedIds: number[];
  updates: Record<number, string>;
}

export function formatGlossaryPrompt(glossary: SeriesGlossary): string {
  const lines: string[] = ["=== SERIES GLOSSARY (MANDATORY — FOLLOW EXACTLY) ==="];
  if (glossary.series_title?.zh && glossary.series_title?.km) {
    lines.push(`Series Title: ${glossary.series_title.zh} -> ${glossary.series_title.km}`);
  }
  if (glossary.characters?.length) {
    lines.push("Characters:");
    for (const ch of glossary.characters) {
      if (!ch.zh && !ch.km) continue;
      lines.push(`  - ${ch.zh} -> ${ch.km} (gender=${ch.gender}, role=${ch.role || "Character"})`);
    }
  }
  if (glossary.pronoun_rules?.length) {
    lines.push("Pronoun & Register Rules:");
    for (const r of glossary.pronoun_rules) {
      lines.push(`  - ${r}`);
    }
  }
  if (glossary.terms && Object.keys(glossary.terms).length > 0) {
    lines.push("Fixed Terms:");
    for (const [k, v] of Object.entries(glossary.terms)) {
      lines.push(`  - ${k} -> ${v}`);
    }
  }
  return lines.join("\n");
}

export function buildWebAssistPrompt(
  payload: { id: number; text: string }[],
  glossary: SeriesGlossary,
  repairContext?: { id: number; source: string; khmer: string }[]
): string {
  const glossaryBlock = formatGlossaryPrompt(glossary);
  const header = [
    "You are a professional Khmer TV/short-drama dubbing translator (M4U DUBBING Pro style).",
    "Translate Chinese drama dialogue into natural, spoken Khmer suitable for voice-over dubbing.",
    "",
    glossaryBlock,
    "",
    "STRICT OUTPUT RULES:",
    '1. Return ONLY a valid JSON array matching the input IDs inside a ```json block: [{"id": 1, "text": "..."}].',
    "2. Every 'text' MUST be in Khmer Unicode (U+1780-U+17FF).",
    "3. NEVER include Thai characters (U+0E00-U+0E7F) or leftover Chinese characters (U+4E00-U+9FFF).",
    "4. Use natural Khmer numbers (e.g. 三千万 -> សាមសិបលាន, NEVER បីសិបលាន; 20 -> ម្ភៃ; 40 -> សែសិប).",
    "5. Keep translations concise so voice-over fits the original subtitle slot duration.",
    "6. Do NOT modify, omit, or add IDs. Do NOT output timecodes or extra commentary.",
  ].join("\n");

  if (repairContext && repairContext.length > 0) {
    return [
      header,
      "",
      "CONTEXT LINES (DO NOT TRANSLATE — FOR REFERENCE ONLY):",
      JSON.stringify(repairContext, null, 2),
      "",
      "REPAIR THESE LINES ONLY (fix any non-Khmer / Thai / Chinese / missing text):",
      JSON.stringify(payload, null, 2),
    ].join("\n");
  }

  return [
    header,
    "",
    "TRANSLATE THIS JSON ARRAY TO NATURAL SPOKEN KHMER:",
    JSON.stringify(payload, null, 2),
  ].join("\n");
}

export function buildWebAssistChunks(
  captions: KhmerCaption[],
  glossary: SeriesGlossary,
  chunkSize = 30
): WebAssistChunk[] {
  const step = Math.max(10, Math.min(60, chunkSize));
  const ordered = captions.slice().sort((a, b) => a.id - b.id);
  const out: WebAssistChunk[] = [];
  for (let i = 0; i < ordered.length; i += step) {
    const slice = ordered.slice(i, i + step);
    const payload = slice.map((c) => ({
      id: c.id,
      text: (c.zh && c.zh.trim()) || c.text,
    }));
    out.push({
      index: out.length,
      ids: slice.map((c) => c.id),
      payload,
      prompt: buildWebAssistPrompt(payload, glossary),
    });
  }
  return out;
}

/**
 * Strip <thought>/<think> tags, markdown code fences, prose outside [...],
 * and trailing commas before parsing JSON pasted from Gemini Web.
 */
export function parsePastedGeminiJson(rawText: string): { id: number; text: string }[] {
  let cleaned = (rawText || "")
    .replace(/<thought>[\s\S]*?<\/thought>/gi, "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();

  // Extract inside ```json ... ``` if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  // Isolate outermost JSON array [...] if Gemini added intro/outro prose
  const firstArr = cleaned.indexOf("[");
  const lastArr = cleaned.lastIndexOf("]");
  if (firstArr !== -1 && lastArr > firstArr) {
    cleaned = cleaned.slice(firstArr, lastArr + 1);
  }

  // Repair trailing commas before } or ]
  cleaned = cleaned.replace(/,\s*([}\]])/g, "$1");

  const parsed: unknown = JSON.parse(cleaned);
  const obj = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  const arr: unknown[] | null = Array.isArray(parsed)
    ? parsed
    : Array.isArray(obj?.lines)
    ? (obj.lines as unknown[])
    : null;
  if (!arr) {
    throw new Error("រកមិនឃើញ JSON Array ក្នុងចម្លើយដែលបាន Paste ទេ។ សូម Copy ចម្លើយ JSON ពី Gemini Web ម្តងទៀត។");
  }
  return arr
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object" && "id" in entry))
    .map((entry) => ({
      id: Number(entry.id),
      text: String(entry.text ?? "").trim(),
    }));
}

export function applyPastedChunkWithKhmerGate(
  chunk: WebAssistChunk,
  rawPastedText: string
): WebAssistApplyResult {
  const parsed = parsePastedGeminiJson(rawPastedText);
  const byId = new Map<number, string>();
  for (const item of parsed) {
    byId.set(item.id, item.text);
  }

  const updates: Record<number, string> = {};
  const failedIds: number[] = [];
  let matched = 0;
  let tensAutoFixes = 0;

  for (const eid of chunk.ids) {
    if (!byId.has(eid)) {
      failedIds.push(eid);
      continue;
    }
    matched += 1;
    const gate = validateKhmerLine(byId.get(eid) || "");
    if (gate.fixesApplied.length) {
      tensAutoFixes += gate.fixesApplied.length;
    }
    updates[eid] = gate.fixedText;
    if (!gate.valid) {
      failedIds.push(eid);
    }
  }

  // Also accept valid repaired IDs from a targeted repair paste
  for (const [eid, txt] of byId.entries()) {
    if (!chunk.ids.includes(eid)) {
      const gate = validateKhmerLine(txt);
      if (gate.valid) {
        if (gate.fixesApplied.length) tensAutoFixes += gate.fixesApplied.length;
        updates[eid] = gate.fixedText;
      }
    }
  }

  return {
    matched,
    expected: chunk.ids.length,
    tensAutoFixes,
    failedIds,
    updates,
  };
}

export function buildRepairPromptForIds(
  captions: KhmerCaption[],
  failedIds: number[],
  glossary: SeriesGlossary,
  contextRadius = 2
): string | null {
  const targetIds = failedIds.slice(0, 10);
  if (!targetIds.length) return null;

  const ordered = captions.slice().sort((a, b) => a.id - b.id);
  const idToIdx = new Map(ordered.map((c, idx) => [c.id, idx]));
  const targetSet = new Set(targetIds);

  const batchPayload = targetIds
    .map((id) => {
      const idx = idToIdx.get(id);
      if (idx === undefined) return null;
      const c = ordered[idx];
      return { id: c.id, text: (c.zh && c.zh.trim()) || c.text };
    })
    .filter((x): x is { id: number; text: string } => Boolean(x));

  const ctxIndices = new Set<number>();
  for (const id of targetIds) {
    const pos = idToIdx.get(id);
    if (pos === undefined) continue;
    for (let off = -contextRadius; off <= contextRadius; off++) {
      const nb = pos + off;
      if (nb >= 0 && nb < ordered.length && !targetSet.has(ordered[nb].id)) {
        ctxIndices.add(nb);
      }
    }
  }

  const contextPayload = Array.from(ctxIndices)
    .sort((a, b) => a - b)
    .map((i) => ({
      id: ordered[i].id,
      source: ordered[i].zh || ordered[i].text,
      khmer: ordered[i].text,
    }));

  return buildWebAssistPrompt(batchPayload, glossary, contextPayload);
}
