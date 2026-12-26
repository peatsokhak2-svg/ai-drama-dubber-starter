"""AI Drama Dubber Starter — 4 Modular Engines Pipeline Package.

Engines:
  01. Transcribe (ASR -> SRT): Local SenseVoice ONNX + Silero VAD + Groq Whisper fallback
  02. Translate + Glossary: Zero-Drift Timecode Map + Chunking + Strict 4-Layer Khmer Gate
  03. Edge-TTS (FREE) + PCM: Bounded Queue, Atomic .part -> .wav, Manifest Resume, atempo fit, 44.1kHz PCM
  04. FFmpeg Render + Duck: HW Encoder Probe, 9:16 setsar=1, Sidechain Ducking, bt709 H.264/AAC export
"""

__version__ = "1.0.0"
