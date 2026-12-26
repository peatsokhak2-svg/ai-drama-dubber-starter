# AI Drama Dubber Starter (លំនាំស្ថាបត្យកម្ម M4U DUBBING Pro)

កម្មវិធីបកប្រែ និងបញ្ចូលសំឡេងរឿង AI លើ PC ផ្ទាល់ខ្លួន ដែលមាន **Desktop Shell (Dual Layer)** និង **4 Modular Engines** ពេញលេញ។

## ស្ថាបត្យកម្ម (Architecture)

```text
ai_drama_dubber_starter/
├── .env                     # ទុកក្នុង .gitignore! (API keys)
├── config.json              # ASR / Translate / TTS / FFmpeg config
├── series_glossary.json     # ឈ្មោះតួអង្គ ភេទ តួនាទី និងច្បាប់សព្វនាម (Inject គ្រប់ភាគ!)
├── pipeline/                # 4 Modular Engines (01..04 + edge_tts_pipeline + orchestrator)
│   ├── 01_transcribe.py     # Step 1A/1B: FFmpeg 16kHz + Silero VAD + SenseVoice ONNX / Groq Whisper
│   ├── 02_translate.py      # Step 2A/2B: Zero-Drift timecode_map[id] + ThreadPool(4) + 4-Layer Khmer Gate
│   ├── edge_tts_pipeline.py # Step 3A/3B: Edge-TTS Queue (1-6), Backoff+Jitter, .part->.wav, atempo 1.6x, 44.1kHz PCM
│   ├── 03_tts.py            # Step 3 CLI Entrypoint (Piseth / Sreymom / Gemini TTS)
│   ├── 04_render.py         # Step 4: HW Probe (nvenc->qsv->amf->x264) + 9:16 setsar=1 + Sidechain Ducking
│   ├── khmer_gate.py        # Strict 4-Layer Khmer Validation Gate + Tens Auto-Fix
│   ├── srt_utils.py         # Zero-Drift SRT parser & rebuilder
│   └── orchestrator.py      # End-to-End 4-Engine runner
├── electron/                # Desktop Shell Layer 1: Electron Main Process (main.js)
├── ui/
│   └── companion_editor.py  # Desktop Shell Layer 2: Companion Editor UI (PySide6)
├── models/                  # SenseVoice ONNX + Silero VAD models
├── build/                   # Output wav, srt, mp4, manifests
└── run_demo.py              # Offline Self-Test & py_compile check
```

## លក្ខណៈពិសេសនៃ 4 Modular Engines

1. **Step 1 — Transcribe (`ASR → SRT`)**:
   - **FFmpeg Audio Extract**: `-vn -ac 1 -ar 16000 -acodec pcm_s16le`
   - **Silero VAD Gate** (`WINDOW_SIZE=512`): កាត់ចាប់តែផ្នែកនិយាយពិត លុបភាពស្ងាត់ & noise
   - **SenseVoice-Small (ONNX)** (`sherpa-onnx`): CPU (`model.int8.onnx`) / GPU (`fp32 CUDA`) ជាមួយ **Auto CUDA Fallback**
   - **Smart Auto Mode**: `LOCAL FIRST → FALLBACK CLOUD (Groq whisper-large-v3-turbo ~30x) → .SRT ✓`

2. **Step 2 — Translate + Glossary + Khmer Gate**:
   - **In-Memory `timecode_map[id]`**: ផ្ញើតែ `[{"id": 1, "text": "..."}]` ទៅ AI → **Zero Drift!**
   - **`series_glossary.json`**: Inject ឈ្មោះតួអង្គ និងច្បាប់សព្វនាម (ឧ. `កូនចៅ → ថៅកែ: «ខ្ញុំ / ថៅកែ» (ហាម «អញ»!)`) គ្រប់ភាគ
   - **`ThreadPoolExecutor(max_workers=4)`** · `chunk_size=25` · លុប `<thought>/<think>` + trailing comma
   - **Strict 4-Layer Khmer Validation Gate**:
     1. មានអក្សរខ្មែរ Unicode (`U+1780-17FF`)
     2. ហាមអក្សរថៃដាច់ខាត (`U+0E00-0E7F`)
     3. គ្មានចិនសេសសល់ (`U+4E00-9FFF`)
     4. Auto-Fix លេខចម្លងមាត់ (ឧ. `បីសិបលាន` → `សាមសិបលាន ✓`)
   - **Repair Loop**: `≤ 10 lines/req + context 1–2 ឃ្លា`

3. **Step 3 — Microsoft Edge-TTS (FREE) + Sample-Accurate PCM**:
   - **0 API KEY · No 10/day Limit!**: `km-KH-PisethNeural` (ប្រុស), `km-KH-SreymomNeural` (ស្រី), ឬជម្រើសបន្ថែម `Gemini TTS`
   - **Production Queue (`edge_tts_pipeline.py`)**: Bounded Worker Pool (`1–6 workers`), Exponential Backoff + Jitter (`429 safe`), Atomic `.part → .wav` + JSON Manifest (`RESUME ✓`)
   - **Duration Fit (`atempo`, `MAX 1.6x`)** + **Sample-Accurate PCM (`44.1 kHz 16-bit Stereo`)**

4. **Step 4 — FFmpeg Render & Sidechain Ducking**:
   - **Auto Encoder Probe**: `h264_nvenc → h264_qsv → h264_amf → libx264`
   - **Vertical 9:16 Full Screen**: `setsar=1` ពេញអេក្រង់ `1080x1920` គ្មាន blur bar!
   - **Khmer ASS Subtitle Burn-In Presets** (`pipeline/subtitle_styler.py`):
     - `m4u_drama`: Bold White + Thick Outline & Drop Shadow (`MarginV=240`)
     - `neon_amber`: Golden Amber highlight + Deep Navy Outline
     - `tiktok_box`: White text inside semi-transparent dark box (`BorderStyle=3`)
     - `cinema_clean`: Clean lower-third cinema style
   - **Sidechain Ducking**: Track 1 Original BG Audio (`18% DUCK`) + Track 2 Khmer VO (`100%`) ដោយប្រើ `sidechaincompress=threshold=0.03:ratio=8:attack=20:release=250`
   - **Export `.mp4`**: `9:16 · bt709 · H.264 8000k · yuv420p · AAC 192k · +faststart`

## របៀបតំឡើង និងដំណើរការ (Quick Start)

```bash
# 1. តំឡើង Python dependencies
pip install -r requirements.txt

# 2. ទាញយក Model SenseVoice-Small ONNX + Silero VAD ស្វ័យប្រវត្តិ (Offline ASR 100% FREE)
python3 scripts/download_models.py

# 3. សាកល្បង Self-Test Demo (មិនចាំបាច់មាន API Key)
python3 run_demo.py

# 4. ដំណើរការ Full 4-Engine Pipeline លើវីដេអូរឿង (មានជម្រើសដុត Subtitle ខ្មែរ)
python3 -m pipeline.orchestrator path/to/episode01.mp4 \
  --asr-mode auto \
  --voice Piseth \
  --burn-subtitles \
  --subtitle-preset m4u_drama

# 5. បើក Tauri v2 + React + TypeScript + Tailwind CSS + shadcn/ui + Framer Motion Desktop App
cd capcut-tauri
npm install
npm run tauri:dev      # ដំណើរការ Dev Desktop App
npm run tauri:build    # Build ជា .exe / .dmg / .AppImage

# 6. បើក 100% Native Desktop App (PySide6/Qt6 សុទ្ធ — គ្មាន Web!)
python3 run_studio.py
# ឬបើកជាមួយវីដេអូភ្លាម: python3 run_studio.py path/to/episode01.mp4

# 7. បើក CapCut × AI Drama Studio (Web/Browser Mode ភ្ជាប់ Python API ផ្ទាល់)
python3 server/studio_api.py --port 8765

# 8. បើក Companion Subtitle Editor UI (PySide6)
python3 ui/companion_editor.py build/episode01.km.srt
```

## Hardened Windows `.EXE` & Anti-Crack Protection (`scripts/build_windows_hardened.ps1` + GitHub Actions)

1. **Zero Readable Python Source (Nuitka C++ Machine Code)**:
   - `pipeline/engine_entry.py` ត្រូវបាន Compile ទៅជា native machine code `ai-drama-engine.exe` (`--onefile --standalone --lto=yes`) ដោយ **Nuitka** (មិនមែន PyInstaller ដែលងាយ Extract `.pyc` ទេ)។
2. **Rust Binary Hardening (`src-tauri/Cargo.toml` + `src-tauri/src/security.rs`)**:
   - Fat LTO (`lto = "fat"`), Stripped Symbols (`strip = true`), `panic = "abort"`, Vite `sourcemap: false`។
   - **SHA-256 Sidecar Integrity Check**: ផ្ទៀងផ្ទាត់ Hash របស់ `ai-drama-engine.exe` មុនដំណើរការ ការពារការលួចប្តូរ Binary។
   - **Windows Anti-Debug Guard**: ពិនិត្យ `IsDebuggerPresent()` ក្នុង Release Build។
3. **Asymmetric Ed25519 Hardware-Locked Licensing (គ្មានអ្នកធ្វើ Keygen បាន!)**:
   ```bash
   # ១. បង្កើត Keypair ម្តងគត់លើម៉ាស៊ីនអ្នកលក់ (Private Key រក្សាទុកក្នុង .secrets/ ហាមដាក់ក្នុង .exe!)
   python3 scripts/license_keygen.py generate-keys

   # ២. ចេញ Key ជាប់ម៉ាស៊ីនអតិថិជន (Hardware Machine ID)
   python3 scripts/license_keygen.py issue --machine-id A1B2C3-D4E5F6-7890AB-CDEF12 --customer "Dara" --plan pro --days 365
   ```
4. **Build Windows `.EXE` ដោយ 1-Click លើ GitHub Actions ឬ Windows PC**:
   - លើ **GitHub**: ដាក់ Repository Secret `LICENSE_PUBLIC_KEY_HEX` → ចូល Tab **Actions** → **Build Hardened Windows .EXE** → ចុច **Run workflow** → ទាញយក `.exe` & NSIS Installer!
   - លើ **Windows PC**: រត់ `.\scripts\build_windows_hardened.ps1`។

## Tauri v2 + React + TypeScript + Tailwind + shadcn/ui + Framer Motion (`capcut-tauri/`)

- **Rust Native Backend (`capcut-tauri/src-tauri/src/lib.rs`)**:
  - Commands: `load_studio_config`, `save_glossary`, `check_models_status`, `scan_batch_folders`, `run_python_engine`, `cancel_active_job`, `export_timeline_mp4`។
  - Stream Progress ផ្ទាល់ពី Python 4-Engine & Batch Multi-Folder មក React តាម Tauri Events (`pipeline-progress`, `pipeline-log`, `pipeline-done`)។
- **Modern Frontend (`capcut-tauri/src/`)**:
  - **React 18 + TypeScript (Strict)** + **Tailwind CSS** + **shadcn/ui (Radix Primitives)** + **Framer Motion** (`layoutId` Mode Switcher, Tab Transitions, Live Audio Ducking Meters, Animated Toasts)។
  - គាំទ្រពេញលេញ៖ 5-Track CapCut Magnetic Timeline, WebAudio Dual-Track Sidechain Ducking Preview, 1-Click 4-Engine Auto-Dub, 1-Click Single/Multi-Folder Batch Queue, 4-Layer Khmer Gate, និង FFmpeg Export Dialog។

## 100% Native Desktop Studio (`ui/native_studio/` + `run_studio.py`) — PySide6/Qt6 សុទ្ធ គ្មាន Web

- **Zero Web / Zero Electron / Zero Browser**: សង់ដោយ **Qt6 Widgets + `QPainter` + `QtMultimedia`** សុទ្ធ ១០០%៖
  - [timeline_widget.py](ui/native_studio/timeline_widget.py): `QPainter` 5-Track CapCut Magnetic Timeline (`T` Khmer SRT + Khmer Gate dot, `FX` Stickers, `V1` Video Filmstrip + Drag/Trim/Split `Ctrl+B`, `A1` Khmer VO PCM Waveform, `A2` Original BG Waveform ជាមួយ Ducking Dips)។
  - [player_widget.py](ui/native_studio/player_widget.py): `QtMultimedia.QMediaPlayer` Dual-Track Hardware Video + Khmer VO `.wav` Preview + Real-Time Sidechain Ducking `18%` + Live Khmer ASS Subtitle Overlay + TikTok Safe-Zone។
  - [workers.py](ui/native_studio/workers.py) & [main_window.py](ui/native_studio/main_window.py): `QThread` Background Workers ភ្ជាប់ទាំង **4 Modular Engines**, **1-Click Single/Multi-Folder Batch Queue**, **Glossary Table Editor**, និង **Native Export `.MP4` Dialog**!

## CapCut × AI Drama Studio (Hybrid Web/Electron Mode)

- **100% CapCut Desktop 4-Pane Workspace**:
  - **Left Library (10 Tabs)**: `Media` (Drag & Drop import), `AI Drama` (1-Click 4-Engine Auto-Dub), **`Batch` (1-Click Single & Multi-Folder Queue + Per-Folder Glossary + Auto-Skip Resume)**, `Audio` (WebAudio Dual-Track Preview + Sidechain Ducking 18% + VO `.wav` Loader), `Text` (4 Khmer ASS Presets + Auto-Fix Tens), `Stickers`, `Effects`, `Transitions`, `Filters`, `Glossary` (`series_glossary.json`)។
  - **Center Live Player**: Real `<video>` + `<canvas>` + WebAudio Dual-Track Preview (ស្តាប់សំឡេង BG ថយចុះ 18% ស្វ័យប្រវត្តិពេល Khmer VO និយាយ!), 9:16 / 16:9 / 1:1 / 4:5, TikTok/Reels Safe-Zone guide, Live Khmer ASS Subtitle Overlay។
  - **Right Context Inspector**: Video Transform/Speed, Audio & Sidechain Ducking sliders, Zero-Drift Khmer Caption Editor + 4-Layer Gate badge, និង Color Grading (`Brightness / Contrast / Saturation`)។
  - **Bottom 5-Track Magnetic Timeline**: `T` Khmer SRT, `FX` Stickers/Effects, `V1` Main Video (Drag, Left/Right Trim, **Split `Ctrl+B`**, Duplicate, Undo/Redo), `A1` Khmer VO PCM, `A2` Original BG Audio with visual ducking dips!
  - **Batch Multi-Folder CLI** ([pipeline/batch_runner.py](pipeline/batch_runner.py)):
    ```bash
    python3 -m pipeline.batch_runner /path/to/Drama_A /path/to/Drama_B \
      --asr-mode auto --voice Piseth --burn-subtitles --subtitle-preset m4u_drama
    ```
  - **Timeline FFmpeg Exporter** ([pipeline/studio_exporter.py](pipeline/studio_exporter.py)): បម្លែង Multi-clip Timeline + LUT Filter + Khmer `.ass` + Sidechain Ducking ទៅជា FFmpeg Export 9:16 `bt709` `H.264 8000k` ពេញលេញ។


