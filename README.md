# Romanian Live Translator

A polished full-stack demo that captures live Romanian speech, transcribes it with OpenAI Whisper, translates the transcript into English and Russian, and optionally speaks the translated text aloud. A modern browser handles the microphone UX; a minimal Node.js backend forwards audio chunks to OpenAI and streams the results back to the UI.

## Features
- Live audio capture with microphone selection, 16 kHz WAV chunking, and ~4 s latency
- Romanian transcription via OpenAI’s latest speech models (`gpt-4o-mini-transcribe` by default)
- Chunk-by-chunk English & Russian translations using the OpenAI Responses API with JSON schema guarantees
- Adjustable translation layouts (split, English-only, Russian-only, combined feed) from the full-screen settings overlay
- On-the-fly font sizing for distant displays plus continuous transcript/translation history
- Continuous transcript/translation history with auto-scrolling log panes and one-click session export
- Browser-based text-to-speech output (leverages installed English/Russian voices)
- Responsive, glassmorphism-inspired interface with a roomy transcript canvas

## Prerequisites
- Node.js 18+ and npm
- Modern Chromium-based browser (Chrome/Edge) for the `AudioContext` recording pipeline
- OpenAI API key with access to the Whisper/Responses endpoints

## Quick Start
1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy the example environment file and configure your credentials:
   ```bash
   cp .env.example .env
   ```
   Update `.env` with:
   ```env
   OPENAI_API_KEY=sk-...
   OPENAI_MODEL_TRANSCRIBE=gpt-4o-mini-transcribe
   OPENAI_MODEL_TRANSLATE=gpt-4o-mini
   PORT=3000
   ```
3. Run the server:
   ```bash
   npm run dev
   ```
4. Open `http://localhost:3000`, allow microphone access, and start speaking Romanian. The transcript and translation logs grow live; open **Settings** to tweak layout or capture options, and hit **Download Session** anytime for a text export.

- Switch to **English only** or **Russian only** layouts when you want a high-visibility, edge-to-edge translation card on a solid black background—perfect for distant displays. Use the font slider in Settings to dial in comfortable text size.

## How It Works
- The browser captures raw audio frames via `AudioContext`, down-samples to 16 kHz, packages each 4 s of audio into a WAV blob, and POSTs it to `/api/transcribe`.
- The Node.js backend pushes the chunk to `openai.audio.transcriptions.create`, requesting a Romanian transcript, then feeds the transcript into `openai.responses.create` with a JSON schema so we reliably get English/Russian strings back.
- The frontend receives JSON per chunk, appends the Romanian transcript, updates the translation logs (according to the selected layout), and optionally speaks them with `SpeechSynthesis`.

## Python CLI (Quick Tests Against OpenAI)
Want a minimal reproduction with the official Python SDK? Inside `python/` you’ll find `translate_audio.py`.

1. Install dependencies:
   ```bash
   cd python
   pip install -r requirements.txt
   ```
2. Set your API key:
   ```bash
   export OPENAI_API_KEY=sk-...
   ```
3. Run a translation (to English) straight from an audio file:
   ```bash
   python translate_audio.py /path/to/file/romanian.mp3 --task translate --language ro --model whisper-1
   ```
   Pass `--task transcribe --language ro` if you want the Romanian transcript instead of the English translation, and add `--output transcript.txt` to save the result.

## Basic OpenAI Connectivity Check
To make sure your API key is valid before trying the live app, run the simple Node script:
```bash
node scripts/openai-check.mjs
```
It sends a tiny translation request using `OPENAI_MODEL_TRANSLATE` (default `gpt-4o-mini`) and prints the returned JSON. If this fails, fix the key or model name before troubleshooting the browser workflow.

## Troubleshooting
- **First request is slow**: The first chunk needs to establish the OpenAI session; keep speaking and subsequent chunks return faster.
- **Mic list empty**: Ensure you’re on `https://` (or `http://localhost`) and allow microphone permissions.
- **No audio reaches the server**: Check the browser console for permission errors and verify the network tab shows `/api/transcribe` uploads with ~100–200 KB payloads.
- **Speech output silent**: Some browsers require an interaction before `speechSynthesis`. Click either “Speak English”/“Speak Russian” once to unlock audio.
- **API errors**: Inspect the backend console; errors are logged with `[error] /api/transcribe`. Most commonly it means the API key is missing/expired or the requested model name is incorrect.
- **Nothing changes after switching layouts**: Use the Settings overlay’s layout radios; the active mode is reflected above the translation panel.

## Next Steps
- Add session storage to retain full transcripts or download them as text.
- Stream incremental partials over WebSockets for sub-second UX.
- Wrap the translation layer in a queue if you expect multiple concurrent users.

Made with ♥ to showcase fast multilingual voice experiences—online or off.
