# Romanian Live Translator – Developer Notes

_Last updated: 2025-11-03_

## Current State

- **Live transcription & translation**: Browser streams 4 s WAV chunks to `/api/transcribe`; Node backend calls OpenAI (`gpt-4o-mini-transcribe` + `gpt-4o-mini`) for Romanian → English/Russian.
- **UI layout modes**:
  - **Split** (default): English and Russian side by side.
  - **English only / Russian only**: Automatically activates _simple mode_ (edge-to-edge translation card, black background, minimal chrome).
  - **Combined**: Single log with language prefixes.
- **Font scaling**: Settings → Display slider updates `--log-font-scale` so transcript/translation logs stay readable at distance.
- **Session management**:
  - “Clear Session” wipes all logs and speech queue.
  - “Download Session” exports Romanian + EN + RU + combined logs to time-stamped text file.
- **Speech synthesis**: Toggle in settings; Speak buttons re-play last translation per language.

## How to Run Locally

```bash
cp .env.example .env   # add OPENAI_API_KEY etc.
npm install
npm run dev
open http://localhost:3000
```

- Use the header **Settings** button to pick mic, layout, and font size.
- English-only layout is the recommended presentation mode.

## Outstanding Ideas / Next Steps

- Persist transcripts (localStorage or backend) to survive reloads.
- Add WebSocket streaming to cut latency below chunk interval.
- Consider optional second target language selector (current Russian is fixed).
- Bundle an express route for exporting JSON history (useful for future analytics).
- Add automated smoke test for `/api/transcribe` with canned audio chunk.

## Housekeeping

- Keep `.env` out of version control (copy from `.env.example`).
- `scripts/openai-check.mjs` sanity-checks API keys before running the full stack.
- Simple mode styling toggles via `body.simple-mode`; any new layout should call `setSimpleMode`.
