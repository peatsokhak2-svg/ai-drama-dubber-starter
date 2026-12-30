"""Unit tests for AI Drama Dubber Starter pipeline engines."""

from __future__ import annotations

import importlib
import tempfile
import unittest
from pathlib import Path

from pipeline.edge_tts_pipeline import (
    TTSLineJob,
    TTSManifest,
    build_atempo_filter_chain,
    compute_atempo_factor,
    resolve_voice_name,
)
from pipeline.khmer_gate import auto_fix_khmer_tens, clean_llm_json_text, validate_khmer_line
from pipeline.srt_utils import parse_srt, rebuild_srt_zero_drift, seconds_to_timecode, timecode_to_seconds
from pipeline.subtitle_styler import (
    SUBTITLE_PRESETS,
    build_ass_content,
    hex_to_ass_color,
    resolve_subtitle_style,
    seconds_to_ass_time,
    srt_to_styled_ass,
)
from scripts.download_models import (
    SENSEVOICE_ARCHIVE_URL,
    SILERO_VAD_URL,
    get_models_status,
    is_sensevoice_installed,
)

mod_render = importlib.import_module("pipeline.04_render")


class TestSRTZeroDrift(unittest.TestCase):
    def test_timecode_roundtrip(self) -> None:
        tc = "01:02:03,456"
        self.assertAlmostEqual(timecode_to_seconds(tc), 3723.456, places=3)
        self.assertEqual(seconds_to_timecode(3723.456), tc)

    def test_zero_drift_rebuild_ignores_missing_tc_in_ai_output(self) -> None:
        srt = "1\n00:00:00,500 --> 00:00:02,250\n你好\n\n2\n00:00:03,000 --> 00:00:05,100\n谢谢\n"
        items, tc_map = parse_srt(srt)
        self.assertEqual(len(items), 2)
        rebuilt = rebuild_srt_zero_drift(
            [{"id": 1, "text": "សួស្តី"}, {"id": 2, "text": "អរគុណ"}],
            tc_map,
        )
        _, tc_map_after = parse_srt(rebuilt)
        self.assertEqual(tc_map, tc_map_after)


class TestKhmerValidationGate(unittest.TestCase):
    def test_tens_calque_all_cases_and_longest_first(self) -> None:
        cases = {
            "បីសិបលាន": "សាមសិបលាន",
            "បួនសិប": "សែសិប",
            "ប្រាំសិប": "ហាសិប",
            "ប្រាំមួយសិប": "ហុកសិប",
            "ប្រាំពីរសិប": "ចិតសិប",
            "ប្រាំបីសិប": "ប៉ែតសិប",
            "ប្រាំបួនសិប": "កៅសិប",
            "ពីរសិប": "ម្ភៃ",
            "មួយសិប": "ដប់",
        }
        for wrong, expected in cases.items():
            fixed, fixes = auto_fix_khmer_tens(wrong)
            self.assertEqual(fixed, expected, f"Failed for {wrong}")
            self.assertTrue(len(fixes) >= 1)

    def test_4_layer_gate(self) -> None:
        self.assertTrue(validate_khmer_line("សួស្តី ថៅកែ ចិន").valid)
        self.assertFalse(validate_khmer_line("English only").valid)
        self.assertFalse(validate_khmer_line("សួស្តី ครับ").valid)
        self.assertFalse(validate_khmer_line("សួស្តី 老板").valid)

    def test_clean_llm_json_thought_and_trailing_comma(self) -> None:
        raw = "<thought>internal</thought>\n```json\n[{\"id\": 1, \"text\": \"សួស្តី\",},]\n```"
        cleaned = clean_llm_json_text(raw)
        self.assertEqual(cleaned, '[{"id": 1, "text": "សួស្តី"}]')


class TestEdgeTTSAndRender(unittest.TestCase):
    def test_voice_resolution_and_atempo(self) -> None:
        self.assertEqual(resolve_voice_name("Piseth"), "km-KH-PisethNeural")
        self.assertEqual(resolve_voice_name("Sreymom"), "km-KH-SreymomNeural")
        self.assertEqual(compute_atempo_factor(3.10, 2.50), 1.24)
        self.assertEqual(compute_atempo_factor(6.00, 2.50), 1.6)
        self.assertEqual(build_atempo_filter_chain(1.24), "atempo=1.2400")
        self.assertEqual(build_atempo_filter_chain(1.0), "anull")

    def test_manifest_atomic_resume(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            wav_file = tmp_dir / "line_0001.wav"
            wav_file.write_bytes(b"RIFF" + b"\x00" * 64)
            manifest = TTSManifest(tmp_dir / "tts_manifest.json")
            job = TTSLineJob(id=1, text="សួស្តី", start_sec=0.0, end_sec=2.0, voice="km-KH-PisethNeural")
            manifest.record(1, {"status": "done", "cache_key": job.cache_key, "wav_path": str(wav_file)})

            reloaded = TTSManifest(tmp_dir / "tts_manifest.json")
            self.assertEqual(reloaded.is_completed(1, job.cache_key), wav_file)

    def test_render_filter_graph(self) -> None:
        fc = mod_render.build_filter_complex(
            {
                "output_width": 1080,
                "output_height": 1920,
                "bg_volume": 0.18,
                "vo_volume": 1.0,
                "ducking": {"threshold": 0.03, "ratio": 8, "attack": 20, "release": 250},
            }
        )
        self.assertIn("scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1", fc)
        self.assertIn("volume=0.18", fc)
        self.assertIn("sidechaincompress=threshold=0.03:ratio=8:attack=20:release=250", fc)


class TestSubtitleStylerAndDownloader(unittest.TestCase):
    def test_hex_to_ass_color_and_timestamps(self) -> None:
        self.assertEqual(hex_to_ass_color("#FFFFFF", opacity=1.0), "&H00FFFFFF")
        self.assertEqual(hex_to_ass_color("#FBBF24", opacity=1.0), "&H0024BFFB")
        self.assertEqual(seconds_to_ass_time(61.25), "0:01:01.25")

    def test_ass_presets_and_burn_in_filter(self) -> None:
        self.assertTrue({"m4u_drama", "neon_amber", "tiktok_box", "cinema_clean"}.issubset(SUBTITLE_PRESETS.keys()))
        srt_text = "1\n00:00:01,000 --> 00:00:03,500\nថៅកែ កិច្ចសន្យានេះតម្លៃសាមសិបលាន!\n"
        items, _ = parse_srt(srt_text)
        style = resolve_subtitle_style("tiktok_box")
        ass_str = build_ass_content(items, style)
        self.assertIn("PlayResX: 1080", ass_str)
        self.assertIn("PlayResY: 1920", ass_str)
        self.assertIn("BorderStyle", ass_str)
        self.assertIn("Dialogue: 0,0:00:01.00,0:00:03.50,Default,,0,0,0,,ថៅកែ កិច្ចសន្យានេះតម្លៃសាមសិបលាន!", ass_str)

        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            srt_file = tmp_dir / "ep01.km.srt"
            srt_file.write_text(srt_text, encoding="utf-8")
            ass_file = srt_to_styled_ass(srt_file, preset="neon_amber")
            self.assertTrue(ass_file.exists())

            fc = mod_render.build_filter_complex(
                {"output_width": 1080, "output_height": 1920, "burn_subtitles": True},
                subtitle_path=ass_file,
            )
            self.assertIn("setsar=1,ass='", fc)

    def test_model_downloader_status_and_urls(self) -> None:
        self.assertIn("sherpa-onnx-sense-voice", SENSEVOICE_ARCHIVE_URL)
        self.assertTrue(SILERO_VAD_URL.endswith("silero_vad.onnx"))
        status = get_models_status()
        self.assertIn("sensevoice_installed", status)
        self.assertIn("silero_vad_installed", status)
        with tempfile.TemporaryDirectory() as tmp:
            d = Path(tmp)
            self.assertFalse(is_sensevoice_installed(d))
            (d / "tokens.txt").write_text("a 0\n", encoding="utf-8")
            (d / "model.int8.onnx").write_bytes(b"onnx")
            self.assertTrue(is_sensevoice_installed(d))


class TestCapCutStudioIntegration(unittest.TestCase):
    def test_multi_clip_timeline_ffmpeg_export_cmd(self) -> None:
        from pipeline.studio_exporter import TimelineProject, build_timeline_ffmpeg_command, write_project_ass

        proj = TimelineProject.from_dict(
            {
                "name": "Ep01_CapCut_AI",
                "aspect_ratio": "9:16",
                "fps": 30,
                "video_clips": [
                    {"id": "v1", "src": "scene1.mp4", "trim_start": 0.0, "trim_end": 4.0, "timeline_start": 0.0, "speed": 1.0, "filter_preset": "teal_orange"},
                    {"id": "v2", "src": "scene2.mp4", "trim_start": 1.0, "trim_end": 5.0, "timeline_start": 4.0, "speed": 1.25, "brightness": 0.05},
                ],
                "vo_wav": "build/ep01_vo_44k1.wav",
                "captions": [
                    {"id": 1, "start": 0.5, "end": 3.2, "text": "ថៅកែ កិច្ចសន្យានេះតម្លៃសាមសិបលាន!"},
                ],
                "burn_subtitles": True,
                "subtitle_preset": "m4u_drama",
                "bg_volume": 0.18,
                "vo_volume": 1.0,
                "ducking_enabled": True,
                "encoder": "libx264",
            }
        )
        with tempfile.TemporaryDirectory() as tmp:
            ass_file = write_project_ass(proj, Path(tmp) / "ep01.ass")
            self.assertIsNotNone(ass_file)
            assert ass_file is not None
            self.assertTrue(ass_file.exists())

            cmd = build_timeline_ffmpeg_command(proj, Path(tmp) / "out.mp4", ass_path=ass_file)
            cmd_str = " ".join(cmd)
            self.assertIn("concat=n=2:v=1:a=1", cmd_str)
            self.assertIn("scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1", cmd_str)
            self.assertIn("sidechaincompress=threshold=0.03:ratio=8:attack=20:release=250", cmd_str)
            self.assertIn("ass='", cmd_str)
            self.assertIn("-colorspace bt709", cmd_str)
            self.assertIn("+faststart", cmd_str)

    def test_studio_api_endpoints_live(self) -> None:
        import json
        import threading
        import urllib.request
        from server.studio_api import start_server

        srv = start_server("127.0.0.1", 0)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/bootstrap", timeout=5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                self.assertIn("config", data)
                self.assertIn("glossary", data)
                self.assertIn("m4u_drama", data["subtitle_presets"])

            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/khmer-gate/validate",
                data=json.dumps({"lines": [{"id": 1, "text": "បីសិបលាន"}]}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                res = json.loads(resp.read().decode("utf-8"))
                self.assertTrue(res["results"][0]["valid"])
                self.assertEqual(res["results"][0]["fixed_text"], "សាមសិបលាន")
        finally:
            srv.shutdown()
            srv.server_close()


class TestBatchMultiFolderRunner(unittest.TestCase):
    def test_scan_natural_sort_and_per_folder_glossary(self) -> None:
        from pipeline.batch_runner import run_batch_folders, scan_folders

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            f_a = root / "Drama_A"
            f_b = root / "Drama_B"
            f_a.mkdir()
            f_b.mkdir()

            # Out-of-order numeric episode names to verify natural sort (ep1, ep2, ep10)
            for name in ("ep10.mp4", "ep2.mp4", "ep1.mp4"):
                (f_a / name).write_bytes(b"fake-video-a")
            (f_a / "series_glossary.json").write_text('{"characters": []}', encoding="utf-8")

            (f_b / "part1.mkv").write_bytes(b"fake-video-b")
            # Pre-create an already completed episode in Drama_B/output_khmer to verify auto-skip
            out_b = f_b / "output_khmer"
            out_b.mkdir()
            (out_b / "part1_khmer_9x16.mp4").write_bytes(b"0" * 2048)

            scan = scan_folders([f_a, f_b])
            self.assertEqual(scan["total_folders"], 2)
            self.assertEqual(scan["total_episodes"], 4)
            self.assertEqual(scan["already_done"], 1)

            a_names = [ep["filename"] for ep in scan["episodes"] if ep["folder_name"] == "Drama_A"]
            self.assertEqual(a_names, ["ep1.mp4", "ep2.mp4", "ep10.mp4"])
            self.assertTrue(scan["folders"][0]["has_custom_glossary"])
            self.assertFalse(scan["folders"][1]["has_custom_glossary"])

            # Run full batch with a mock episode_runner to verify resume/skip + custom glossary passing
            called = []

            def mock_runner(input_video, glossary_path=None, **kwargs):
                called.append((Path(input_video).name, glossary_path is not None))
                out = Path(input_video).parent / f"_tmp_{Path(input_video).stem}.mp4"
                out.write_bytes(b"rendered-mp4-data" * 100)
                return {"output_mp4": str(out)}

            summary = run_batch_folders(
                folders=[f_a, f_b],
                skip_existing=True,
                episode_runner=mock_runner,
            )
            self.assertEqual(summary["done"], 3)
            self.assertEqual(summary["skipped"], 1)
            self.assertEqual(summary["failed"], 0)
            self.assertEqual(called, [("ep1.mp4", True), ("ep2.mp4", True), ("ep10.mp4", True)])
            self.assertTrue((f_a / "output_khmer" / "ep1_khmer_9x16.mp4").is_file())


class TestNativePySide6StudioModels(unittest.TestCase):
    def test_native_split_undo_redo_tens_fix_and_exporter(self) -> None:
        from pipeline.studio_exporter import TimelineProject, build_timeline_ffmpeg_command
        from ui.native_studio.models import NativeStudioController

        ctrl = NativeStudioController()
        self.assertEqual(len(ctrl.project.video_clips), 3)

        # Split Scene 1 at 2.5s (CapCut Ctrl+B)
        right = ctrl.split_clip_at(2.5)
        self.assertIsNotNone(right)
        self.assertEqual(len(ctrl.project.video_clips), 4)
        self.assertAlmostEqual(ctrl.project.video_clips[0].duration, 2.5, places=2)

        # Undo & Redo
        self.assertTrue(ctrl.undo())
        self.assertEqual(len(ctrl.project.video_clips), 3)
        self.assertTrue(ctrl.redo())
        self.assertEqual(len(ctrl.project.video_clips), 4)

        # Khmer tens auto-fix on sample caption ("បីសិបលាន" -> "សាមសិបលាន")
        fixes = ctrl.auto_fix_all_khmer_tens()
        self.assertGreaterEqual(fixes, 1)
        self.assertIn("សាមសិបលាន", ctrl.project.captions[0].text)

        # Export SRT, ASS, project JSON, and compile FFmpeg render command
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            srt_p = ctrl.export_srt(tmp_dir / "out.km.srt")
            ass_p = ctrl.export_ass(tmp_dir / "out.ass")
            json_p = ctrl.save_project_json(tmp_dir / "out.drama.json")
            self.assertTrue(srt_p.is_file() and ass_p.is_file() and json_p.is_file())

            tp = TimelineProject.from_dict(ctrl.project.to_exporter_dict())
            tp.encoder = "libx264"
            cmd = " ".join(build_timeline_ffmpeg_command(tp, tmp_dir / "final.mp4", ass_path=ass_p))
            self.assertIn("concat=n=4:v=1:a=1", cmd)
            self.assertIn("setsar=1", cmd)
            self.assertIn("ass='", cmd)


class TestHardenedLicenseAndEngineEntry(unittest.TestCase):
    def test_ed25519_license_sign_verify_and_tamper_reject(self) -> None:
        from scripts.license_keygen import generate_keypair, issue_license_token, verify_license_token_py

        try:
            import cryptography  # noqa: F401
        except ImportError:
            self.skipTest("cryptography not installed in test env")

        with tempfile.TemporaryDirectory() as tmp:
            priv_hex, pub_hex = generate_keypair(Path(tmp) / "priv.hex", Path(tmp) / "pub.hex")
            hwid = "A1B2C3-D4E5F6-7890AB-CDEF12"
            token = issue_license_token(priv_hex, hwid, customer="Sokha", plan="pro", days=365)
            self.assertTrue(token.startswith("AIDRAMA-"))

            # Valid machine succeeds
            payload = verify_license_token_py(pub_hex, token, hwid)
            self.assertEqual(payload["customer"], "Sokha")
            self.assertEqual(payload["plan"], "pro")

            # Another PC Hardware ID must fail
            with self.assertRaises(ValueError):
                verify_license_token_py(pub_hex, token, "FFFFFF-000000-111111-222222")

            # Tampered signature must fail
            tampered = token[:-4] + ("AAAA" if not token.endswith("AAAA") else "BBBB")
            with self.assertRaises(Exception):
                verify_license_token_py(pub_hex, tampered, hwid)


class TestParaformerAndChineseOCR(unittest.TestCase):
    def test_zero_word_drop_vad_pad_merge_and_overlap_split(self) -> None:
        import importlib

        mod_asr = importlib.import_module("pipeline.01_transcribe")
        sr = 16000
        # 20 seconds of synthetic samples
        samples = [0.05] * (20 * sr)
        raw_segs = [
            (1.0, 2.0, samples[1 * sr : 2 * sr]),
            (2.2, 3.0, samples[22 * sr // 10 : 3 * sr]),  # micro-gap 0.2s -> should merge
            (5.0, 19.5, samples[5 * sr : 195 * sr // 10]),  # 14.5s -> should split with overlap
        ]
        out = mod_asr.pad_and_merge_vad_segments(
            raw_segs,
            samples,
            sample_rate=sr,
            pre_pad_sec=0.18,
            post_pad_sec=0.22,
            merge_gap_sec=0.30,
            max_seg_sec=10.0,
            overlap_sec=0.40,
        )
        # First two segments merge into one padded span starting at 0.82s
        self.assertAlmostEqual(out[0][0], 0.82, places=2)
        self.assertAlmostEqual(out[0][1], 3.22, places=2)
        # Long segment splits into 2 overlapping windows
        self.assertGreaterEqual(len(out), 3)
        self.assertGreater(out[1][1], out[2][0])  # overlap verified

    def test_ocr_merge_and_asr_fusion(self) -> None:
        from pipeline.ocr_scanner import fuse_asr_and_ocr_subtitles, merge_ocr_observations
        from pipeline.srt_utils import SubtitleItem

        obs = [
            (1.0, "老板，这份合同三千万！"),
            (1.5, "老板，这份合同三千万！"),
            (2.0, "老板，这份合同三千万！"),
            (4.0, "没有我的允许不准进来！"),
        ]
        merged = merge_ocr_observations(obs, fps=2.0)
        self.assertEqual(len(merged), 2)
        self.assertIn("三千万", merged[0].text)

        asr_only = [SubtitleItem(id=1, start="00:00:01,000", end="00:00:02,600", text="老板，这份合同三千万！")]
        fused = fuse_asr_and_ocr_subtitles(asr_only, merged)
        # Second OCR cue had no overlapping ASR line -> must be fused without dropping!
        self.assertEqual(len(fused), 2)
        self.assertIn("不准进来", fused[1].text)


class TestSafeGeminiMultiKeyPool(unittest.TestCase):
    def test_pool_rotation_429_cooldown_and_401_circuit_breaker(self) -> None:
        from pipeline.gemini_account_pool import GeminiKeyPool, GeminiKeyProfile

        with tempfile.TemporaryDirectory() as tmp:
            state_file = Path(tmp) / "pool_state.json"
            profiles = [
                GeminiKeyProfile("p1", "Gmail #1", "AIzaSySecretKeyOne111111", rpm_limit=10, rpd_limit=500, min_delay_sec=0.0),
                GeminiKeyProfile("p2", "Gmail #2", "AIzaSySecretKeyTwo222222", rpm_limit=10, rpd_limit=500, min_delay_sec=0.0),
            ]
            pool = GeminiKeyPool(profiles=profiles, state_path=state_file, cooldown_base_sec=30.0, enable_jitter=False)

            first = pool.acquire()
            self.assertEqual(first.profile_id, "p1")
            # Simulate HTTP 429 on p1 -> enters cooldown, next acquire rotates to p2
            act_429 = pool.report_http_error("p1", 429, "Resource exhausted")
            self.assertEqual(act_429, "cooldown")
            second = pool.acquire()
            self.assertEqual(second.profile_id, "p2")

            # Simulate HTTP 401 on p2 -> immediate circuit breaker pause
            act_401 = pool.report_http_error("p2", 401, "API key invalid")
            self.assertEqual(act_401, "paused")
            health = pool.get_pool_health()
            self.assertEqual(health["paused_keys"], 1)

            # Verify raw API keys are NEVER written to persistent state file
            saved_txt = state_file.read_text(encoding="utf-8")
            self.assertNotIn("AIzaSySecretKeyOne", saved_txt)
            self.assertNotIn("AIzaSySecretKeyTwo", saved_txt)


class TestKaraokeAndVideoEffects(unittest.TestCase):
    def test_khmer_karaoke_ass_all_10_presets(self) -> None:
        from pipeline.srt_utils import SubtitleItem
        from pipeline.subtitle_styler import SUBTITLE_PRESETS, build_ass_content, resolve_subtitle_style, split_khmer_karaoke_tokens

        self.assertGreaterEqual(len(SUBTITLE_PRESETS), 10)
        tokens = split_khmer_karaoke_tokens("ថៅកែ កិច្ចសន្យានេះតម្លៃសាមសិបលាន!")
        self.assertGreaterEqual(len(tokens), 2)

        items = [SubtitleItem(id=1, start="00:00:01,000", end="00:00:03,500", text="ថៅកែ កិច្ចសន្យានេះតម្លៃសាមសិបលាន!")]
        style = resolve_subtitle_style("karaoke_gold_pop")
        ass = build_ass_content(items, style)
        self.assertIn(r"\kf", ass)
        self.assertIn("ថៅកែ", ass)

    def test_all_blur_border_logo_sponsor_and_ads_splicer(self) -> None:
        import importlib
        from pipeline.ads_inserter import AdBreak, build_ads_splice_ffmpeg_cmd
        from pipeline.video_effects import (
            BLUR_STYLE_PRESETS,
            LOGO_ANIMATION_PRESETS,
            SPONSOR_STYLE_PRESETS,
            VIDEO_BORDER_PRESETS,
            build_blur_filter_chain,
            build_logo_overlay_chain,
            build_sponsor_lower_third_ass,
            build_transform_and_border_chain,
        )

        self.assertEqual(len(BLUR_STYLE_PRESETS), 8)
        self.assertEqual(len(LOGO_ANIMATION_PRESETS), 6)
        self.assertEqual(len(SPONSOR_STYLE_PRESETS), 5)
        self.assertEqual(len(VIDEO_BORDER_PRESETS), 5)

        for style in BLUR_STYLE_PRESETS:
            chain = ";".join(build_blur_filter_chain("[v0]", "[v1]", 1080, 1920, {"enabled": True, "style": style}))
            self.assertIn("overlay=", chain)

        border_chain = ";".join(
            build_transform_and_border_chain(
                "[0:v]",
                "[v_b]",
                1080,
                1920,
                {
                    "flip_h": True,
                    "crop": {"enabled": True, "x": 0.05, "y": 0.05, "w": 0.9, "h": 0.9},
                    "video_border": {"preset": "double_frame_gold"},
                },
            )
        )
        self.assertIn("hflip", border_chain)
        self.assertIn("split=2", border_chain)
        self.assertIn("overlay=(W-w)/2:(H-h)/2", border_chain)

        for l_style in LOGO_ANIMATION_PRESETS:
            logo_chain = ";".join(build_logo_overlay_chain("[v0]", 2, "[v1]", 1080, 1920, {"style": l_style}))
            self.assertIn("[2:v]", logo_chain)

        for s_style in SPONSOR_STYLE_PRESETS:
            sp_ass = build_sponsor_lower_third_ass(
                {"enabled": True, "style": s_style, "sponsor_name": "Angkor VIP", "tagline": "ទាក់ទងផ្សាយពាណិជ្ជកម្ម"},
                total_duration_sec=60.0,
            )
            self.assertIn("Angkor VIP", sp_ass)
            self.assertIn(r"\move(", sp_ass)

        # Ads Breaks Splicer command (Pre-roll + Mid-roll)
        ads_cmd = " ".join(
            build_ads_splice_ffmpeg_cmd(
                "main.mp4",
                [
                    AdBreak(ad_path="pre_ad.mp4", insert_at_sec=0.0, max_duration_sec=5.0),
                    AdBreak(ad_path="mid_ad.mp4", insert_at_sec=20.0, max_duration_sec=10.0),
                ],
                "out_with_ads.mp4",
                main_duration_sec=45.0,
            )
        )
        self.assertIn("concat=n=4:v=1:a=1", ads_cmd)
        self.assertIn("setsar=1", ads_cmd)

        # Full render command integration check
        mod_render = importlib.import_module("pipeline.04_render")
        cmd = " ".join(
            mod_render.build_render_command(
                "ep01.mp4",
                "vo.wav",
                "out.mp4",
                ffmpeg_cfg={"output_width": 1080, "output_height": 1920, "burn_subtitles": False},
                encoder="libx264",
                effects_cfg={
                    "flip_h": True,
                    "video_border": {"preset": "soft_mirror_blur"},
                    "blur": {"enabled": True, "style": "neon_frosted"},
                    "logo": {"enabled": True, "image_path": "logo.png", "style": "float_bob"},
                },
            )
        )
        self.assertIn("hflip", cmd)
        self.assertIn("split=2", cmd)
        self.assertIn("sidechaincompress", cmd)


class TestGeminiWebAssist(unittest.TestCase):
    def test_prepare_apply_repair_and_zero_drift_finalize(self) -> None:
        from pipeline.gemini_web_assist import (
            apply_web_assist_response,
            build_repair_prompt_for_session,
            finalize_web_assist_srt,
            prepare_web_assist_session,
        )

        sample_srt = (
            "1\n00:00:01,000 --> 00:00:03,400\n老板，这份合同三千万！\n\n"
            "2\n00:00:03,800 --> 00:00:06,400\n陈总，林凡已经在外面等您了。\n\n"
            "3\n00:00:06,800 --> 00:00:09,800\n告诉他，没有我的允许不准进来！\n"
        )
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            src_srt = tmp_dir / "ep01.zh.srt"
            src_srt.write_text(sample_srt, encoding="utf-8")

            sess = prepare_web_assist_session(src_srt, chunk_size=25)
            self.assertEqual(len(sess["chunks"]), 1)
            self.assertIn("SERIES GLOSSARY", sess["chunks"][0]["prompt"])
            self.assertIn("三千万", sess["chunks"][0]["prompt"])

            # Simulate messy Gemini Web chat reply with <thought>, markdown fence, trailing comma,
            # Khmer tens calque ("បីសិបលាន" -> auto-fixed to "សាមសិបលាន"), and 1 Thai-contaminated line (#3)
            messy_reply = (
                "Here is your translation:\n"
                "<thought>Translating drama lines naturally into Khmer...</thought>\n"
                "```json\n"
                "[\n"
                '  {"id": 1, "text": "ថៅកែ កិច្ចសន្យានេះតម្លៃបីសិបលាន!"},\n'
                '  {"id": 2, "text": "ថៅកែ ចិន លីន ហ្វាន កំពុងរង់ចាំលោកនៅខាងក្រៅហើយ។"},\n'
                '  {"id": 3, "text": "สวัสดี ប្រាប់គេទៅ!"},\n'
                "]\n"
                "```\n"
            )
            rep = apply_web_assist_response(sess, 0, messy_reply)
            self.assertEqual(rep["matched"], 3)
            self.assertEqual(rep["tens_auto_fixes"], 1)
            self.assertEqual(rep["failed_ids"], [3])
            self.assertEqual(rep["status"], "needs_repair")
            self.assertIn("សាមសិបលាន", sess["translated_by_id"]["1"])

            # Build targeted repair prompt for line #3 with surrounding context
            repair_prompt = build_repair_prompt_for_session(sess)
            self.assertIsNotNone(repair_prompt)
            self.assertIn("REPAIR THESE LINES ONLY", repair_prompt)
            self.assertIn("CONTEXT LINES", repair_prompt)

            # Paste repaired line #3 back
            rep2 = apply_web_assist_response(
                sess,
                0,
                '```json\n[{"id": 1, "text": "ថៅកែ កិច្ចសន្យានេះតម្លៃសាមសិបលាន!"}, {"id": 2, "text": "ថៅកែ ចិន លីន ហ្វាន កំពុងរង់ចាំលោកនៅខាងក្រៅហើយ។"}, {"id": 3, "text": "ប្រាប់គេទៅ គ្មានការអនុញ្ញាតពីខ្ញុំ ហាមចូលដាច់ខាត!"}]\n```',
            )
            self.assertEqual(rep2["status"], "done")
            self.assertEqual(rep2["failed_ids"], [])

            out_km = tmp_dir / "ep01.km.srt"
            out_path, stats = finalize_web_assist_srt(sess, out_km)
            self.assertEqual(stats["valid_khmer_lines"], 3)
            self.assertEqual(stats["failed_ids"], [])
            text = out_path.read_text(encoding="utf-8")
            # Zero-Drift timecodes strictly preserved
            self.assertIn("00:00:01,000 --> 00:00:03,400", text)
            self.assertIn("00:00:06,800 --> 00:00:09,800", text)
            self.assertIn("សាមសិបលាន", text)


if __name__ == "__main__":
    unittest.main()
