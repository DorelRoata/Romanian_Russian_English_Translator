import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import path from "path";
import { fileURLToPath } from "url";
import { OpenAI } from "openai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = process.env.PORT ?? 3000;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB safety net for longer chunks
  },
});

app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.resolve(__dirname, "../public")));

const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey) {
  console.warn("[warning] OPENAI_API_KEY is not set. API routes will return 500 errors.");
}
const openai = apiKey ? new OpenAI({ apiKey }) : null;

/**
 * Transcribe Romanian audio and translate the transcript to English & Russian.
 */
app.post("/api/transcribe", upload.single("audio"), async (req, res) => {
  if (!openai) {
    return res.status(500).json({ error: "Server missing OpenAI API key" });
  }
  if (!req.file) {
    return res.status(400).json({ error: "Missing audio upload" });
  }

  try {
    const transcription = await createTranscript(req.file);
    const translations =
      transcription && transcription.length ? await translate(transcription) : { english: "", russian: "" };

    return res.json({ transcript: transcription, translations });
  } catch (error) {
    logError("/api/transcribe", error);
    const message = error.response?.data?.error ?? error.message ?? "Unknown error";
    return res.status(500).json({ error: message });
  }
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("*", (_req, res) => {
  res.sendFile(path.resolve(__dirname, "../public/index.html"));
});

app.use((err, _req, res, _next) => {
  logError("Unhandled", err);
  res.status(500).json({ error: "Internal server error" });
});

app.listen(port, () => {
  console.log(`Server running on http://localhost:${port}`);
});

/**
 * Create a Romanian transcript using an OpenAI speech model.
 * @param {{ buffer: Buffer, mimetype?: string, originalname?: string }} upload
 */
async function createTranscript(upload) {
  const model = process.env.OPENAI_MODEL_TRANSCRIBE || "gpt-4o-mini-transcribe";
  const format = inferAudioFormat(upload.mimetype) ?? "wav";
  const filename = upload.originalname || `chunk.${format}`;
  const file = await OpenAI.toFile(upload.buffer, filename, {
    type: format === "wav" ? "audio/wav" : upload.mimetype || "audio/wav",
  });

  const response = await openai.audio.transcriptions.create({
    model,
    file,
    language: "ro",
    response_format: "json",
    temperature: 0.2,
  });

  if (!response) {
    return null;
  }
  if (typeof response.text === "string") {
    return response.text.trim();
  }
  if (response.text && typeof response.text.text === "string") {
    return response.text.text.trim();
  }
  if (response.text && typeof response.text.transcript === "string") {
    return response.text.transcript.trim();
  }
  return null;
}

/**
 * Translate Romanian text to English and Russian using OpenAI Responses API.
 * @param {string} text - Romanian text to translate
 */
async function translate(text) {
  const model = process.env.OPENAI_MODEL_TRANSLATE || "gpt-4o-mini";
  const schema = {
    type: "object",
    additionalProperties: false,
    properties: {
      english: { type: "string" },
      russian: { type: "string" },
    },
    required: ["english", "russian"],
  };

  const response = await openai.responses.create({
    model,
    input: [
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: [
              "Translate the following Romanian text into both English and Russian.",
              "Use fluent, natural phrasing. Return JSON with 'english' and 'russian' keys only.",
              `Text: ${text}`,
            ].join("\n\n"),
          },
        ],
      },
    ],
    text: {
      format: {
        type: "json_schema",
        name: "translation_payload",
        schema,
      },
    },
  });

  return {
    english: extractField(response, "english") ?? "",
    russian: extractField(response, "russian") ?? "",
  };
}

function inferAudioFormat(mimeType) {
  if (!mimeType) {
    return null;
  }
  const [, ext] = mimeType.split("/");
  if (!ext) {
    return null;
  }
  const normalized = ext.toLowerCase();
  if (normalized.includes("wav")) {
    return "wav";
  }
  if (normalized.includes("webm")) {
    return "webm";
  }
  if (normalized.includes("ogg")) {
    return "ogg";
  }
  if (normalized.includes("mpeg") || normalized.includes("mp3")) {
    return "mp3";
  }
  return normalized;
}

function extractField(response, field) {
  try {
    if (!response) {
      return null;
    }
    if (response.output_text) {
      const parsed = JSON.parse(response.output_text);
      if (field in parsed) {
        return parsed[field];
      }
    }
    const contentBlocks = response.output || response.data || [];
    for (const block of contentBlocks) {
      const parts = block?.content || [];
      for (const part of parts) {
        if (typeof part?.text === "string") {
          const maybe = safeParse(part.text);
          if (maybe && field in maybe) {
            return maybe[field];
          }
        }
      }
    }
  } catch (error) {
    console.warn("Failed to extract field", field, error);
  }
  return null;
}

function safeParse(payload) {
  try {
    return JSON.parse(payload);
  } catch (error) {
    return null;
  }
}

function logError(scope, error) {
  console.error(`[error] ${scope}:`, error?.response?.data ?? error);
}
