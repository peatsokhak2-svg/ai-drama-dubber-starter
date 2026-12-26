const KHMER_RE = /[\u1780-\u17FF]/;
const THAI_RE = /[\u0E00-\u0E7F]/;
const CJK_RE = /[\u4E00-\u9FFF]/;

// Ordered longest-first so compound tens (ប្រាំបីសិប) fix before បីសិប
const KHMER_TENS_MAP: ReadonlyArray<readonly [string, string]> = [
  ["ប្រាំបួនសិប", "កៅសិប"],
  ["ប្រាំបីសិប", "ប៉ែតសិប"],
  ["ប្រាំពីរសិប", "ចិតសិប"],
  ["ប្រាំមួយសិប", "ហុកសិប"],
  ["ប្រាំសិប", "ហាសិប"],
  ["បួនសិប", "សែសិប"],
  ["បីសិប", "សាមសិប"],
  ["ពីរសិប", "ម្ភៃ"],
  ["មួយសិប", "ដប់"],
];

export interface KhmerValidationResult {
  valid: boolean;
  fixedText: string;
  errors: string[];
  fixesApplied: string[];
}

export function autoFixKhmerTens(text: string): { fixed: string; applied: string[] } {
  let fixed = text || "";
  const applied: string[] = [];
  for (const [wrong, right] of KHMER_TENS_MAP) {
    if (fixed.includes(wrong)) {
      fixed = fixed.split(wrong).join(right);
      applied.push(`${wrong} → ${right}`);
    }
  }
  return { fixed, applied };
}

export function validateKhmerLine(text: string): KhmerValidationResult {
  const cleaned = (text || "").trim();
  const { fixed, applied } = autoFixKhmerTens(cleaned);
  const errors: string[] = [];
  if (!KHMER_RE.test(fixed)) errors.push("គ្មានអក្សរខ្មែរ (U+1780-17FF)");
  if (THAI_RE.test(fixed)) errors.push("ហាមអក្សរថៃ (U+0E00-0E7F)");
  if (CJK_RE.test(fixed)) errors.push("មានចិនសេសសល់ (U+4E00-9FFF)");
  return { valid: errors.length === 0, fixedText: fixed, errors, fixesApplied: applied };
}

export function formatTimecode(sec: number, fps = 30): string {
  const s = Math.max(0, sec);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = Math.floor(s % 60);
  const frames = Math.floor((s % 1) * fps);
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}:${String(frames).padStart(2, "0")}`;
}

export function secondsToSrtTC(sec: number): string {
  const msTotal = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(msTotal / 3600000);
  const m = Math.floor((msTotal % 3600000) / 60000);
  const s = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function secondsToAssTC(sec: number): string {
  const csTotal = Math.max(0, Math.round(sec * 100));
  const h = Math.floor(csTotal / 360000);
  const m = Math.floor((csTotal % 360000) / 6000);
  const s = Math.floor((csTotal % 6000) / 100);
  const cs = csTotal % 100;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}
