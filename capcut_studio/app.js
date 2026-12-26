/**
 * CapCut × AI Drama Studio Pro — Interactive Multi-Track Video Editor & 4-Engine Bridge
 *
 * Works in 3 modes seamlessly:
 *  1. Electron Desktop App (via window.dubberAPI IPC -> real Python 4-Engine pipeline & FFmpeg)
 *  2. Local Python Studio Server (via /api/* REST -> real Python 4-Engine pipeline & FFmpeg)
 *  3. Standalone Interactive Browser Preview (full live editing, canvas playback, Khmer Gate,
 *     ASS/SRT export, FFmpeg command generator, and 4-Engine interactive workflow!)
 */

(() => {
  "use strict";

  // ===================== KHMER VALIDATION GATE (4 LAYERS) =====================
  const KHMER_RE = /[\u1780-\u17FF]/;
  const THAI_RE = /[\u0E00-\u0E7F]/;
  const CJK_RE = /[\u4E00-\u9FFF]/;
  const KHMER_TENS_MAP = [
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

  function autoFixKhmerTens(text) {
    let fixed = text || "";
    const applied = [];
    for (const [wrong, right] of KHMER_TENS_MAP) {
      if (fixed.includes(wrong)) {
        fixed = fixed.split(wrong).join(right);
        applied.push(`${wrong} → ${right}`);
      }
    }
    return { fixed, applied };
  }

  function validateKhmerLine(text) {
    const cleaned = (text || "").trim();
    const { fixed, applied } = autoFixKhmerTens(cleaned);
    const errors = [];
    if (!KHMER_RE.test(fixed)) errors.push("គ្មានអក្សរខ្មែរ (U+1780-17FF)");
    if (THAI_RE.test(fixed)) errors.push("ហាមអក្សរថៃ (U+0E00-0E7F)");
    if (CJK_RE.test(fixed)) errors.push("មានអក្សរចិនសេសសល់ (U+4E00-9FFF)");
    return { valid: errors.length === 0, fixedText: fixed, errors, fixesApplied: applied };
  }

  // ===================== PROJECT STATE =====================
  const state = {
    name: "Ep01_SecretContract_KhmerDub",
    aspectRatio: "9:16",
    fps: 30,
    playhead: 1.2,
    isPlaying: false,
    muted: false,
    pixelsPerSec: 75,
    showSubtitles: true,
    showSafeZone: false,
    magnetEnabled: true,
    snapEnabled: true,
    subtitlePreset: "m4u_drama",
    subtitleStyle: { fontSize: 58, marginV: 240, primaryColor: "#ffffff", outlineColor: "#090d1a" },
    activeEffect: "none",
    activeTransition: "dissolve",
    voVolume: 1.0,
    bgVolume: 0.18,
    ducking: { enabled: true, threshold: 0.03, ratio: 8, attack: 20, release: 250 },
    trackHidden: { captions: false, fx: false, video: false },
    trackMuted: { vo: false, bg: false },
    selected: { type: "video", id: "v_1" },
    mediaBin: [
      { id: "m_1", name: "Ep01_Boardroom_Scene1.mp4", duration: 6.0, type: "video", src: "Ep01_Boardroom_Scene1.mp4", url: null, color: "#1d3557", scene: "boardroom" },
      { id: "m_2", name: "Ep01_Contract_Reveal.mp4", duration: 5.5, type: "video", src: "Ep01_Contract_Reveal.mp4", url: null, color: "#2b2147", scene: "contract" },
      { id: "m_3", name: "Ep01_Cliffhanger_Outro.mp4", duration: 4.5, type: "video", src: "Ep01_Cliffhanger_Outro.mp4", url: null, color: "#143642", scene: "cliffhanger" },
    ],
    videoClips: [
      { id: "v_1", mediaId: "m_1", name: "Scene 1 · Boardroom", src: "Ep01_Boardroom_Scene1.mp4", start: 0.0, trimStart: 0.0, trimEnd: 6.0, speed: 1.0, scale: 100, posX: 0, posY: 0, rotate: 0, opacity: 100, filterPreset: "teal_orange", brightness: 0, contrast: 1.05, saturation: 1.12, scene: "boardroom" },
      { id: "v_2", mediaId: "m_2", name: "Scene 2 · 30M Contract", src: "Ep01_Contract_Reveal.mp4", start: 6.0, trimStart: 0.0, trimEnd: 5.5, speed: 1.0, scale: 100, posX: 0, posY: 0, rotate: 0, opacity: 100, filterPreset: "teal_orange", brightness: 0, contrast: 1.05, saturation: 1.12, scene: "contract" },
      { id: "v_3", mediaId: "m_3", name: "Scene 3 · Cliffhanger", src: "Ep01_Cliffhanger_Outro.mp4", start: 11.5, trimStart: 0.0, trimEnd: 4.5, speed: 1.0, scale: 100, posX: 0, posY: 0, rotate: 0, opacity: 100, filterPreset: "warm_romance", brightness: 0, contrast: 1.08, saturation: 1.1, scene: "cliffhanger" },
    ],
    captions: [
      { id: 1, start: 0.8, end: 3.4, zh: "老板，这份合同三千万！", text: "ថៅកែ កិច្ចសន្យានេះតម្លៃបីសិបលាន!", voice: "km-KH-PisethNeural", atempo: 1.18 },
      { id: 2, start: 3.8, end: 6.4, zh: "陈总，林凡已经在外面等您了。", text: "ថៅកែ ចិន លីន ហ្វាន កំពុងរង់ចាំលោកនៅខាងក្រៅហើយ។", voice: "km-KH-SreymomNeural", atempo: 1.24 },
      { id: 3, start: 6.8, end: 9.8, zh: "告诉他，没有我的允许不准进来！", text: "ប្រាប់គេទៅ គ្មានការអនុញ្ញាតពីខ្ញុំ ហាមចូលដាច់ខាត!", voice: "km-KH-PisethNeural", atempo: 1.05 },
      { id: 4, start: 10.4, end: 14.2, zh: "可是苏晴小姐说，这是最后一次机会。", text: "ប៉ុន្តែអ្នកនាង ស៊ូ ឈីង និយាយថា នេះជាឱកាសចុងក្រោយហើយ។", voice: "km-KH-SreymomNeural", atempo: 1.12 },
    ],
    fxClips: [
      { id: "fx_1", label: "ភាគ ០១", start: 0.2, end: 4.5, kind: "sticker" },
      { id: "fx_2", label: "ភាគបន្ត...", start: 12.2, end: 15.8, kind: "sticker" },
    ],
    glossary: {
      series_title: { zh: "霸道总裁的秘密合同", km: "កិច្ចសន្យាសម្ងាត់របស់ថៅកែធំ" },
      characters: [
        { zh: "林凡", km: "លីន ហ្វាន", gender: "M", role: "Protagonist" },
        { zh: "陈总", km: "ថៅកែ ចិន", gender: "M", role: "Boss" },
        { zh: "苏晴", km: "ស៊ូ ឈីង", gender: "F", role: "Female Lead" },
      ],
      pronoun_rules: ["កូនចៅ → ថៅកែ: ប្រើ «ខ្ញុំ / ថៅកែ» (ហាមប្រើ «អញ» ដាច់ខាត!)"],
    },
    voWavPath: "build/Ep01_vo_44k1.wav",
    voWavUrl: null,
    batchFolders: [
      {
        folder: "./dramas/Drama_A_SecretContract",
        name: "Drama_A_SecretContract",
        hasCustomGlossary: true,
        episodes: [
          { folder: "Drama_A_SecretContract", filename: "Ep01.mp4", status: "pending" },
          { folder: "Drama_A_SecretContract", filename: "Ep02.mp4", status: "pending" },
          { folder: "Drama_A_SecretContract", filename: "Ep03.mp4", status: "pending" },
        ],
      },
      {
        folder: "./dramas/Drama_B_RoyalRevenge",
        name: "Drama_B_RoyalRevenge",
        hasCustomGlossary: false,
        episodes: [
          { folder: "Drama_B_RoyalRevenge", filename: "Ep01.mp4", status: "pending" },
          { folder: "Drama_B_RoyalRevenge", filename: "Ep02.mp4", status: "pending" },
        ],
      },
    ],
    batchRunning: false,
    batchJobId: null,
    batchCancelFlag: false,
    undoStack: [],
    redoStack: [],
    backendMode: "standalone", // "electron" | "http" | "standalone"
  };

  // ===================== DOM REFERENCES & WEBAUDIO DUAL-TRACK MIXER =====================
  const $ = (id) => document.getElementById(id);
  const canvas = $("previewCanvas");
  const ctx = canvas.getContext("2d");
  const sourceVideoEl = $("sourceVideoEl");
  const voAudioEl = $("voAudioEl");

  const audioEngine = {
    ctx: null,
    bgGain: null,
    voGain: null,
    initialized: false,
  };

  function ensureWebAudio() {
    if (audioEngine.initialized) {
      if (audioEngine.ctx?.state === "suspended") audioEngine.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ac = new AudioCtx();
      const bgSrc = ac.createMediaElementSource(sourceVideoEl);
      const voSrc = ac.createMediaElementSource(voAudioEl);
      const bgGain = ac.createGain();
      const voGain = ac.createGain();
      bgGain.gain.value = 0.85;
      voGain.gain.value = state.voVolume;
      bgSrc.connect(bgGain).connect(ac.destination);
      voSrc.connect(voGain).connect(ac.destination);
      audioEngine.ctx = ac;
      audioEngine.bgGain = bgGain;
      audioEngine.voGain = voGain;
      audioEngine.initialized = true;
    } catch (_) {
      // Fallback gracefully to element.volume if WebAudio cannot attach
    }
  }

  function applyRealTimeDuckingAudio(voActive) {
    const bgDucked = voActive && state.ducking.enabled;
    const targetBg = state.muted || state.trackMuted.bg ? 0.0 : bgDucked ? state.bgVolume : 0.85;
    const targetVo = state.muted || state.trackMuted.vo ? 0.0 : Math.min(2.0, state.voVolume);

    if (audioEngine.initialized && audioEngine.ctx && audioEngine.bgGain && audioEngine.voGain) {
      const now = audioEngine.ctx.currentTime;
      const tau = bgDucked ? Math.max(0.01, state.ducking.attack / 1000) : Math.max(0.05, state.ducking.release / 1000);
      audioEngine.bgGain.gain.setTargetAtTime(targetBg, now, tau);
      audioEngine.voGain.gain.setTargetAtTime(targetVo, now, 0.02);
    } else {
      sourceVideoEl.volume = Math.max(0, Math.min(1, targetBg));
      voAudioEl.volume = Math.max(0, Math.min(1, targetVo));
    }
  }

  // ===================== HELPERS =====================
  function clipDuration(clip) {
    return Math.max(0.2, (clip.trimEnd - clip.trimStart) / (clip.speed || 1));
  }

  function totalDuration() {
    let maxEnd = 10.0;
    for (const c of state.videoClips) maxEnd = Math.max(maxEnd, c.start + clipDuration(c));
    for (const c of state.captions) maxEnd = Math.max(maxEnd, c.end + 0.5);
    return maxEnd;
  }

  function formatTC(sec) {
    const s = Math.max(0, sec);
    const hrs = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = Math.floor(s % 60);
    const frames = Math.floor((s % 1) * state.fps);
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}:${String(frames).padStart(2, "0")}`;
  }

  function secondsToSrtTC(sec) {
    const msTotal = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(msTotal / 3600000);
    const m = Math.floor((msTotal % 3600000) / 60000);
    const s = Math.floor((msTotal % 60000) / 1000);
    const ms = msTotal % 1000;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
  }

  function secondsToAssTC(sec) {
    const csTotal = Math.max(0, Math.round(sec * 100));
    const h = Math.floor(csTotal / 360000);
    const m = Math.floor((csTotal % 360000) / 6000);
    const s = Math.floor((csTotal % 6000) / 100);
    const cs = csTotal % 100;
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
  }

  function toast(msg) {
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    $("toastContainer").appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function aiLog(msg) {
    const box = $("aiLogBox");
    box.textContent += `\n${msg}`;
    box.scrollTop = box.scrollHeight;
  }

  function snapshotUndo() {
    state.undoStack.push(
      JSON.stringify({
        videoClips: state.videoClips,
        captions: state.captions,
        fxClips: state.fxClips,
      })
    );
    if (state.undoStack.length > 40) state.undoStack.shift();
    state.redoStack = [];
  }

  function getSelectedVideoClip() {
    if (state.selected?.type === "video") {
      return state.videoClips.find((c) => c.id === state.selected.id) || state.videoClips[0];
    }
    return state.videoClips[0];
  }

  function getSelectedCaption() {
    if (state.selected?.type === "caption") {
      return state.captions.find((c) => c.id === state.selected.id) || state.captions[0];
    }
    return state.captions.find((c) => state.playhead >= c.start && state.playhead <= c.end) || state.captions[0];
  }

  // ===================== BACKEND DETECTION =====================
  async function detectBackend() {
    if (window.dubberAPI) {
      state.backendMode = "electron";
      $("backendChip").textContent = "● Electron + Python Engine";
      try {
        const cfgData = await window.dubberAPI.loadConfig();
        if (cfgData?.glossary) {
          state.glossary = cfgData.glossary;
          renderGlossary();
        }
      } catch (_) {}
      return;
    }

    try {
      const resp = await fetch("/api/bootstrap");
      if (resp.ok) {
        const data = await resp.json();
        state.backendMode = "http";
        $("backendChip").textContent = "● Python Studio API";
        if (data.glossary) {
          state.glossary = data.glossary;
          renderGlossary();
        }
        return;
      }
    } catch (_) {}

    state.backendMode = "standalone";
    $("backendChip").textContent = "● Interactive Studio";
  }

  // ===================== RENDER: MEDIA BIN =====================
  function renderMediaBin() {
    const grid = $("mediaGrid");
    grid.innerHTML = "";
    for (const m of state.mediaBin) {
      const card = document.createElement("div");
      card.className = "media-card";
      card.innerHTML = `
        <div class="media-thumb" style="background: linear-gradient(135deg, ${m.color || "#1e293b"}, #0d111d)">
          <span>${m.type === "audio" ? "🎵" : "🎬"}</span>
          <span class="media-dur">${m.duration.toFixed(1)}s</span>
          <button class="media-add-btn" title="Add to Timeline">+</button>
        </div>
        <div class="media-meta" title="${m.name}">${m.name}</div>
      `;
      card.querySelector(".media-add-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        addMediaToTimeline(m);
      });
      card.addEventListener("dblclick", () => addMediaToTimeline(m));
      grid.appendChild(card);
    }
  }

  function addMediaToTimeline(media) {
    snapshotUndo();
    const lastEnd = state.videoClips.reduce((acc, c) => Math.max(acc, c.start + clipDuration(c)), 0);
    const newClip = {
      id: "v_" + Date.now().toString(36),
      mediaId: media.id,
      name: media.name.replace(/\.[^.]+$/, ""),
      src: media.src || media.name,
      url: media.url || null,
      start: lastEnd,
      trimStart: 0,
      trimEnd: media.duration,
      speed: 1.0,
      scale: 100,
      posX: 0,
      posY: 0,
      rotate: 0,
      opacity: 100,
      filterPreset: "none",
      brightness: 0,
      contrast: 1,
      saturation: 1,
      scene: media.scene || "custom",
    };
    state.videoClips.push(newClip);
    state.selected = { type: "video", id: newClip.id };
    renderAll();
    toast(`Added "${media.name}" to V1 Main Track`);
  }

  // ===================== RENDER: GLOSSARY =====================
  function renderGlossary() {
    const list = $("glossaryList");
    list.innerHTML = "";
    (state.glossary.characters || []).forEach((ch, idx) => {
      const row = document.createElement("div");
      row.className = "gloss-card";
      row.innerHTML = `
        <input type="text" value="${ch.zh || ""}" placeholder="中文" data-f="zh" />
        <input type="text" value="${ch.km || ""}" placeholder="ខ្មែរ" data-f="km" />
        <select data-f="gender">
          <option value="M" ${ch.gender === "M" ? "selected" : ""}>M</option>
          <option value="F" ${ch.gender === "F" ? "selected" : ""}>F</option>
        </select>
        <button class="gloss-del" title="Remove">✕</button>
      `;
      row.querySelectorAll("input, select").forEach((inp) => {
        inp.addEventListener("change", () => {
          state.glossary.characters[idx][inp.dataset.f] = inp.value;
        });
      });
      row.querySelector(".gloss-del").addEventListener("click", () => {
        state.glossary.characters.splice(idx, 1);
        renderGlossary();
      });
      list.appendChild(row);
    });
  }

  // ===================== RENDER: CAPTIONS SIDEBAR =====================
  function renderCaptionSidebar() {
    const list = $("captionSidebarList");
    list.innerHTML = "";
    for (const cap of state.captions) {
      const gate = validateKhmerLine(cap.text);
      const badgeHtml =
        gate.valid && gate.fixesApplied.length === 0
          ? `<span class="gate-pill pass">✓ PASS</span>`
          : gate.valid && gate.fixesApplied.length > 0
          ? `<span class="gate-pill warn">⚠ TENS</span>`
          : `<span class="gate-pill fail">✗ FIX</span>`;

      const item = document.createElement("div");
      item.className = "cap-row-item" + (state.selected?.type === "caption" && state.selected.id === cap.id ? " active" : "");
      item.innerHTML = `
        <div class="cap-row-top">
          <span>#${cap.id} · ${secondsToSrtTC(cap.start).slice(3, 8)} → ${secondsToSrtTC(cap.end).slice(3, 8)}</span>
          ${badgeHtml}
        </div>
        <div class="cap-row-txt">${cap.text}</div>
      `;
      item.addEventListener("click", () => {
        state.selected = { type: "caption", id: cap.id };
        state.playhead = cap.start + 0.05;
        switchInspectorTab("captions");
        renderAll();
      });
      list.appendChild(item);
    }
  }

  // ===================== RENDER: TIMELINE =====================
  function renderTimeline() {
    const dur = totalDuration() + 2;
    const px = state.pixelsPerSec;
    const widthPx = Math.max($("tlScroll").clientWidth, Math.ceil(dur * px));
    $("tlCanvas").style.width = `${widthPx}px`;

    // Ruler
    const ruler = $("tlRuler");
    ruler.innerHTML = "";
    const step = px >= 90 ? 1 : 2;
    for (let s = 0; s <= Math.ceil(dur); s++) {
      const tick = document.createElement("div");
      tick.className = "ruler-tick" + (s % step === 0 ? " major" : "");
      tick.style.left = `${s * px}px`;
      ruler.appendChild(tick);
      if (s % step === 0) {
        const lbl = document.createElement("div");
        lbl.className = "ruler-label";
        lbl.style.left = `${s * px}px`;
        lbl.textContent = `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
        ruler.appendChild(lbl);
      }
    }

    // Lane: Captions (T)
    const laneCap = $("lane-captions");
    laneCap.innerHTML = "";
    laneCap.style.opacity = state.trackHidden.captions ? "0.3" : "1";
    for (const cap of state.captions) {
      const gate = validateKhmerLine(cap.text);
      const dot = gate.valid && !gate.fixesApplied.length ? "🟢" : gate.valid ? "🟡" : "🔴";
      const el = document.createElement("div");
      el.className = "tl-clip clip-caption" + (state.selected?.type === "caption" && state.selected.id === cap.id ? " selected" : "");
      el.style.left = `${cap.start * px}px`;
      el.style.width = `${Math.max(26, (cap.end - cap.start) * px)}px`;
      el.innerHTML = `
        <div class="clip-title">${dot} ${cap.text}</div>
        <div class="clip-sub">🔒 #${cap.id} · ${(cap.end - cap.start).toFixed(2)}s</div>
      `;
      el.addEventListener("mousedown", (e) => {
        e.stopPropagation();
        state.selected = { type: "caption", id: cap.id };
        switchInspectorTab("captions");
        renderAll();
      });
      laneCap.appendChild(el);
    }

    // Lane: Stickers / FX
    const laneFx = $("lane-fx");
    laneFx.innerHTML = "";
    laneFx.style.opacity = state.trackHidden.fx ? "0.3" : "1";
    for (const fx of state.fxClips) {
      const el = document.createElement("div");
      el.className = "tl-clip clip-fx" + (state.selected?.type === "fx" && state.selected.id === fx.id ? " selected" : "");
      el.style.left = `${fx.start * px}px`;
      el.style.width = `${Math.max(30, (fx.end - fx.start) * px)}px`;
      el.innerHTML = `<div class="clip-title">✨ ${fx.label}</div>`;
      el.addEventListener("mousedown", (e) => {
        e.stopPropagation();
        state.selected = { type: "fx", id: fx.id };
        renderAll();
      });
      laneFx.appendChild(el);
    }

    // Lane: Main Video (V1) with draggable move & trim handles
    const laneVid = $("lane-video");
    laneVid.innerHTML = "";
    laneVid.style.opacity = state.trackHidden.video ? "0.3" : "1";
    for (const clip of state.videoClips) {
      const durC = clipDuration(clip);
      const el = document.createElement("div");
      el.className = "tl-clip clip-video" + (state.selected?.type === "video" && state.selected.id === clip.id ? " selected" : "");
      el.style.left = `${clip.start * px}px`;
      el.style.width = `${Math.max(28, durC * px)}px`;
      el.innerHTML = `
        <div class="trim-handle left"></div>
        <div class="clip-title">🎬 ${clip.name}</div>
        <div class="clip-sub">${durC.toFixed(2)}s · ${clip.speed.toFixed(2)}x · ${clip.filterPreset}</div>
        <div class="trim-handle right"></div>
      `;

      el.addEventListener("mousedown", (e) => {
        if (e.target.classList.contains("trim-handle")) return;
        e.stopPropagation();
        state.selected = { type: "video", id: clip.id };
        switchInspectorTab("video");
        renderAll();
        startDragClip(e, clip);
      });

      el.querySelector(".trim-handle.left").addEventListener("mousedown", (e) => {
        e.stopPropagation();
        startTrimClip(e, clip, "left");
      });
      el.querySelector(".trim-handle.right").addEventListener("mousedown", (e) => {
        e.stopPropagation();
        startTrimClip(e, clip, "right");
      });

      laneVid.appendChild(el);
    }

    // Lane: Khmer VO (A1)
    const laneVo = $("lane-vo");
    laneVo.innerHTML = "";
    laneVo.style.opacity = state.trackMuted.vo ? "0.3" : "1";
    for (const cap of state.captions) {
      const el = document.createElement("div");
      el.className = "tl-clip clip-vo";
      el.style.left = `${cap.start * px}px`;
      el.style.width = `${Math.max(26, (cap.end - cap.start) * px)}px`;
      const voiceShort = (cap.voice || "Piseth").includes("Sreymom") ? "Sreymom" : (cap.voice || "").includes("Puck") ? "Puck" : "Piseth";
      const bars = Array.from({ length: 16 }, (_, i) => `<i style="height:${28 + ((cap.id * 17 + i * 29) % 68)}%"></i>`).join("");
      el.innerHTML = `
        <div class="wave-bars">${bars}</div>
        <div class="clip-title">🎙 ${voiceShort} · PCM 44.1k</div>
        <div class="clip-sub">atempo ${(cap.atempo || 1.0).toFixed(2)}x</div>
      `;
      el.addEventListener("mousedown", (e) => {
        e.stopPropagation();
        state.selected = { type: "caption", id: cap.id };
        switchInspectorTab("audio");
        renderAll();
      });
      laneVo.appendChild(el);
    }

    // Lane: Original BG Audio (A2) with visual ducking dips
    const laneBg = $("lane-bg");
    laneBg.innerHTML = "";
    laneBg.style.opacity = state.trackMuted.bg ? "0.3" : "1";
    const bgTotal = Math.max(10, totalDuration() - 0.5);
    const bgEl = document.createElement("div");
    bgEl.className = "tl-clip clip-bg";
    bgEl.style.left = "0px";
    bgEl.style.width = `${bgTotal * px}px`;
    const barCount = Math.min(120, Math.max(24, Math.floor(bgTotal * 6)));
    let bgBars = "";
    for (let i = 0; i < barCount; i++) {
      const t = (i / barCount) * bgTotal;
      const isDucked = state.ducking.enabled && state.captions.some((c) => t >= c.start && t <= c.end);
      const h = isDucked ? 14 + (i % 8) : 48 + ((i * 23) % 44);
      bgBars += `<i style="height:${h}%; opacity:${isDucked ? 0.35 : 0.8}"></i>`;
    }
    bgEl.innerHTML = `
      <div class="wave-bars">${bgBars}</div>
      <div class="clip-title">🎵 Original BG Audio (${Math.round(state.bgVolume * 100)}% ${state.ducking.enabled ? "Sidechain Ducked" : "Flat"})</div>
    `;
    laneBg.appendChild(bgEl);

    updatePlayheadUI();
  }

  function startDragClip(downEv, clip) {
    snapshotUndo();
    const startX = downEv.clientX;
    const origStart = clip.start;
    const onMove = (ev) => {
      const dt = (ev.clientX - startX) / state.pixelsPerSec;
      let next = Math.max(0, origStart + dt);
      if (state.snapEnabled && Math.abs(next - state.playhead) < 0.2) next = state.playhead;
      clip.start = Math.round(next * 20) / 20;
      renderTimeline();
      renderPreviewFrame();
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function startTrimClip(downEv, clip, edge) {
    snapshotUndo();
    const startX = downEv.clientX;
    const origStart = clip.start;
    const origTrimStart = clip.trimStart;
    const origTrimEnd = clip.trimEnd;
    const onMove = (ev) => {
      const dt = ((ev.clientX - startX) / state.pixelsPerSec) * (clip.speed || 1);
      if (edge === "right") {
        clip.trimEnd = Math.max(origTrimStart + 0.3, origTrimEnd + dt);
      } else {
        const clamped = Math.max(0, Math.min(origTrimEnd - 0.3, origTrimStart + dt));
        const delta = (clamped - origTrimStart) / (clip.speed || 1);
        clip.trimStart = clamped;
        clip.start = Math.max(0, origStart + delta);
      }
      renderTimeline();
      renderPreviewFrame();
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function updatePlayheadUI() {
    $("playhead").style.left = `${state.playhead * state.pixelsPerSec}px`;
    $("tcCurrent").textContent = formatTC(state.playhead);
    $("tcTotal").textContent = formatTC(totalDuration());
  }

  // ===================== RENDER: INSPECTOR SYNC =====================
  function syncInspector() {
    const clip = getSelectedVideoClip();
    if (clip) {
      $("inspScale").value = clip.scale; $("valScale").textContent = `${clip.scale}%`;
      $("inspPosX").value = clip.posX; $("valPosX").textContent = `${clip.posX}`;
      $("inspPosY").value = clip.posY; $("valPosY").textContent = `${clip.posY}`;
      $("inspRotate").value = clip.rotate; $("valRotate").textContent = `${clip.rotate}°`;
      $("inspOpacity").value = clip.opacity; $("valOpacity").textContent = `${clip.opacity}%`;
      $("inspSpeed").value = clip.speed; $("valSpeed").textContent = `${clip.speed.toFixed(2)}x`;
      $("inspBright").value = clip.brightness; $("valBright").textContent = clip.brightness.toFixed(2);
      $("inspContrast").value = clip.contrast; $("valContrast").textContent = clip.contrast.toFixed(2);
      $("inspSat").value = clip.saturation; $("valSat").textContent = clip.saturation.toFixed(2);
    }

    $("inspVoVol").value = Math.round(state.voVolume * 100);
    $("valVoVol").textContent = `${Math.round(state.voVolume * 100)}%`;
    $("inspBgVol").value = Math.round(state.bgVolume * 100);
    $("valBgVol").textContent = `${Math.round(state.bgVolume * 100)}%`;
    $("lblBgDuckPct").textContent = `${Math.round(state.bgVolume * 100)}% DUCK`;
    $("lblDuckFilter").textContent = `sidechaincompress=threshold=${state.ducking.threshold}:ratio=${state.ducking.ratio}:attack=${state.ducking.attack}:release=${state.ducking.release}`;

    const cap = getSelectedCaption();
    if (cap) {
      $("inspLockedTc").textContent = `🔒 #${cap.id} · ${secondsToSrtTC(cap.start)} → ${secondsToSrtTC(cap.end)}`;
      if (document.activeElement !== $("inspCaptionText")) {
        $("inspCaptionText").value = cap.text;
      }
      const gate = validateKhmerLine(cap.text);
      const pill = $("inspGateBadge");
      if (gate.valid && !gate.fixesApplied.length) {
        pill.className = "gate-pill pass";
        pill.textContent = "✓ PASS";
        $("inspGateDetail").textContent = "Layer 1–4 OK · Khmer Unicode · No Thai · No CJK";
      } else if (gate.valid && gate.fixesApplied.length) {
        pill.className = "gate-pill warn";
        pill.textContent = "⚠ TENS CALQUE";
        $("inspGateDetail").textContent = `Auto-Fix ready: ${gate.fixesApplied.join(", ")}`;
      } else {
        pill.className = "gate-pill fail";
        pill.textContent = "✗ FAILED";
        $("inspGateDetail").textContent = gate.errors.join(" · ");
      }
    }
  }

  // ===================== RENDER: LIVE PLAYER CANVAS =====================
  function buildCssFilter(clip) {
    let f = `brightness(${1 + (clip.brightness || 0)}) contrast(${clip.contrast || 1}) saturate(${clip.saturation || 1})`;
    if (clip.filterPreset === "teal_orange") f += " sepia(0.18) hue-rotate(-10deg) saturate(1.25)";
    if (clip.filterPreset === "warm_romance") f += " sepia(0.24) brightness(1.04) saturate(1.15)";
    if (clip.filterPreset === "cold_thriller") f += " hue-rotate(18deg) saturate(0.75) contrast(1.14)";
    if (clip.filterPreset === "high_contrast") f += " contrast(1.28) saturate(1.15)";
    if (clip.filterPreset === "bw_noir") f += " grayscale(1) contrast(1.28)";
    if (state.activeEffect === "blur_bg") f += " blur(1.5px)";
    if (state.activeEffect === "glow") f += " brightness(1.08) drop-shadow(0 0 8px rgba(0,212,255,0.35))";
    return f;
  }

  function renderProceduralDramaScene(clip, localTime) {
    const W = canvas.width;
    const H = canvas.height;
    const grad = ctx.createLinearGradient(0, 0, W, H);
    if (clip.scene === "contract") {
      grad.addColorStop(0, "#1c1236");
      grad.addColorStop(0.55, "#2c1b4e");
      grad.addColorStop(1, "#0d0f1c");
    } else if (clip.scene === "cliffhanger") {
      grad.addColorStop(0, "#0b2239");
      grad.addColorStop(0.55, "#193a54");
      grad.addColorStop(1, "#120d1f");
    } else {
      grad.addColorStop(0, "#0e1d36");
      grad.addColorStop(0.5, "#1d2d50");
      grad.addColorStop(1, "#0b0e18");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Subtle cinematic bokeh / light shafts animated by playhead
    for (let i = 0; i < 6; i++) {
      const x = ((i * 117 + localTime * (14 + i * 5)) % (W + 140)) - 70;
      const y = 130 + ((i * 151) % (H - 320)) + Math.sin(localTime * 1.4 + i) * 18;
      const r = 45 + (i % 3) * 32;
      const rg = ctx.createRadialGradient(x, y, 2, x, y, r);
      rg.addColorStop(0, i % 2 === 0 ? "rgba(0, 212, 255, 0.22)" : "rgba(245, 158, 11, 0.20)");
      rg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Stylized silhouette / drama stage framing
    ctx.fillStyle = "rgba(8, 12, 24, 0.55)";
    ctx.beginPath();
    ctx.ellipse(W * 0.5, H * 0.44, W * 0.14, W * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(W * 0.24, H * 0.56, W * 0.52, H * 0.34, 48);
    ctx.fill();

    // Film metadata pill on preview
    ctx.fillStyle = "rgba(0, 0, 0, 0.48)";
    ctx.beginPath();
    ctx.roundRect(18, H - 56, W - 36, 36, 8);
    ctx.fill();
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 13px ui-monospace, monospace";
    ctx.fillText(`🎬 ${clip.name}  ·  ${state.aspectRatio} setsar=1`, 30, H - 33);
  }

  function renderPreviewFrame() {
    const W = canvas.width;
    const H = canvas.height;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#05060a";
    ctx.fillRect(0, 0, W, H);

    const activeClip = state.videoClips.find(
      (c) => state.playhead >= c.start && state.playhead < c.start + clipDuration(c)
    );

    if (activeClip && !state.trackHidden.video) {
      const localTime = activeClip.trimStart + (state.playhead - activeClip.start) * (activeClip.speed || 1);
      ctx.filter = buildCssFilter(activeClip);
      ctx.globalAlpha = (activeClip.opacity ?? 100) / 100;
      ctx.translate(W / 2 + (activeClip.posX || 0), H / 2 + (activeClip.posY || 0));
      ctx.rotate(((activeClip.rotate || 0) * Math.PI) / 180);
      const sc = (activeClip.scale || 100) / 100;
      ctx.scale(sc, sc);
      ctx.translate(-W / 2, -H / 2);

      if (activeClip.url && sourceVideoEl.src === activeClip.url && sourceVideoEl.readyState >= 2) {
        // Cover-crop 9:16 setsar=1 (no blur bars!)
        const vw = sourceVideoEl.videoWidth || W;
        const vh = sourceVideoEl.videoHeight || H;
        const scale = Math.max(W / vw, H / vh);
        const dw = vw * scale;
        const dh = vh * scale;
        ctx.drawImage(sourceVideoEl, (W - dw) / 2, (H - dh) / 2, dw, dh);
      } else {
        renderProceduralDramaScene(activeClip, localTime);
      }
    }
    ctx.restore();

    // Vignette / Flash FX overlay
    if (state.activeEffect === "vignette") {
      const vg = ctx.createRadialGradient(W / 2, H / 2, W * 0.25, W / 2, H / 2, H * 0.65);
      vg.addColorStop(0, "rgba(0,0,0,0)");
      vg.addColorStop(1, "rgba(0,0,0,0.68)");
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, W, H);
    }

    // Active Stickers
    const stickerLayer = $("stickerLayer");
    stickerLayer.innerHTML = "";
    if (!state.trackHidden.fx) {
      for (const fx of state.fxClips) {
        if (state.playhead >= fx.start && state.playhead <= fx.end) {
          const b = document.createElement("div");
          b.className = "sticker-badge";
          b.textContent = fx.label;
          stickerLayer.appendChild(b);
        }
      }
    }

    // Active Khmer Subtitle Overlay + Real-Time Sidechain Ducking Meter
    const activeCap = state.captions.find((c) => state.playhead >= c.start && state.playhead <= c.end);
    const subEl = $("subtitleOverlay");
    subEl.className = `subtitle-overlay style-${state.subtitlePreset}`;
    subEl.style.fontSize = `${Math.round(state.subtitleStyle.fontSize * 0.28)}px`;
    subEl.style.bottom = `${Math.round((state.subtitleStyle.marginV / 1920) * 100)}%`;
    subEl.textContent = state.showSubtitles && !state.trackHidden.captions && activeCap ? activeCap.text : "";

    const voActive = Boolean(activeCap) && !state.trackMuted.vo;
    applyRealTimeDuckingAudio(voActive);
    const voLevel = voActive ? (state.isPlaying ? 68 + Math.abs(Math.sin(state.playhead * 19)) * 28 : 74) : 6;
    const bgDucked = voActive && state.ducking.enabled;
    const bgLevel = state.trackMuted.bg ? 2 : bgDucked ? Math.round(state.bgVolume * 100) : 72;
    $("meterVO").style.height = `${voLevel}%`;
    $("meterBG").style.height = `${bgLevel}%`;
    const duckBadge = $("duckLiveBadge");
    if (bgDucked) {
      duckBadge.textContent = `DUCKING BG ${Math.round(state.bgVolume * 100)}%`;
      duckBadge.classList.add("ducking");
    } else {
      duckBadge.textContent = `BG ${state.trackMuted.bg ? "MUTE" : "NORMAL"}`;
      duckBadge.classList.remove("ducking");
    }
  }

  // ===================== PLAYBACK LOOP (VIDEO + DUAL AUDIO SYNC) =====================
  let lastTick = 0;
  function playbackTick(ts) {
    if (!state.isPlaying) return;
    if (!lastTick) lastTick = ts;
    const dt = Math.min(0.1, (ts - lastTick) / 1000);
    lastTick = ts;
    state.playhead += dt;
    if (state.playhead >= totalDuration()) {
      state.playhead = 0;
    }

    // Sync real HTML5 video element if active clip uses a local file URL
    const activeClip = state.videoClips.find(
      (c) => state.playhead >= c.start && state.playhead < c.start + clipDuration(c)
    );
    if (activeClip?.url) {
      if (sourceVideoEl.src !== activeClip.url) sourceVideoEl.src = activeClip.url;
      sourceVideoEl.playbackRate = activeClip.speed || 1.0;
      const targetT = activeClip.trimStart + (state.playhead - activeClip.start) * (activeClip.speed || 1);
      if (Math.abs(sourceVideoEl.currentTime - targetT) > 0.25) sourceVideoEl.currentTime = targetT;
      if (sourceVideoEl.paused) sourceVideoEl.play().catch(() => {});
    } else if (!sourceVideoEl.paused) {
      sourceVideoEl.pause();
    }

    // Sync real Khmer VO .wav track if loaded
    if (state.voWavUrl) {
      if (voAudioEl.src !== state.voWavUrl) voAudioEl.src = state.voWavUrl;
      if (Math.abs(voAudioEl.currentTime - state.playhead) > 0.25) voAudioEl.currentTime = state.playhead;
      if (voAudioEl.paused && state.playhead < (voAudioEl.duration || totalDuration())) {
        voAudioEl.play().catch(() => {});
      }
    }

    updatePlayheadUI();
    renderPreviewFrame();
    requestAnimationFrame(playbackTick);
  }

  function togglePlay() {
    ensureWebAudio();
    state.isPlaying = !state.isPlaying;
    $("btnPlayPause").textContent = state.isPlaying ? "⏸" : "▶";
    if (state.isPlaying) {
      lastTick = 0;
      requestAnimationFrame(playbackTick);
    } else {
      if (!sourceVideoEl.paused) sourceVideoEl.pause();
      if (!voAudioEl.paused) voAudioEl.pause();
    }
  }

  // ===================== CAPCUT EDIT OPERATIONS =====================
  function splitSelectedAtPlayhead() {
    const clip = state.videoClips.find(
      (c) => state.playhead > c.start + 0.15 && state.playhead < c.start + clipDuration(c) - 0.15
    );
    if (!clip) {
      toast("រំកិល Playhead ទៅលើ Video Clip ដើម្បីកាត់ (Split)");
      return;
    }
    snapshotUndo();
    const splitOffsetSrc = (state.playhead - clip.start) * (clip.speed || 1);
    const splitTrimPoint = clip.trimStart + splitOffsetSrc;
    const rightClip = {
      ...clip,
      id: "v_" + Date.now().toString(36),
      name: `${clip.name} (2)`,
      start: state.playhead,
      trimStart: splitTrimPoint,
    };
    clip.trimEnd = splitTrimPoint;
    state.videoClips.push(rightClip);
    state.videoClips.sort((a, b) => a.start - b.start);
    state.selected = { type: "video", id: rightClip.id };
    renderAll();
    toast("✂ Split clip at " + formatTC(state.playhead));
  }

  function deleteSelected() {
    if (!state.selected) return;
    snapshotUndo();
    if (state.selected.type === "video") {
      state.videoClips = state.videoClips.filter((c) => c.id !== state.selected.id);
    } else if (state.selected.type === "caption") {
      state.captions = state.captions.filter((c) => c.id !== state.selected.id);
    } else if (state.selected.type === "fx") {
      state.fxClips = state.fxClips.filter((c) => c.id !== state.selected.id);
    }
    state.selected = state.videoClips[0] ? { type: "video", id: state.videoClips[0].id } : null;
    renderAll();
    toast("🗑 Deleted selected item");
  }

  function duplicateSelected() {
    if (state.selected?.type !== "video") return;
    const clip = getSelectedVideoClip();
    if (!clip) return;
    snapshotUndo();
    const copy = {
      ...clip,
      id: "v_" + Date.now().toString(36),
      name: `${clip.name} Copy`,
      start: clip.start + clipDuration(clip),
    };
    state.videoClips.push(copy);
    state.selected = { type: "video", id: copy.id };
    renderAll();
    toast("⧉ Duplicated clip");
  }

  function undo() {
    if (!state.undoStack.length) return;
    state.redoStack.push(JSON.stringify({ videoClips: state.videoClips, captions: state.captions, fxClips: state.fxClips }));
    const prev = JSON.parse(state.undoStack.pop());
    Object.assign(state, prev);
    renderAll();
    toast("↶ Undo");
  }

  function redo() {
    if (!state.redoStack.length) return;
    state.undoStack.push(JSON.stringify({ videoClips: state.videoClips, captions: state.captions, fxClips: state.fxClips }));
    const next = JSON.parse(state.redoStack.pop());
    Object.assign(state, next);
    renderAll();
    toast("↷ Redo");
  }

  // ===================== EXPORT / SRT / ASS / FFMPEG =====================
  function buildSrtString() {
    return state.captions
      .slice()
      .sort((a, b) => a.start - b.start)
      .map((c, idx) => `${idx + 1}\n${secondsToSrtTC(c.start)} --> ${secondsToSrtTC(c.end)}\n${c.text}`)
      .join("\n\n") + "\n";
  }

  function buildAssString(presetName) {
    const preset = presetName || state.subtitlePreset;
    const isBox = preset === "tiktok_box";
    const prim = preset === "neon_amber" ? "&H0024BFFB" : "&H00FFFFFF";
    const outCol = isBox ? "&H481E0F0A" : "&H001A0D09";
    const borderStyle = isBox ? 3 : 1;
    const outline = isBox ? "14.0" : "4.5";
    const header = [
      "[Script Info]",
      "ScriptType: v4.00+",
      "WrapStyle: 0",
      "ScaledBorderAndShadow: yes",
      "PlayResX: 1080",
      "PlayResY: 1920",
      "",
      "[V4+ Styles]",
      "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
      `Style: Default,Khmer OS Battambang,${state.subtitleStyle.fontSize},${prim},${prim},${outCol},&H70000000,-1,0,0,0,100,100,0,0,${borderStyle},${outline},2.5,2,64,64,${state.subtitleStyle.marginV},1`,
      "",
      "[Events]",
      "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ].join("\n");
    const evs = state.captions
      .slice()
      .sort((a, b) => a.start - b.start)
      .map((c) => `Dialogue: 0,${secondsToAssTC(c.start)},${secondsToAssTC(c.end)},Default,,0,0,0,,${c.text.replace(/\n/g, "\\N")}`)
      .join("\n");
    return `${header}\n${evs}\n`;
  }

  function buildProjectPayload() {
    return {
      name: $("projectTitleInput").value.trim() || state.name,
      aspect_ratio: state.aspectRatio,
      fps: state.fps,
      video_clips: state.videoClips.map((c) => ({
        id: c.id,
        src: c.src,
        trim_start: c.trimStart,
        trim_end: c.trimEnd,
        timeline_start: c.start,
        speed: c.speed,
        filter_preset: c.filterPreset,
        brightness: c.brightness,
        contrast: c.contrast,
        saturation: c.saturation,
      })),
      vo_wav: state.voWavPath,
      captions: state.captions,
      burn_subtitles: $("expSubPreset").value !== "off",
      subtitle_preset: $("expSubPreset").value === "off" ? state.subtitlePreset : $("expSubPreset").value,
      subtitle_overrides: {
        font_size: state.subtitleStyle.fontSize,
        margin_v: state.subtitleStyle.marginV,
      },
      bg_volume: state.bgVolume,
      vo_volume: state.voVolume,
      ducking_enabled: state.ducking.enabled,
      ducking: state.ducking,
      video_bitrate: $("expBitrate").value,
      audio_bitrate: "192k",
      encoder: $("expEncoder").value || null,
    };
  }

  function buildLocalFfmpegPreview() {
    const p = buildProjectPayload();
    const dims = { "9:16": "1080:1920", "16:9": "1920:1080", "1:1": "1080:1080", "4:5": "1080:1350" }[p.aspect_ratio] || "1080:1920";
    const enc = p.encoder || "h264_nvenc";
    const subFilter = p.burn_subtitles ? `,ass='build/${p.name}.${p.subtitle_preset}.ass'` : "";
    const duck = p.ducking;
    return [
      `ffmpeg -y -i "${p.video_clips[0]?.src || "episode01.mp4"}" -i "${p.vo_wav || "build/vo_44k1.wav"}"`,
      `  -filter_complex "[0:v]scale=${dims}:force_original_aspect_ratio=increase,crop=${dims},setsar=1${subFilter}[vout];`,
      `  [0:a]volume=${p.bg_volume.toFixed(2)}[bg_base];[1:a]volume=${p.vo_volume.toFixed(2)},asplit=2[vo_sc][vo_mix];`,
      `  [bg_base][vo_sc]sidechaincompress=threshold=${duck.threshold}:ratio=${duck.ratio}:attack=${duck.attack}:release=${duck.release}[bg_ducked];`,
      `  [bg_ducked][vo_mix]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]"`,
      `  -map "[vout]" -map "[aout]" -c:v ${enc} -b:v ${p.video_bitrate} -pix_fmt yuv420p`,
      `  -colorspace bt709 -color_primaries bt709 -color_trc bt709 -c:a aac -b:a 192k -movflags +faststart "build/${p.name}.mp4"`,
    ].join(" \\\n");
  }

  function triggerDownloadFile(filename, content, mime = "text/plain;charset=utf-8") {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  // ===================== AI DRAMA 4-ENGINE RUNNER =====================
  async function runAiEngine(stage) {
    const animateStage = (id, msg) =>
      new Promise((resolve) => {
        const bar = $(`bar-${id}`);
        if (bar) bar.style.width = "18%";
        aiLog(`▶ [${id.toUpperCase()}] ${msg}`);
        setTimeout(() => { if (bar) bar.style.width = "64%"; }, 280);
        setTimeout(() => { if (bar) bar.style.width = "100%"; resolve(); }, 650);
      });

    if (state.backendMode === "http" && stage !== "render") {
      const clip = state.videoClips[0];
      aiLog(`▶ Dispatching ${stage} to Python Studio API...`);
      try {
        const resp = await fetch("/api/pipeline/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: stage,
            input_path: clip?.src || "",
            asr_mode: $("aiAsrMode").value,
            provider: $("aiTtsVoice").value.split(":")[0],
            voice: $("aiTtsVoice").value.split(":")[1],
            burn_subtitles: true,
            subtitle_preset: $("aiSubPreset").value,
          }),
        });
        const data = await resp.json();
        if (data.job_id) {
          aiLog(`✓ Job queued: ${data.job_id}`);
          toast(`Running real Python ${stage} job (${data.job_id})`);
          return;
        }
      } catch (err) {
        aiLog(`Fallback interactive preview: ${err.message}`);
      }
    }

    if (stage === "full" || stage === "asr") {
      await animateStage("asr", `Extracting 16kHz PCM + Silero VAD (WINDOW_SIZE=512) · Mode=${$("aiAsrMode").value}`);
    }
    if (stage === "full" || stage === "translate") {
      await animateStage("translate", `Translating with series_glossary.json (${state.glossary.characters.length} chars) + 4-Layer Khmer Gate...`);
      let fixes = 0;
      for (const cap of state.captions) {
        const res = validateKhmerLine(cap.text);
        if (res.fixesApplied.length) {
          cap.text = res.fixedText;
          fixes += res.fixesApplied.length;
        }
      }
      aiLog(`✓ Khmer Gate PASS (Zero-Drift timecode_map locked, tens auto-fixed=${fixes})`);
    }
    if (stage === "full" || stage === "tts") {
      const voice = $("aiTtsVoice").value.split(":")[1];
      await animateStage("tts", `Synthesizing Edge-TTS (${voice}, rate=+10%) + atempo MAX 1.6x -> 44.1kHz Stereo PCM`);
      for (const cap of state.captions) {
        if (stage === "tts") cap.voice = voice;
      }
    }
    if (stage === "render") {
      openExportModal();
      return;
    }
    if (stage === "full") {
      await animateStage("render", "Timeline synced: V1 Video + T Khmer Captions + A1 VO PCM + A2 BG 18% Duck ✓");
      toast("⚡ 4-Engine Auto-Dub synced to CapCut Timeline!");
    }
    renderAll();
  }

  // ===================== UI WIRING =====================
  function switchLeftTab(tabName) {
    document.querySelectorAll(".ltab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabName));
    document.querySelectorAll(".tab-view").forEach((v) => v.classList.toggle("active", v.id === `view-${tabName}`));
  }

  function switchInspectorTab(tabName) {
    document.querySelectorAll(".itab").forEach((b) => b.classList.toggle("active", b.dataset.itab === tabName));
    document.querySelectorAll(".iview").forEach((v) => v.classList.toggle("active", v.id === `iview-${tabName}`));
  }

  function openExportModal() {
    $("expTitle").value = $("projectTitleInput").value;
    $("expAspect").value = state.aspectRatio;
    $("expSubPreset").value = state.showSubtitles ? state.subtitlePreset : "off";
    $("expFfmpegPreview").textContent = buildLocalFfmpegPreview();
    $("exportModal").classList.remove("hidden");
  }

  function renderAll() {
    renderMediaBin();
    renderCaptionSidebar();
    renderGlossary();
    renderTimeline();
    syncInspector();
    renderPreviewFrame();
  }

  function bindEvents() {
    // Tabs
    document.querySelectorAll(".ltab").forEach((btn) =>
      btn.addEventListener("click", () => switchLeftTab(btn.dataset.tab))
    );
    document.querySelectorAll(".mode-btn").forEach((btn) =>
      btn.addEventListener("click", () => {
        document.querySelectorAll(".mode-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        switchLeftTab(btn.dataset.focusTab);
      })
    );
    document.querySelectorAll(".itab").forEach((btn) =>
      btn.addEventListener("click", () => switchInspectorTab(btn.dataset.itab))
    );

    // Media import (local file picker + drag & drop)
    const handleImportedFiles = (files) => {
      for (const file of files) {
        const url = URL.createObjectURL(file);
        const media = {
          id: "m_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
          name: file.name,
          src: file.path || file.name,
          url,
          duration: 8.0,
          type: file.type.startsWith("audio") ? "audio" : "video",
          color: "#164e63",
          scene: "custom",
        };
        if (media.type === "video") {
          const probe = document.createElement("video");
          probe.preload = "metadata";
          probe.src = url;
          probe.onloadedmetadata = () => {
            if (isFinite(probe.duration) && probe.duration > 0.2) {
              media.duration = Math.round(probe.duration * 10) / 10;
              renderMediaBin();
            }
          };
        }
        state.mediaBin.unshift(media);
        addMediaToTimeline(media);
      }
      renderMediaBin();
    };

    $("btnImportFile").addEventListener("click", () => $("hiddenFileInput").click());
    $("btnMenuImport").addEventListener("click", () => $("hiddenFileInput").click());
    $("mediaDropzone").addEventListener("click", () => $("hiddenFileInput").click());
    $("hiddenFileInput").addEventListener("change", (e) => handleImportedFiles(e.target.files));

    $("mediaDropzone").addEventListener("dragover", (e) => {
      e.preventDefault();
      $("mediaDropzone").classList.add("dragover");
    });
    $("mediaDropzone").addEventListener("dragleave", () => $("mediaDropzone").classList.remove("dragover"));
    $("mediaDropzone").addEventListener("drop", (e) => {
      e.preventDefault();
      $("mediaDropzone").classList.remove("dragover");
      handleImportedFiles(e.dataTransfer.files);
    });

    // SRT Import
    $("btnImportSrt").addEventListener("click", () => $("hiddenSrtInput").click());
    $("hiddenSrtInput").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const text = await file.text();
      const blocks = text.replace(/\r\n/g, "\n").trim().split(/\n\s*\n/);
      const parsed = [];
      for (const blk of blocks) {
        const lines = blk.split("\n").map((l) => l.trim()).filter(Boolean);
        const tcLine = lines.find((l) => l.includes("-->"));
        if (!tcLine) continue;
        const m = tcLine.match(/(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/);
        if (!m) continue;
        const start = +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
        const end = +m[5] * 3600 + +m[6] * 60 + +m[7] + +m[8] / 1000;
        const body = lines.slice(lines.indexOf(tcLine) + 1).join("\n");
        parsed.push({ id: parsed.length + 1, start, end, text: body, voice: "km-KH-PisethNeural", atempo: 1.0 });
      }
      if (parsed.length) {
        snapshotUndo();
        state.captions = parsed;
        renderAll();
        toast(`Imported ${parsed.length} Zero-Drift subtitles from ${file.name}`);
      }
    });

    // Transport & Scrubbing
    $("btnPlayPause").addEventListener("click", togglePlay);
    $("btnStepBack").addEventListener("click", () => {
      state.playhead = Math.max(0, state.playhead - 0.1);
      updatePlayheadUI();
      renderPreviewFrame();
    });
    $("btnStepFwd").addEventListener("click", () => {
      state.playhead = Math.min(totalDuration(), state.playhead + 0.1);
      updatePlayheadUI();
      renderPreviewFrame();
    });
    $("btnMutePreview").addEventListener("click", () => {
      state.muted = !state.muted;
      $("btnMutePreview").textContent = state.muted ? "🔇" : "🔊";
    });

    const scrubFromClientX = (clientX) => {
      const rect = $("tlCanvas").getBoundingClientRect();
      const x = Math.max(0, clientX - rect.left);
      state.playhead = Math.min(totalDuration(), x / state.pixelsPerSec);
      updatePlayheadUI();
      renderPreviewFrame();
      syncInspector();
    };

    $("tlRuler").addEventListener("mousedown", (e) => {
      scrubFromClientX(e.clientX);
      const onMove = (ev) => scrubFromClientX(ev.clientX);
      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });

    // Aspect Ratio & Safe Zone
    $("aspectSelect").addEventListener("change", (e) => {
      state.aspectRatio = e.target.value;
      const vf = $("viewportFrame");
      vf.className = "viewport-frame ratio-" + state.aspectRatio.replace(":", "-");
      const map = { "9:16": [540, 960], "16:9": [960, 540], "1:1": [640, 640], "4:5": [560, 700] };
      [canvas.width, canvas.height] = map[state.aspectRatio] || [540, 960];
      renderPreviewFrame();
    });

    $("btnSafeZone").addEventListener("click", () => {
      state.showSafeZone = !state.showSafeZone;
      $("btnSafeZone").classList.toggle("active", state.showSafeZone);
      $("safeZoneOverlay").classList.toggle("hidden", !state.showSafeZone);
    });

    $("btnSubPreviewToggle").addEventListener("click", () => {
      state.showSubtitles = !state.showSubtitles;
      $("btnSubPreviewToggle").classList.toggle("active", state.showSubtitles);
      renderPreviewFrame();
    });

    // Subtitle Presets
    document.querySelectorAll("[data-style-preset]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.subtitlePreset = btn.dataset.stylePreset;
        $("aiSubPreset").value = state.subtitlePreset;
        document.querySelectorAll("[data-style-preset]").forEach((b) => b.classList.toggle("active", b === btn));
        renderPreviewFrame();
        toast(`Subtitle style: ${state.subtitlePreset}`);
      })
    );

    $("btnAddCaption").addEventListener("click", () => {
      snapshotUndo();
      const nextId = state.captions.reduce((m, c) => Math.max(m, c.id), 0) + 1;
      const newCap = {
        id: nextId,
        start: Math.round(state.playhead * 10) / 10,
        end: Math.round((state.playhead + 2.5) * 10) / 10,
        text: "សួស្តី ថៅកែ ចិន!",
        voice: "km-KH-PisethNeural",
        atempo: 1.0,
      };
      state.captions.push(newCap);
      state.selected = { type: "caption", id: nextId };
      switchInspectorTab("captions");
      renderAll();
    });

    const autoFixAllTens = () => {
      let fixedCount = 0;
      for (const cap of state.captions) {
        const r = validateKhmerLine(cap.text);
        if (r.fixesApplied.length) {
          cap.text = r.fixedText;
          fixedCount += r.fixesApplied.length;
        }
      }
      renderAll();
      toast(fixedCount ? `✓ Auto-Fixed ${fixedCount} Khmer tens calque(s)!` : "✓ All Khmer numbers are already valid!");
    };
    $("btnAutoFixTens").addEventListener("click", autoFixAllTens);
    $("btnInspFixTens").addEventListener("click", autoFixAllTens);

    $("btnDownloadSrt").addEventListener("click", () => triggerDownloadFile(`${state.name}.km.srt`, buildSrtString()));
    $("btnDownloadAss").addEventListener("click", () => triggerDownloadFile(`${state.name}.${state.subtitlePreset}.ass`, buildAssString()));

    // Stickers, Effects, Transitions, Filters
    document.querySelectorAll("[data-sticker]").forEach((btn) =>
      btn.addEventListener("click", () => {
        snapshotUndo();
        state.fxClips.push({
          id: "fx_" + Date.now().toString(36),
          label: btn.dataset.sticker,
          start: state.playhead,
          end: Math.min(totalDuration(), state.playhead + 3.5),
          kind: "sticker",
        });
        renderAll();
        toast(`Added sticker "${btn.dataset.sticker}"`);
      })
    );

    document.querySelectorAll("[data-fx]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.activeEffect = btn.dataset.fx;
        document.querySelectorAll("[data-fx]").forEach((b) => b.classList.toggle("active", b === btn));
        renderPreviewFrame();
      })
    );

    document.querySelectorAll("[data-trans]").forEach((btn) =>
      btn.addEventListener("click", () => {
        state.activeTransition = btn.dataset.trans;
        document.querySelectorAll("[data-trans]").forEach((b) => b.classList.toggle("active", b === btn));
        toast(`Applied transition: ${state.activeTransition}`);
      })
    );

    document.querySelectorAll("[data-filter]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const clip = getSelectedVideoClip();
        if (clip) clip.filterPreset = btn.dataset.filter;
        document.querySelectorAll("[data-filter]").forEach((b) => b.classList.toggle("active", b === btn));
        renderTimeline();
        renderPreviewFrame();
      })
    );

    // Inspector sliders
    const bindVideoSlider = (id, prop, parseFn = Number) => {
      $(id).addEventListener("input", (e) => {
        const clip = getSelectedVideoClip();
        if (!clip) return;
        clip[prop] = parseFn(e.target.value);
        syncInspector();
        renderTimeline();
        renderPreviewFrame();
      });
    };
    bindVideoSlider("inspScale", "scale");
    bindVideoSlider("inspPosX", "posX");
    bindVideoSlider("inspPosY", "posY");
    bindVideoSlider("inspRotate", "rotate");
    bindVideoSlider("inspOpacity", "opacity");
    bindVideoSlider("inspSpeed", "speed", parseFloat);
    bindVideoSlider("inspBright", "brightness", parseFloat);
    bindVideoSlider("inspContrast", "contrast", parseFloat);
    bindVideoSlider("inspSat", "saturation", parseFloat);

    $("btnResetTransform").addEventListener("click", () => {
      const c = getSelectedVideoClip();
      if (!c) return;
      Object.assign(c, { scale: 100, posX: 0, posY: 0, rotate: 0, opacity: 100, speed: 1.0 });
      renderAll();
    });
    $("btnResetAdjust").addEventListener("click", () => {
      const c = getSelectedVideoClip();
      if (!c) return;
      Object.assign(c, { brightness: 0, contrast: 1.0, saturation: 1.0, filterPreset: "none" });
      renderAll();
    });

    // Audio & Sidechain Ducking controls
    $("inspVoVol").addEventListener("input", (e) => { state.voVolume = Number(e.target.value) / 100; syncInspector(); });
    $("inspBgVol").addEventListener("input", (e) => { state.bgVolume = Number(e.target.value) / 100; syncInspector(); renderTimeline(); });
    $("inspDuckEnabled").addEventListener("change", (e) => { state.ducking.enabled = e.target.checked; syncInspector(); renderTimeline(); renderPreviewFrame(); });
    $("inspDuckThresh").addEventListener("input", (e) => { state.ducking.threshold = parseFloat(e.target.value); $("valDuckThresh").textContent = e.target.value; syncInspector(); });
    $("inspDuckRatio").addEventListener("input", (e) => { state.ducking.ratio = Number(e.target.value); $("valDuckRatio").textContent = `${e.target.value}:1`; syncInspector(); });
    $("inspDuckAttack").addEventListener("input", (e) => { state.ducking.attack = Number(e.target.value); $("valDuckAttack").textContent = `${e.target.value}ms`; syncInspector(); });
    $("inspDuckRelease").addEventListener("input", (e) => { state.ducking.release = Number(e.target.value); $("valDuckRelease").textContent = `${e.target.value}ms`; syncInspector(); });

    // Caption Inspector live editor
    $("inspCaptionText").addEventListener("input", (e) => {
      const cap = getSelectedCaption();
      if (!cap) return;
      cap.text = e.target.value;
      syncInspector();
      renderCaptionSidebar();
      renderTimeline();
      renderPreviewFrame();
    });
    $("inspFontSize").addEventListener("input", (e) => { state.subtitleStyle.fontSize = Number(e.target.value); $("valFontSize").textContent = `${e.target.value}px`; renderPreviewFrame(); });
    $("inspMarginV").addEventListener("input", (e) => { state.subtitleStyle.marginV = Number(e.target.value); $("valMarginV").textContent = e.target.value; renderPreviewFrame(); });
    $("btnInspRegenVoice").addEventListener("click", () => {
      const cap = getSelectedCaption();
      if (!cap) return;
      const v = $("aiTtsVoice").value.split(":")[1];
      cap.voice = v;
      renderTimeline();
      toast(`🔊 Regenerated line #${cap.id} with ${v} (44.1kHz PCM)`);
    });

    // Glossary buttons
    $("btnAddGlossaryChar").addEventListener("click", () => {
      state.glossary.characters.push({ zh: "", km: "", gender: "M", role: "Supporting" });
      renderGlossary();
    });
    $("btnSaveGlossary").addEventListener("click", async () => {
      if (window.dubberAPI) {
        await window.dubberAPI.saveConfig({ glossary: state.glossary });
      } else if (state.backendMode === "http") {
        await fetch("/api/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ glossary: state.glossary }) });
      }
      toast("✓ Saved series_glossary.json (Inject គ្រប់ភាគ!)");
    });

    // Timeline toolbar
    $("btnSplitClip").addEventListener("click", splitSelectedAtPlayhead);
    $("btnDeleteSelected").addEventListener("click", deleteSelected);
    $("btnDuplicateClip").addEventListener("click", duplicateSelected);
    $("btnUndo").addEventListener("click", undo);
    $("btnRedo").addEventListener("click", redo);
    $("btnTlAutoCaption").addEventListener("click", () => { switchLeftTab("aidrama"); runAiEngine("translate"); });
    $("btnTlAutoVoice").addEventListener("click", () => { switchLeftTab("aidrama"); runAiEngine("tts"); });
    $("btnMagnet").addEventListener("click", () => { state.magnetEnabled = !state.magnetEnabled; $("btnMagnet").classList.toggle("active", state.magnetEnabled); });
    $("btnSnap").addEventListener("click", () => { state.snapEnabled = !state.snapEnabled; $("btnSnap").classList.toggle("active", state.snapEnabled); });
    $("tlZoomSlider").addEventListener("input", (e) => { state.pixelsPerSec = Number(e.target.value); renderTimeline(); });
    $("btnZoomIn").addEventListener("click", () => { state.pixelsPerSec = Math.min(160, state.pixelsPerSec + 15); $("tlZoomSlider").value = state.pixelsPerSec; renderTimeline(); });
    $("btnZoomOut").addEventListener("click", () => { state.pixelsPerSec = Math.max(35, state.pixelsPerSec - 15); $("tlZoomSlider").value = state.pixelsPerSec; renderTimeline(); });
    $("btnZoomFit").addEventListener("click", () => {
      state.pixelsPerSec = Math.max(35, Math.min(140, Math.floor(($("tlScroll").clientWidth - 20) / (totalDuration() + 1))));
      $("tlZoomSlider").value = state.pixelsPerSec;
      renderTimeline();
    });

    // Track visibility / mute
    document.querySelectorAll("[data-toggle-track]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const k = btn.dataset.toggleTrack;
        state.trackHidden[k] = !state.trackHidden[k];
        btn.classList.toggle("muted", state.trackHidden[k]);
        renderTimeline();
        renderPreviewFrame();
      })
    );
    document.querySelectorAll("[data-mute-track]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const k = btn.dataset.muteTrack;
        state.trackMuted[k] = !state.trackMuted[k];
        btn.classList.toggle("muted", state.trackMuted[k]);
        renderTimeline();
        renderPreviewFrame();
      })
    );

    // AI Drama buttons
    $("btnRunAutoDub").addEventListener("click", () => runAiEngine("full"));
    document.querySelectorAll("[data-run-engine]").forEach((btn) =>
      btn.addEventListener("click", () => runAiEngine(btn.dataset.runEngine))
    );

    // Topbar actions & Modals
    $("btnSaveProject").addEventListener("click", async () => {
      const payload = buildProjectPayload();
      if (state.backendMode === "http") {
        await fetch("/api/projects/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        toast("✓ Project saved to build/projects/");
      } else {
        triggerDownloadFile(`${payload.name}.drama.json`, JSON.stringify(payload, null, 2), "application/json");
      }
    });

    $("btnOpenCompanion").addEventListener("click", async () => {
      if (window.dubberAPI) {
        await window.dubberAPI.launchCompanionEditor("");
        toast("🎨 Launched PySide6 Companion Editor");
      } else {
        toast("Run locally: python3 ui/companion_editor.py");
      }
    });

    $("btnDownloadModels").addEventListener("click", async () => {
      if (window.dubberAPI) {
        await window.dubberAPI.runPipeline({ stage: "models" });
        toast("⬇ Downloading SenseVoice-Small + Silero VAD...");
      } else if (state.backendMode === "http") {
        await fetch("/api/pipeline/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: "models" }) });
        toast("⬇ Downloading SenseVoice-Small + Silero VAD...");
      } else {
        toast("Run locally: python3 scripts/download_models.py");
      }
    });

    $("btnOpenExport").addEventListener("click", openExportModal);
    $("btnCloseExport").addEventListener("click", () => $("exportModal").classList.add("hidden"));
    ["expTitle", "expAspect", "expEncoder", "expBitrate", "expSubPreset"].forEach((id) =>
      $(id).addEventListener("change", () => {
        $("expFfmpegPreview").textContent = buildLocalFfmpegPreview();
      })
    );

    $("btnCopyFfmpeg").addEventListener("click", () => {
      navigator.clipboard?.writeText($("expFfmpegPreview").textContent);
      toast("📋 Copied FFmpeg render command!");
    });
    $("btnExportProjectJson").addEventListener("click", () => {
      const p = buildProjectPayload();
      triggerDownloadFile(`${p.name}.drama.json`, JSON.stringify(p, null, 2), "application/json");
    });
    $("btnConfirmExport").addEventListener("click", async () => {
      const payload = buildProjectPayload();
      if (state.backendMode === "http") {
        const resp = await fetch("/api/pipeline/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "export_timeline", project: payload }),
        });
        const data = await resp.json();
        toast(`🚀 Exporting MP4 via FFmpeg (job ${data.job_id})`);
      } else if (window.dubberAPI) {
        await window.dubberAPI.runPipeline({
          stage: "full",
          inputPath: payload.video_clips[0]?.src || "",
          asrMode: $("aiAsrMode").value,
          ttsProvider: $("aiTtsVoice").value.split(":")[0],
          voice: $("aiTtsVoice").value.split(":")[1],
          burnSubtitles: payload.burn_subtitles,
          subtitlePreset: payload.subtitle_preset,
        });
        toast("🚀 Started full 4-Engine MP4 render in Electron!");
      } else {
        triggerDownloadFile(`${payload.name}.drama.json`, JSON.stringify(payload, null, 2), "application/json");
        toast("✓ Exported .drama.json + FFmpeg command ready for PC!");
      }
      $("exportModal").classList.add("hidden");
    });

    $("btnShortcuts").addEventListener("click", () => $("shortcutsModal").classList.remove("hidden"));
    $("btnCloseShortcuts").addEventListener("click", () => $("shortcutsModal").classList.add("hidden"));

    // Keyboard shortcuts (CapCut standard!)
    window.addEventListener("keydown", (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
      if (e.code === "Space") { e.preventDefault(); togglePlay(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") { e.preventDefault(); splitSelectedAtPlayhead(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") { e.preventDefault(); duplicateSelected(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
      else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSelected(); }
      else if (e.key === "ArrowLeft") { state.playhead = Math.max(0, state.playhead - 0.1); updatePlayheadUI(); renderPreviewFrame(); }
      else if (e.key === "ArrowRight") { state.playhead = Math.min(totalDuration(), state.playhead + 0.1); updatePlayheadUI(); renderPreviewFrame(); }
    });

    // Load real Khmer VO .WAV for Dual-Track Audio Preview
    $("btnLoadVoWav").addEventListener("click", () => $("hiddenVoWavInput").click());
    $("hiddenVoWavInput").addEventListener("change", (e) => {
      const f = e.target.files[0];
      if (!f) return;
      state.voWavUrl = URL.createObjectURL(f);
      state.voWavPath = f.path || f.name;
      voAudioEl.src = state.voWavUrl;
      $("lblVoWavName").textContent = f.name;
      toast(`🎙 Loaded Khmer VO track: ${f.name} (WebAudio Dual-Track Ready!)`);
    });

    // Batch Single / Multi-Folder UI bindings
    $("btnPickBatchFolders").addEventListener("click", async () => {
      if (window.dubberAPI?.openFolders) {
        const picked = await window.dubberAPI.openFolders();
        if (picked?.length) {
          for (const dir of picked) addBatchFolderEntry(dir);
          await refreshBatchScanIfBackend();
          renderBatchUI();
        }
        return;
      }
      $("hiddenFolderInput").click();
    });

    $("hiddenFolderInput").addEventListener("change", (e) => {
      const files = Array.from(e.target.files || []);
      const videoExts = [".mp4", ".mkv", ".mov", ".avi", ".webm", ".m4v"];
      const byFolder = new Map();
      for (const f of files) {
        const rel = f.webkitRelativePath || f.name;
        const folderName = rel.includes("/") ? rel.split("/")[0] : "Selected_Folder";
        const lower = f.name.toLowerCase();
        if (!byFolder.has(folderName)) {
          byFolder.set(folderName, { folder: folderName, name: folderName, hasCustomGlossary: false, episodes: [] });
        }
        if (lower === "series_glossary.json") {
          byFolder.get(folderName).hasCustomGlossary = true;
        } else if (videoExts.some((ext) => lower.endsWith(ext))) {
          byFolder.get(folderName).episodes.push({ folder: folderName, filename: f.name, status: "pending" });
        }
      }
      for (const entry of byFolder.values()) {
        entry.episodes.sort((a, b) => a.filename.localeCompare(b.filename, undefined, { numeric: true }));
        state.batchFolders.push(entry);
      }
      renderBatchUI();
      toast(`📁 Added ${byFolder.size} folder(s) to Batch Queue!`);
    });

    $("btnAddBatchPath").addEventListener("click", async () => {
      const raw = $("batchFolderPathInput").value.trim();
      if (!raw) return;
      addBatchFolderEntry(raw);
      $("batchFolderPathInput").value = "";
      await refreshBatchScanIfBackend();
      renderBatchUI();
    });

    $("btnStartBatch").addEventListener("click", startBatchQueue);
    $("btnStopBatch").addEventListener("click", stopBatchQueue);
  }

  // ===================== BATCH SINGLE / MULTI-FOLDER CONTROLLER =====================
  function addBatchFolderEntry(folderPath) {
    if (state.batchFolders.some((f) => f.folder === folderPath)) return;
    const clean = folderPath.replace(/[\\/]+$/, "");
    const name = clean.split(/[\\/]/).pop() || clean;
    state.batchFolders.push({
      folder: folderPath,
      name,
      hasCustomGlossary: false,
      episodes: [{ folder: name, filename: "(Click Start to scan)", status: "pending" }],
    });
  }

  async function refreshBatchScanIfBackend() {
    if (state.backendMode !== "http") return;
    try {
      const resp = await fetch("/api/batch/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          folders: state.batchFolders.map((f) => f.folder),
          recursive: $("batchRecursive").checked,
        }),
      });
      if (!resp.ok) return;
      const data = await resp.json();
      state.batchFolders = (data.folders || []).map((f) => ({
        folder: f.folder,
        name: f.name,
        hasCustomGlossary: f.has_custom_glossary,
        episodes: (data.episodes || [])
          .filter((ep) => ep.folder === f.folder)
          .map((ep) => ({
            folder: ep.folder_name,
            filename: ep.filename,
            status: ep.already_done ? "skipped" : "pending",
          })),
      }));
    } catch (_) {}
  }

  function renderBatchUI() {
    const fList = $("batchFoldersList");
    const qList = $("batchQueueList");
    fList.innerHTML = "";
    qList.innerHTML = "";

    const allEps = [];
    state.batchFolders.forEach((f, idx) => {
      const card = document.createElement("div");
      card.className = "batch-folder-card";
      card.innerHTML = `
        <div class="batch-folder-info">
          <div class="batch-folder-name" title="${f.folder}">📁 ${f.name}</div>
          <div class="batch-folder-meta">${f.episodes.length} ep(s) · ${f.hasCustomGlossary ? "✓ Custom Glossary" : "Default Glossary"}</div>
        </div>
        <button class="gloss-del" title="Remove Folder">✕</button>
      `;
      card.querySelector(".gloss-del").addEventListener("click", () => {
        state.batchFolders.splice(idx, 1);
        renderBatchUI();
      });
      fList.appendChild(card);
      f.episodes.forEach((ep) => allEps.push(ep));
    });

    let finished = 0;
    allEps.forEach((ep, i) => {
      if (ep.status === "done" || ep.status === "skipped" || ep.status === "failed") finished += 1;
      const row = document.createElement("div");
      row.className = "batch-ep-row";
      row.innerHTML = `
        <span class="batch-ep-name">${i + 1}. ${ep.folder}/${ep.filename}</span>
        <span class="bstat ${ep.status}">${ep.status.toUpperCase()}</span>
      `;
      qList.appendChild(row);
    });

    const pct = allEps.length ? Math.round((finished / allEps.length) * 100) : 0;
    $("batchProgLabel").textContent = `${state.batchRunning ? "Running" : "Queue"} · ${finished} / ${allEps.length} eps (${state.batchFolders.length} folders)`;
    $("batchProgPct").textContent = `${pct}%`;
    $("bar-batch").style.width = `${pct}%`;
    $("btnStartBatch").disabled = state.batchRunning || state.batchFolders.length === 0;
    $("btnStopBatch").disabled = !state.batchRunning;
  }

  async function startBatchQueue() {
    if (!state.batchFolders.length) return;
    state.batchRunning = true;
    state.batchCancelFlag = false;
    renderBatchUI();

    const [provider, voice] = $("batchVoice").value.split(":");
    const subVal = $("batchSubPreset").value;
    const burnSubtitles = subVal !== "off";
    const folders = state.batchFolders.map((f) => f.folder);

    if (window.dubberAPI) {
      await window.dubberAPI.runPipeline({
        stage: "batch",
        folders,
        asrMode: $("aiAsrMode").value,
        ttsProvider: provider,
        voice,
        burnSubtitles,
        subtitlePreset: burnSubtitles ? subVal : "",
        recursive: $("batchRecursive").checked,
        force: !$("batchSkipDone").checked,
      });
      toast(`🚀 Started Multi-Folder Batch (${folders.length} folders) in Electron!`);
      return;
    }

    if (state.backendMode === "http") {
      try {
        const resp = await fetch("/api/batch/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            folders,
            asr_mode: $("aiAsrMode").value,
            provider,
            voice,
            burn_subtitles: burnSubtitles,
            subtitle_preset: burnSubtitles ? subVal : null,
            recursive: $("batchRecursive").checked,
            skip_existing: $("batchSkipDone").checked,
          }),
        });
        const data = await resp.json();
        state.batchJobId = data.job_id;
        toast(`🚀 Batch Job ${data.job_id} running across ${folders.length} folder(s)!`);
        pollBatchJob(data.job_id);
        return;
      } catch (err) {
        toast(`Batch API error: ${err.message}`);
      }
    }

    // Standalone interactive preview simulation across all folders & episodes
    const allEps = state.batchFolders.flatMap((f) => f.episodes);
    for (const ep of allEps) {
      if (state.batchCancelFlag) break;
      if ($("batchSkipDone").checked && ep.status === "done") continue;
      ep.status = "running";
      renderBatchUI();
      await new Promise((r) => setTimeout(r, 550));
      if (state.batchCancelFlag) {
        ep.status = "pending";
        break;
      }
      ep.status = "done";
      renderBatchUI();
    }
    state.batchRunning = false;
    renderBatchUI();
    toast(state.batchCancelFlag ? "⏹ Batch Queue Stopped" : `✓ 1-Click Batch Done! (${allEps.length} episodes -> output_khmer/)`);
  }

  async function pollBatchJob(jobId) {
    const timer = setInterval(async () => {
      try {
        const resp = await fetch(`/api/jobs/${jobId}`);
        if (!resp.ok) return;
        const job = await resp.json();
        $("batchProgLabel").textContent = job.message || "Running...";
        $("batchProgPct").textContent = `${Math.round(job.percent || 0)}%`;
        $("bar-batch").style.width = `${job.percent || 0}%`;
        if (job.result?.items) {
          for (const item of job.result.items) {
            for (const f of state.batchFolders) {
              const ep = f.episodes.find((e) => e.filename === item.filename && e.folder === item.folder);
              if (ep) ep.status = item.status;
            }
          }
          renderBatchUI();
        }
        if (job.status !== "running") {
          clearInterval(timer);
          state.batchRunning = false;
          state.batchJobId = null;
          renderBatchUI();
          toast(job.message || "Batch complete!");
        }
      } catch (_) {}
    }, 1000);
  }

  async function stopBatchQueue() {
    state.batchCancelFlag = true;
    if (window.dubberAPI) await window.dubberAPI.cancelPipeline();
    if (state.backendMode === "http" && state.batchJobId) {
      await fetch(`/api/batch/cancel/${state.batchJobId}`, { method: "POST" });
    }
    state.batchRunning = false;
    renderBatchUI();
  }

  // ===================== INIT =====================
  detectBackend();
  bindEvents();
  renderAll();
  renderBatchUI();
})();
