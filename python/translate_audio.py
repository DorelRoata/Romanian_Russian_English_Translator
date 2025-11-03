#!/usr/bin/env python3
"""
Small helper CLI that sends an audio file to OpenAI for transcription or translation.

Example:
    python translate_audio.py german.mp3 --task translate --model whisper-1
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from openai import OpenAI


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Transcribe or translate speech audio with OpenAI Whisper."
    )
    parser.add_argument(
        "audio_path",
        type=Path,
        help="Path to the audio file (mp3, wav, m4a, webm, etc.).",
    )
    parser.add_argument(
        "--task",
        choices=("transcribe", "translate"),
        default="translate",
        help="Whether to produce a same-language transcript or translate to English.",
    )
    parser.add_argument(
        "--language",
        default=None,
        help="Optional ISO-639-1 code describing the spoken language (e.g., 'ro').",
    )
    parser.add_argument(
        "--model",
        default="whisper-1",
        help="OpenAI Whisper model to use (default: whisper-1).",
    )
    parser.add_argument(
        "--prompt",
        default=None,
        help="Optional text prompt to guide transcription/translation.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Optional path to write the resulting text; prints to stdout otherwise.",
    )
    return parser.parse_args()


def ensure_audio_exists(path: Path) -> None:
    if not path.exists():
        sys.exit(f"Audio file not found: {path}")
    if not path.is_file():
        sys.exit(f"Audio path is not a file: {path}")


def ensure_api_key() -> str:
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        sys.exit("OPENAI_API_KEY environment variable is not set.")
    return api_key


def run() -> None:
    args = parse_args()
    ensure_audio_exists(args.audio_path)
    ensure_api_key()

    client = OpenAI()

    try:
        with args.audio_path.open("rb") as audio_file:
            if args.task == "translate":
                response = client.audio.translations.create(
                    model=args.model,
                    language=args.language,
                    file=audio_file,
                    prompt=args.prompt,
                )
            else:
                response = client.audio.transcriptions.create(
                    model=args.model,
                    language=args.language,
                    file=audio_file,
                    prompt=args.prompt,
                )
    except Exception as error:  # noqa: BLE001
        sys.exit(f"OpenAI request failed: {error}")

    # The Python SDK returns a simple object with a `.text` field for Whisper endpoints.
    result_text = getattr(response, "text", None)
    if not result_text:
        sys.exit("Did not receive any text in response from OpenAI.")

    if args.output:
        args.output.write_text(result_text, encoding="utf-8")
        print(f"Wrote output to {args.output}")
    else:
        print(result_text)


if __name__ == "__main__":
    run()
