#!/usr/bin/env node
/**
 * Quick command-line check that your OpenAI API key works.
 *
 * Usage:
 *   node scripts/openai-check.mjs
 *
 * Requires OPENAI_API_KEY (and optionally OPENAI_MODEL_TRANSLATE) in .env or environment.
 */

import "dotenv/config";
import { OpenAI } from "openai";

async function main() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("OPENAI_API_KEY is missing. Set it in .env or the environment.");
    process.exit(1);
  }

  const model = process.env.OPENAI_MODEL_TRANSLATE || "gpt-4o-mini";
  const client = new OpenAI({ apiKey });

  try {
    const schema = {
      type: "object",
      properties: {
        english: { type: "string" },
        russian: { type: "string" },
      },
      required: ["english", "russian"],
      additionalProperties: false,
    };

    const completion = await client.responses.create({
      model,
      input: [
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: [
                "Translate the Romanian phrase 'Bună dimineața!' into both English and Russian.",
                "Respond in plain JSON: {\"english\": \"...\", \"russian\": \"...\"}",
              ].join("\n"),
            },
          ],
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "two_translations",
          schema,
        },
      },
    });

    const parsed = extractFields(completion);
    if (!parsed) {
      console.log("Received response but could not parse JSON. Raw output text:");
      console.log(completion.output_text ?? completion);
    } else {
      console.log("Success! Sample translation:", parsed);
    }
  } catch (error) {
    console.error("OpenAI request failed:", error);
    process.exit(1);
  }
}

function extractFields(response) {
  if (!response) {
    return null;
  }
  if (response.output_text) {
    return safeParse(response.output_text);
  }
  const blocks = response.output || response.data || [];
  for (const block of blocks) {
    const parts = block?.content || [];
    for (const part of parts) {
      if (typeof part?.text === "string") {
        const maybe = safeParse(part.text);
        if (maybe) {
          return maybe;
        }
      }
    }
  }
  return null;
}

function safeParse(payload) {
  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

await main();
