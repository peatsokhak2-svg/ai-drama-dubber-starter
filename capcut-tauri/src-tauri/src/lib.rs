use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, State};

struct ActiveJobState(Mutex<Option<Child>>);

fn resolve_repo_root() -> PathBuf {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    if cwd.join("pipeline").is_dir() && cwd.join("config.json").is_file() {
        return cwd;
    }
    if let Some(parent) = cwd.parent() {
        if parent.join("pipeline").is_dir() {
            return parent.to_path_buf();
        }
        if let Some(grand) = parent.parent() {
            if grand.join("pipeline").is_dir() {
                return grand.to_path_buf();
            }
        }
    }
    cwd
}

fn resolve_python() -> String {
    if let Ok(bin) = std::env::var("PYTHON_BIN") {
        if !bin.trim().is_empty() {
            return bin;
        }
    }
    if cfg!(target_os = "windows") {
        "python".to_string()
    } else {
        "python3".to_string()
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RunEnginePayload {
    stage: String,
    input_path: Option<String>,
    folders: Option<Vec<String>>,
    vo_wav_path: Option<String>,
    srt_path: Option<String>,
    asr_mode: Option<String>,
    voice: Option<String>,
    tts_provider: Option<String>,
    burn_subtitles: Option<bool>,
    subtitle_preset: Option<String>,
    recursive: Option<bool>,
    force: Option<bool>,
}

#[derive(Debug, Serialize, Clone)]
struct DoneEvent {
    stage: String,
    code: i32,
}

#[tauri::command]
fn load_studio_config() -> Result<Value, String> {
    let root = resolve_repo_root();
    let cfg_raw = fs::read_to_string(root.join("config.json"))
        .map_err(|e| format!("Failed to read config.json: {e}"))?;
    let gloss_raw = fs::read_to_string(root.join("series_glossary.json"))
        .unwrap_or_else(|_| r#"{"characters":[],"pronoun_rules":[],"terms":{}}"#.to_string());

    let config: Value = serde_json::from_str(&cfg_raw).map_err(|e| e.to_string())?;
    let glossary: Value = serde_json::from_str(&gloss_raw).map_err(|e| e.to_string())?;

    Ok(serde_json::json!({
        "config": config,
        "glossary": glossary,
        "repoRoot": root.to_string_lossy()
    }))
}

#[tauri::command]
fn save_glossary(glossary: Value) -> Result<bool, String> {
    let root = resolve_repo_root();
    let target = root.join("series_glossary.json");
    let pretty = serde_json::to_string_pretty(&glossary).map_err(|e| e.to_string())?;
    fs::write(&target, pretty).map_err(|e| format!("Failed to save glossary: {e}"))?;
    Ok(true)
}

#[tauri::command]
fn check_models_status() -> Result<Value, String> {
    let root = resolve_repo_root();
    let out = Command::new(resolve_python())
        .args(["scripts/download_models.py", "--status"])
        .current_dir(&root)
        .output()
        .map_err(|e| format!("Failed to check model status: {e}"))?;

    let text = String::from_utf8_lossy(&out.stdout);
    serde_json::from_str(&text).map_err(|e| format!("Invalid status JSON: {e} ({text})"))
}

#[tauri::command]
fn scan_batch_folders(folders: Vec<String>, recursive: bool) -> Result<Value, String> {
    let root = resolve_repo_root();
    let mut args: Vec<String> = vec![
        "-m".into(),
        "pipeline.batch_runner".into(),
        "--scan-only".into(),
    ];
    if recursive {
        args.push("--recursive".into());
    }
    args.extend(folders);

    let out = Command::new(resolve_python())
        .args(&args)
        .current_dir(&root)
        .output()
        .map_err(|e| format!("Batch scan failed: {e}"))?;

    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).to_string());
    }
    let text = String::from_utf8_lossy(&out.stdout);
    serde_json::from_str(&text).map_err(|e| format!("Invalid scan JSON: {e}"))
}

#[tauri::command]
fn export_timeline_mp4(app: AppHandle, project: Value) -> Result<String, String> {
    let root = resolve_repo_root();
    let build_dir = root.join("build");
    fs::create_dir_all(&build_dir).map_err(|e| e.to_string())?;
    let project_file = build_dir.join("_tauri_export_project.json");
    let pretty = serde_json::to_string_pretty(&project).map_err(|e| e.to_string())?;
    fs::write(&project_file, pretty).map_err(|e| e.to_string())?;

    let py_code = r#"
import json, sys
from pathlib import Path
from pipeline.studio_exporter import export_timeline_project
data = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))
out = export_timeline_project(data)
print(json.dumps({"event": "progress", "stage": "render", "percent": 100.0, "message": f"Exported {out.name}", "output": str(out)}))
"#;

    let mut child = Command::new(resolve_python())
        .args(["-c", py_code, &project_file.to_string_lossy()])
        .current_dir(&root)
        .env("DUBBER_JSON_EVENTS", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn exporter: {e}"))?;

    if let Some(stdout) = child.stdout.take() {
        let app_clone = app.clone();
        std::thread::spawn(move || {
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(val) = serde_json::from_str::<Value>(&line) {
                    let _ = app_clone.emit("pipeline-progress", val);
                } else {
                    let _ = app_clone.emit("pipeline-log", line);
                }
            }
            let _ = app_clone.emit(
                "pipeline-done",
                DoneEvent {
                    stage: "render".into(),
                    code: 0,
                },
            );
        });
    }

    Ok("Export job started".to_string())
}

#[tauri::command]
fn run_python_engine(
    app: AppHandle,
    job_state: State<'_, ActiveJobState>,
    payload: RunEnginePayload,
) -> Result<bool, String> {
    let root = resolve_repo_root();
    let mut args: Vec<String> = Vec::new();

    match payload.stage.as_str() {
        "batch" => {
            args.push("-m".into());
            args.push("pipeline.batch_runner".into());
            if let Some(folders) = payload.folders {
                args.extend(folders);
            }
            if let Some(mode) = payload.asr_mode {
                args.extend(["--asr-mode".into(), mode]);
            }
            if let Some(v) = payload.voice {
                args.extend(["--voice".into(), v]);
            }
            if let Some(tp) = payload.tts_provider {
                args.extend(["--tts-provider".into(), tp]);
            }
            if payload.burn_subtitles.unwrap_or(false) {
                args.push("--burn-subtitles".into());
                if let Some(preset) = payload.subtitle_preset {
                    args.extend(["--subtitle-preset".into(), preset]);
                }
            }
            if payload.recursive.unwrap_or(false) {
                args.push("--recursive".into());
            }
            if payload.force.unwrap_or(false) {
                args.push("--force".into());
            }
        }
        "full" => {
            let inp = payload.input_path.ok_or("Missing inputPath")?;
            args.extend(["-m".into(), "pipeline.orchestrator".into(), inp]);
            if let Some(mode) = payload.asr_mode {
                args.extend(["--asr-mode".into(), mode]);
            }
            if let Some(v) = payload.voice {
                args.extend(["--voice".into(), v]);
            }
            if let Some(tp) = payload.tts_provider {
                args.extend(["--tts-provider".into(), tp]);
            }
            if payload.burn_subtitles.unwrap_or(false) {
                args.push("--burn-subtitles".into());
                if let Some(preset) = payload.subtitle_preset {
                    args.extend(["--subtitle-preset".into(), preset]);
                }
            }
        }
        "asr" => {
            let inp = payload.input_path.ok_or("Missing inputPath")?;
            args.extend(["-m".into(), "pipeline.01_transcribe".into(), inp]);
            if let Some(mode) = payload.asr_mode {
                args.extend(["--mode".into(), mode]);
            }
        }
        "translate" => {
            let inp = payload.input_path.ok_or("Missing inputPath")?;
            args.extend(["-m".into(), "pipeline.02_translate".into(), inp]);
        }
        "tts" => {
            let inp = payload.input_path.ok_or("Missing inputPath")?;
            args.extend(["-m".into(), "pipeline.03_tts".into(), inp]);
            if let Some(v) = payload.voice {
                args.extend(["--voice".into(), v]);
            }
            if let Some(tp) = payload.tts_provider {
                args.extend(["--provider".into(), tp]);
            }
        }
        "render" => {
            let inp = payload.input_path.ok_or("Missing inputPath")?;
            let wav = payload.vo_wav_path.ok_or("Missing voWavPath")?;
            args.extend(["-m".into(), "pipeline.04_render".into(), inp, wav]);
            if payload.burn_subtitles.unwrap_or(false) {
                if let Some(srt) = payload.srt_path {
                    args.extend(["--srt".into(), srt, "--burn-subtitles".into()]);
                }
                if let Some(preset) = payload.subtitle_preset {
                    args.extend(["--subtitle-preset".into(), preset]);
                }
            }
        }
        "models" => {
            args.push("scripts/download_models.py".into());
        }
        "demo" => {
            args.push("run_demo.py".into());
        }
        other => return Err(format!("Unsupported stage: {other}")),
    }

    let mut child = Command::new(resolve_python())
        .args(&args)
        .current_dir(&root)
        .env("DUBBER_JSON_EVENTS", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn Python engine: {e}"))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    {
        let mut guard = job_state.0.lock().map_err(|e| e.to_string())?;
        if let Some(mut old) = guard.take() {
            let _ = old.kill();
        }
        *guard = Some(child);
    }

    let stage_name = payload.stage.clone();
    let app_out = app.clone();
    if let Some(out_stream) = stdout {
        std::thread::spawn(move || {
            let reader = BufReader::new(out_stream);
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(val) = serde_json::from_str::<Value>(&line) {
                    if val.get("event").and_then(|v| v.as_str()) == Some("progress") {
                        let _ = app_out.emit("pipeline-progress", val);
                        continue;
                    }
                }
                let _ = app_out.emit("pipeline-log", line);
            }
            let _ = app_out.emit(
                "pipeline-done",
                DoneEvent {
                    stage: stage_name,
                    code: 0,
                },
            );
        });
    }

    let app_err = app.clone();
    if let Some(err_stream) = stderr {
        std::thread::spawn(move || {
            let reader = BufReader::new(err_stream);
            for line in reader.lines().map_while(Result::ok) {
                let _ = app_err.emit("pipeline-log", format!("[stderr] {line}"));
            }
        });
    }

    Ok(true)
}

#[tauri::command]
fn cancel_active_job(job_state: State<'_, ActiveJobState>) -> Result<bool, String> {
    let mut guard = job_state.0.lock().map_err(|e| e.to_string())?;
    if let Some(mut child) = guard.take() {
        let _ = child.kill();
        return Ok(true);
    }
    Ok(false)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(ActiveJobState(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            load_studio_config,
            save_glossary,
            check_models_status,
            scan_batch_folders,
            run_python_engine,
            cancel_active_job,
            export_timeline_mp4
        ])
        .run(tauri::generate_context!())
        .expect("error while running CapCut AI Drama Tauri Studio");
}
