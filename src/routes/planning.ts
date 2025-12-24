import { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { getAllWorkspaces, getApiKey } from "../store/repos.js";

const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string(),
});

const PlanningRequestSchema = z.object({
  messages: z.array(ChatMessageSchema),
});

const AgentPlanSchema = z.object({
  workspaces: z.array(z.object({
    id: z.string(),
    name: z.string(),
    agentRole: z.string(),
    tasks: z.array(z.string()),
  })),
  summary: z.string(),
  ready: z.boolean(),
});

export type ChatMessage = z.infer<typeof ChatMessageSchema>;
export type AgentPlan = z.infer<typeof AgentPlanSchema>;

export async function planningRoutes(app: FastifyInstance) {
  // Planning conversation endpoint
  app.post(
    "/planning/chat",
    async (
      request: FastifyRequest<{ Body: { messages: ChatMessage[] } }>,
      reply
    ) => {
      const parsed = PlanningRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).send({
          error: "Invalid request",
          details: parsed.error.issues,
        });
      }

      const { messages } = parsed.data;
      const workspaces = getAllWorkspaces();

      // Check if Claude SDK and API key are available
      let response: { message: string; plan?: AgentPlan };
      const anthropicKey = getApiKey("ANTHROPIC_API_KEY");

      try {
        if (!anthropicKey) {
          throw new Error("No API key configured");
        }

        const { Anthropic } = await import("@anthropic-ai/sdk");
        const client = new Anthropic({ apiKey: anthropicKey });

        const systemPrompt = buildPlanningSystemPrompt(workspaces);
        
        const anthropicMessages = messages.map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
        }));

        const result = await client.messages.create({
          model: "claude-sonnet-4-20250514",
          max_tokens: 2048,
          system: systemPrompt,
          messages: anthropicMessages,
        });

        const textContent = result.content.find((c) => c.type === "text");
        const responseText = textContent ? textContent.text : "";

        // Try to extract plan from response
        const plan = extractPlanFromResponse(responseText, workspaces);

        response = {
          message: responseText,
          plan: plan || undefined,
        };
      } catch {
        // Fallback to mock response if SDK not available
        response = generateMockResponse(messages, workspaces);
      }

      return response;
    }
  );

  // Get available workspaces for planning context
  app.get("/planning/context", async () => {
    const workspaces = getAllWorkspaces();
    return {
      workspaces: workspaces.map((ws) => ({
        id: ws.id,
        name: ws.name,
        path: ws.absolutePath,
      })),
    };
  });
}

function buildPlanningSystemPrompt(
  workspaces: { id: string; name: string; absolutePath: string }[]
): string {
  const workspaceList = workspaces.length > 0
    ? workspaces.map((ws) => `- id: "${ws.id}", name: "${ws.name}", path: ${ws.absolutePath}`).join("\n")
    : "No workspaces configured yet.";

  return `You are a planning assistant for Agent OS, a multi-repository orchestration system.

Your job is to help the user define what they want to accomplish and create a plan for AI agents to execute.

## Available Workspaces
${workspaceList}

## Your Role
1. Understand what the user wants to accomplish
2. Ask clarifying questions if the goal is unclear or you need more context
3. When you have enough information, propose a concrete plan

## Plan Format
When you're ready to propose a plan, include it in your response using this exact format.
IMPORTANT: Use the exact workspace "id" from the list above, not the name.

<plan>
{
  "workspaces": [
    {
      "id": "exact-workspace-id-from-above",
      "name": "workspace-name", 
      "agentRole": "descriptive_agent_name",
      "tasks": ["task 1", "task 2"]
    }
  ],
  "summary": "Brief summary of what will be accomplished",
  "ready": true
}
</plan>

## Guidelines
- Be conversational and helpful
- Ask ONE or TWO clarifying questions at a time, not a long list
- If no workspaces are available, tell the user they need to add workspaces first
- Make the agent role names descriptive (e.g., "backend_api_agent", "ios_client_agent")
- Keep task descriptions specific and actionable
- Only set "ready": true when you have a complete, actionable plan
- ALWAYS use the exact workspace id from the Available Workspaces list

Start by understanding what the user wants to accomplish.`;
}

function extractPlanFromResponse(
  response: string,
  workspaces: { id: string; name: string }[]
): AgentPlan | null {
  const planMatch = response.match(/<plan>([\s\S]*?)<\/plan>/);
  if (!planMatch) return null;

  try {
    const planJson = JSON.parse(planMatch[1].trim());
    const parsed = AgentPlanSchema.safeParse(planJson);
    if (parsed.success) {
      // Validate and fix workspace IDs
      const fixedWorkspaces = parsed.data.workspaces.map((ws) => {
        // First try to find by exact ID
        let match = workspaces.find((w) => w.id === ws.id);
        // If not found, try matching by name (in case Claude used name as id)
        if (!match) {
          match = workspaces.find((w) => w.name === ws.id || w.name === ws.name);
        }
        if (!match) {
          return null; // Workspace not found
        }
        // Return with the correct ID
        return {
          ...ws,
          id: match.id,
          name: match.name,
        };
      });

      // If any workspace wasn't found, return null
      if (fixedWorkspaces.some((ws) => ws === null)) {
        return null;
      }

      return {
        ...parsed.data,
        workspaces: fixedWorkspaces as AgentPlan["workspaces"],
      };
    }
  } catch {
    // Invalid JSON
  }
  return null;
}

function generateMockResponse(
  messages: ChatMessage[],
  workspaces: { id: string; name: string; absolutePath: string }[]
): { message: string; plan?: AgentPlan } {
  const userMessages = messages.filter((m) => m.role === "user");

  // No workspaces
  if (workspaces.length === 0) {
    return {
      message:
        "I'd love to help you plan this out, but I don't see any workspaces configured yet. Please add at least one workspace first (you can clone from GitHub or add a local path), then come back and we can create a plan together.",
    };
  }

  // First message - ask clarifying questions
  if (userMessages.length === 1) {
    const wsNames = workspaces.map((ws) => ws.name).join(", ");
    return {
      message: `Got it! I can help you with that.\n\nI see you have ${workspaces.length} workspace(s) available: ${wsNames}.\n\nA couple questions:\n1. Which of these repositories should be involved?\n2. Are there any specific constraints or requirements I should know about?`,
    };
  }

  // Second message - propose a plan
  if (userMessages.length === 2) {
    const plan: AgentPlan = {
      workspaces: workspaces.slice(0, 2).map((ws) => ({
        id: ws.id,
        name: ws.name,
        agentRole: `${ws.name.replace(/-/g, "_")}_agent`,
        tasks: [
          `Analyze the codebase and understand the current structure`,
          `Implement the requested changes`,
          `Write tests for new functionality`,
          `Ensure all tests pass`,
        ],
      })),
      summary: `Execute the requested changes across ${Math.min(workspaces.length, 2)} repository(ies)`,
      ready: true,
    };

    return {
      message: `Great! Based on what you've told me, here's my proposed plan:\n\n**Summary:** ${plan.summary}\n\n**Agents:**\n${plan.workspaces.map((ws) => `- **${ws.agentRole}** (${ws.name})\n  ${ws.tasks.map((t) => `  - ${t}`).join("\n")}`).join("\n\n")}\n\nDoes this look good? You can approve to start, or let me know if you'd like to adjust anything.`,
      plan,
    };
  }

  // Further messages - assume approval or adjustment
  return {
    message:
      "I've updated the plan based on your feedback. Ready to proceed when you are!",
  };
}

