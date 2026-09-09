import type { Request, Response } from "express";
import { getSoleWorkspaceOrThrow } from "../auth/emailPasswordAuth";
import { MCP_PROTOCOL_VERSION, MCP_SERVER_NAME, MCP_SERVER_VERSION } from "./catalogue";
import { zodShapeToJsonSchema } from "./jsonSchema";
import {
  invalidRequestReason,
  isNotification,
  jsonRpcError,
  jsonRpcResult,
  messageId,
  unauthorized,
  type JsonRpcMessage,
} from "./jsonrpc";
import { runTool, TOOLS } from "./tools";

const INSTRUCTIONS =
  "Tools for a product-development workspace: teams, projects, issues and comments. " +
  "Identifiers look like TRENDZO-37. Names resolve leniently — a team can be given by key or name, " +
  "a state by name or category, a member by name or email. Call list_teams first if you are unsure where work belongs.";

/** One JSON-RPC request/notification object -> a response object, or `undefined` for a notification. */
async function handleOne(bag: Record<string, unknown>): Promise<JsonRpcMessage | undefined> {
  const id = messageId(bag);
  const method = bag.method as string;

  if (isNotification(bag)) return undefined; // stateless server — nothing to acknowledge internally

  if (method === "ping") {
    return jsonRpcResult(id, {});
  }

  if (method === "initialize") {
    return jsonRpcResult(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: { tools: { listChanged: true } },
      serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
      instructions: INSTRUCTIONS,
    });
  }

  if (method === "tools/list") {
    return jsonRpcResult(id, {
      tools: TOOLS.map((tool) => ({
        name: tool.name,
        title: tool.title,
        description: tool.description,
        inputSchema: zodShapeToJsonSchema(tool.inputSchema),
      })),
    });
  }

  if (method === "tools/call") {
    const params = (bag.params ?? {}) as Record<string, unknown>;
    const name = typeof params.name === "string" ? params.name : undefined;
    if (name === undefined) {
      return jsonRpcResult(id, {
        content: [{ type: "text", text: "Invalid arguments for tools/call — name is required" }],
        isError: true,
      });
    }

    let workspaceId: string;
    try {
      workspaceId = (await getSoleWorkspaceOrThrow()).id;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return jsonRpcError(id, -32603, `Internal error: ${detail}`);
    }

    const { text, isError } = await runTool(name, params.arguments, { workspaceId });
    return jsonRpcResult(id, { content: [{ type: "text", text }], isError });
  }

  return jsonRpcError(id, -32601, "Method not found");
}

/**
 * `POST /api/mcp` (docs/IMPLEMENTATION_PLAN.md Phase 13, task 1; frontend/BACKEND_API.md §11).
 * Stateless: no session ids, every request independently resolved to the sole demo workspace (see
 * resolvers.ts's doc comment).
 */
export async function postMcp(req: Request, res: Response): Promise<void> {
  res.set("Cache-Control", "no-store");

  const denied = unauthorized(req);
  if (denied !== null) {
    res.set("WWW-Authenticate", 'Bearer realm="mcp"').status(401).json(denied);
    return;
  }

  const rawBody = typeof req.body === "string" ? req.body : "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    res.status(400).json(jsonRpcError(null, -32700, "Parse error: body is not valid JSON"));
    return;
  }

  const reason = invalidRequestReason(parsed);
  if (reason !== null) {
    res.status(400).json(jsonRpcError(messageId(parsed), -32600, `Invalid Request: ${reason}`));
    return;
  }

  try {
    if (Array.isArray(parsed)) {
      const results = (await Promise.all(parsed.map((entry) => handleOne(entry as Record<string, unknown>)))).filter(
        (entry): entry is JsonRpcMessage => entry !== undefined,
      );
      if (results.length === 0) {
        res.status(202).end(); // an all-notifications batch gets no response body
        return;
      }
      res.status(200).json(results);
      return;
    }

    const result = await handleOne(parsed as Record<string, unknown>);
    if (result === undefined) {
      res.status(202).end(); // a bare notification gets no response body
      return;
    }
    res.status(200).json(result);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    res.status(500).json(jsonRpcError(messageId(parsed), -32603, `Internal error: ${detail}`));
  }
}

/** Streamable HTTP allows a standalone server→client SSE stream on GET; this server offers none. */
export function getMcp(_req: Request, res: Response): void {
  res
    .set("Cache-Control", "no-store")
    .set("Allow", "POST")
    .status(405)
    .json(jsonRpcError(null, -32601, "This MCP server does not offer a GET event stream; POST JSON-RPC instead"));
}

/** Session teardown is meaningless for a stateless server. */
export function deleteMcp(_req: Request, res: Response): void {
  res
    .set("Cache-Control", "no-store")
    .set("Allow", "POST")
    .status(405)
    .json(jsonRpcError(null, -32601, "This MCP server is stateless; there is no session to delete"));
}
