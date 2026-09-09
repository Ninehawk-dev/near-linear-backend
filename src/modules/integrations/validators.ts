import { z } from "zod";

/** Ported verbatim from frontend/src/app/api/integrations/inbound/route.ts. */
export const inboundSchema = z.object({
  provider: z.enum(["slack", "msteams"]),
  workspaceName: z.string().min(1),
  channel: z.string().min(1),
  author: z.string().min(1),
  text: z.string().min(1),
  /** Provider event id. Optional; supplying it makes retries safe (§7.5). */
  messageId: z.string().min(1).optional(),
});
export type InboundMessage = z.infer<typeof inboundSchema>;

export const createConnectionSchema = z.object({
  provider: z.enum(["slack", "msteams"]),
  workspaceName: z.string().trim().min(1),
  channels: z.array(z.object({ id: z.string().min(1), name: z.string().min(1) })).default([]),
});

export const createRuleSchema = z.object({
  channelId: z.string().min(1).default("*"),
  teamId: z.string().min(1),
  triggerMode: z.enum(["mention", "command", "all"]).default("command"),
  defaultPriority: z.number().int().min(0).max(4).optional(),
  defaultLabelIds: z.array(z.string()).optional(),
});

export const connectionIdParamSchema = z.object({ id: z.string().min(1) });
export const ruleParamsSchema = z.object({ id: z.string().min(1), ruleId: z.string().min(1) });
