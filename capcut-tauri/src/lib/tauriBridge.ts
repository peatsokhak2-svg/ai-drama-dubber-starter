import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type { SeriesGlossary } from "./types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export interface ProgressEventPayload {
  stage: string;
  percent: number;
  message: string;
  output?: string;
}

export async function pickNativeFolders(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  const res = await open({ directory: true, multiple: true, title: "Select Drama Folder(s)" });
  if (!res) return [];
  return Array.isArray(res) ? res : [res];
}

export async function pickNativeVideoFile(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const res = await open({
    multiple: false,
    title: "Select Drama Video (.mp4 / .mkv / .mov)",
    filters: [{ name: "Video Files", extensions: ["mp4", "mkv", "mov", "avi", "webm"] }],
  });
  if (!res) return null;
  return Array.isArray(res) ? res[0] ?? null : res;
}

export interface ModelsStatusInfo {
  sensevoice_installed: boolean;
  silero_vad_installed: boolean;
  has_int8_cpu_model: boolean;
  has_fp32_cuda_model: boolean;
}

export async function checkModelsStatusBridge(): Promise<ModelsStatusInfo | null> {
  if (isTauriRuntime()) {
    return invoke<ModelsStatusInfo>("check_models_status");
  }
  try {
    const resp = await fetch("/api/bootstrap");
    if (resp.ok) {
      const data = await resp.json();
      return data.models ?? null;
    }
  } catch {
    // standalone fallback
  }
  return null;
}

export interface LicenseStatusInfo {
  valid: boolean;
  machineId: string;
  customer: string | null;
  plan: string | null;
  expiresAt: number | null;
  reason: string;
  enforced: boolean;
}

export async function getLicenseStatusBridge(): Promise<LicenseStatusInfo> {
  if (isTauriRuntime()) {
    return invoke<LicenseStatusInfo>("get_license_status");
  }
  return {
    valid: true,
    machineId: "DEV-PREVIEW-HWID-0001",
    customer: "Developer Preview",
    plan: "pro",
    expiresAt: 0,
    reason: "Active (Preview Mode)",
    enforced: false,
  };
}

export async function activateLicenseBridge(token: string): Promise<LicenseStatusInfo> {
  if (isTauriRuntime()) {
    return invoke<LicenseStatusInfo>("activate_license_key", { token });
  }
  if (!token.trim().startsWith("AIDRAMA-")) {
    throw new Error("License key must start with AIDRAMA- (verified by Rust Ed25519 in desktop .exe)");
  }
  return {
    valid: true,
    machineId: "DEV-PREVIEW-HWID-0001",
    customer: "Activated User",
    plan: "pro",
    expiresAt: 0,
    reason: "Active",
    enforced: false,
  };
}

export async function deactivateLicenseBridge(): Promise<LicenseStatusInfo> {
  if (isTauriRuntime()) {
    return invoke<LicenseStatusInfo>("deactivate_license");
  }
  return {
    valid: false,
    machineId: "DEV-PREVIEW-HWID-0001",
    customer: null,
    plan: null,
    expiresAt: null,
    reason: "Deactivated",
    enforced: false,
  };
}

export async function loadStudioConfigTauri(): Promise<{ glossary?: SeriesGlossary } | null> {
  if (!isTauriRuntime()) return null;
  return invoke<{ glossary?: SeriesGlossary }>("load_studio_config");
}

export async function saveGlossaryTauri(glossary: SeriesGlossary): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("save_glossary", { glossary });
  }
  try {
    const resp = await fetch("/api/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ glossary }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function scanBatchFoldersBridge(folders: string[], recursive: boolean): Promise<any | null> {
  if (isTauriRuntime()) {
    return invoke("scan_batch_folders", { folders, recursive });
  }
  try {
    const resp = await fetch("/api/batch/scan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folders, recursive }),
    });
    return resp.ok ? resp.json() : null;
  } catch {
    return null;
  }
}

export async function runEngineBridge(payload: Record<string, unknown>): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("run_python_engine", { payload });
  }
  try {
    const resp = await fetch("/api/pipeline/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: payload.stage, ...payload }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export async function cancelEngineBridge(): Promise<boolean> {
  if (isTauriRuntime()) {
    return invoke<boolean>("cancel_active_job");
  }
  return false;
}

export async function exportTimelineBridge(project: Record<string, unknown>): Promise<string | null> {
  if (isTauriRuntime()) {
    return invoke<string>("export_timeline_mp4", { project });
  }
  try {
    const resp = await fetch("/api/pipeline/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "export_timeline", project }),
    });
    if (resp.ok) {
      const d = await resp.json();
      return `Job ${d.job_id}`;
    }
  } catch {
    // standalone fallback handled by caller
  }
  return null;
}

export async function subscribeTauriEvents(
  onProgress: (ev: ProgressEventPayload) => void,
  onLog: (line: string) => void,
  onDone: (ev: { stage: string; code: number }) => void
): Promise<UnlistenFn[]> {
  if (!isTauriRuntime()) return [];
  return Promise.all([
    listen<ProgressEventPayload>("pipeline-progress", (e) => onProgress(e.payload)),
    listen<string>("pipeline-log", (e) => onLog(e.payload)),
    listen<{ stage: string; code: number }>("pipeline-done", (e) => onDone(e.payload)),
  ]);
}
