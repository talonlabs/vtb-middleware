#!/usr/bin/env python3
"""OpenAI-compatible local Whisper transcription server for audio-e2e evals.

Exposes POST /v1/audio/transcriptions with multipart form fields:
  file, model, language?, prompt?, response_format=json

Uses faster-whisper (default model: base, compute_type: int8) so the
eval:audio-e2e harness can run without paid API keys.

Usage:
  python3 evals/scripts/local-whisper-server.py --host 127.0.0.1 --port 8090 --model base
"""

from __future__ import annotations

import argparse
import os
import tempfile
from typing import Any

from flask import Flask, jsonify, request

CONFIG = {
    "model": os.environ.get("VTB_WHISPER_MODEL", "base"),
    "compute_type": os.environ.get("VTB_WHISPER_COMPUTE", "int8"),
    "device": os.environ.get("VTB_WHISPER_DEVICE", "cpu"),
}
_model = None

app = Flask(__name__)


def get_model():
    global _model
    if _model is None:
        from faster_whisper import WhisperModel

        print(
            f"[local-whisper] loading model={CONFIG['model']} device={CONFIG['device']} compute_type={CONFIG['compute_type']}",
            flush=True,
        )
        _model = WhisperModel(
            CONFIG["model"],
            device=CONFIG["device"],
            compute_type=CONFIG["compute_type"],
        )
        print("[local-whisper] model ready", flush=True)
    return _model


def transcribe_file(path: str, language: str | None, prompt: str | None) -> dict[str, Any]:
    model = get_model()
    segments, info = model.transcribe(
        path,
        language=language or None,
        initial_prompt=prompt or None,
        beam_size=1,
        vad_filter=False,
    )
    text = " ".join(segment.text.strip() for segment in segments).strip()
    return {
        "text": text,
        "language": getattr(info, "language", language) or "",
        "duration": getattr(info, "duration", None),
    }


@app.get("/health")
@app.get("/v1/health")
def health():
    return jsonify(
        {"ok": True, "model": CONFIG["model"], "compute_type": CONFIG["compute_type"]}
    )


@app.post("/v1/audio/transcriptions")
@app.post("/audio/transcriptions")
def transcriptions():
    if "file" not in request.files:
        return jsonify({"error": "missing file field"}), 400

    upload = request.files["file"]
    language = request.form.get("language") or None
    prompt = request.form.get("prompt") or None
    # Accepted for OpenAI compatibility.
    _ = request.form.get("model")
    _ = request.form.get("response_format")

    suffix = ".wav"
    if upload.filename and "." in upload.filename:
        suffix = "." + upload.filename.rsplit(".", 1)[-1]

    tmp_path = None
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp_path = tmp.name
            upload.save(tmp_path)
        result = transcribe_file(tmp_path, language, prompt)
        return jsonify({"text": result["text"]})
    except Exception as exc:  # noqa: BLE001
        return jsonify({"error": str(exc)}), 500
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def main() -> None:
    parser = argparse.ArgumentParser(description="Local OpenAI-compatible Whisper server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8090)
    parser.add_argument("--model", default=CONFIG["model"])
    parser.add_argument("--compute-type", default=CONFIG["compute_type"])
    parser.add_argument("--device", default=CONFIG["device"])
    args = parser.parse_args()

    CONFIG["model"] = args.model
    CONFIG["compute_type"] = args.compute_type
    CONFIG["device"] = args.device

    get_model()
    print(f"[local-whisper] listening on http://{args.host}:{args.port}", flush=True)
    app.run(host=args.host, port=args.port, threaded=True)


if __name__ == "__main__":
    main()
