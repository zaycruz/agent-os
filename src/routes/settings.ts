import { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  setApiKey,
  getApiKey,
  getAllApiKeys,
  deleteApiKey,
} from "../store/repos.js";

const SetApiKeySchema = z.object({
  keyName: z.string().min(1),
  keyValue: z.string().min(1),
});

// Known API key types with metadata
const API_KEY_CONFIGS = {
  ANTHROPIC_API_KEY: {
    name: "Anthropic API Key",
    description: "Used for Claude-powered planning and agent orchestration",
    required: true,
    placeholder: "sk-ant-...",
  },
  OPENAI_API_KEY: {
    name: "OpenAI API Key",
    description: "Optional - for future OpenAI/Codex integration",
    required: false,
    placeholder: "sk-...",
  },
} as const;

export async function settingsRoutes(app: FastifyInstance) {
  // Get all API key configurations with status
  app.get("/settings/api-keys", async () => {
    const storedKeys = getAllApiKeys();
    const storedKeyMap = new Map(storedKeys.map((k) => [k.keyName, k]));

    const keys = Object.entries(API_KEY_CONFIGS).map(([keyName, config]) => {
      const stored = storedKeyMap.get(keyName);
      return {
        keyName,
        ...config,
        configured: !!stored,
        updatedAt: stored?.updatedAt || null,
      };
    });

    return { keys };
  });

  // Set an API key
  app.post("/settings/api-keys", async (request, reply) => {
    const parsed = SetApiKeySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: "Invalid request",
        details: parsed.error.issues,
      });
    }

    const { keyName, keyValue } = parsed.data;

    // Validate key name is known
    if (!(keyName in API_KEY_CONFIGS)) {
      return reply.status(400).send({
        error: `Unknown API key: ${keyName}`,
        validKeys: Object.keys(API_KEY_CONFIGS),
      });
    }

    // Basic validation for key format
    if (keyName === "ANTHROPIC_API_KEY" && !keyValue.startsWith("sk-ant-")) {
      return reply.status(400).send({
        error: "Invalid Anthropic API key format. Should start with 'sk-ant-'",
      });
    }

    if (keyName === "OPENAI_API_KEY" && !keyValue.startsWith("sk-")) {
      return reply.status(400).send({
        error: "Invalid OpenAI API key format. Should start with 'sk-'",
      });
    }

    setApiKey(keyName, keyValue);

    return {
      message: `${keyName} saved successfully`,
      keyName,
    };
  });

  // Delete an API key
  app.delete(
    "/settings/api-keys/:keyName",
    async (
      request: FastifyRequest<{ Params: { keyName: string } }>,
      reply
    ) => {
      const { keyName } = request.params;
      const deleted = deleteApiKey(keyName);

      if (!deleted) {
        return reply.status(404).send({ error: "API key not found" });
      }

      return reply.status(204).send();
    }
  );

  // Test an API key (verify it works)
  app.post(
    "/settings/api-keys/:keyName/test",
    async (
      request: FastifyRequest<{ Params: { keyName: string } }>,
      reply
    ) => {
      const { keyName } = request.params;
      const keyValue = getApiKey(keyName);

      if (!keyValue) {
        return reply.status(404).send({ error: "API key not configured" });
      }

      if (keyName === "ANTHROPIC_API_KEY") {
        try {
          const { Anthropic } = await import("@anthropic-ai/sdk");
          const client = new Anthropic({ apiKey: keyValue });

          // Make a minimal API call to verify
          await client.messages.create({
            model: "claude-sonnet-4-20250514",
            max_tokens: 10,
            messages: [{ role: "user", content: "Hi" }],
          });

          return { valid: true, message: "Anthropic API key is valid" };
        } catch (error) {
          return reply.status(400).send({
            valid: false,
            error: error instanceof Error ? error.message : "Invalid API key",
          });
        }
      }

      // For other keys, just confirm it's set
      return { valid: true, message: `${keyName} is configured (not tested)` };
    }
  );
}

// Helper to get API key for use in other parts of the app
export function getAnthropicApiKey(): string | null {
  return getApiKey("ANTHROPIC_API_KEY");
}

