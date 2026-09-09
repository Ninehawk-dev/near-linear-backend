import { z } from "zod";

/** POST /auth/logout-all?exceptCurrent=true keeps the calling session alive ("keep this device"). */
export const logoutAllQuerySchema = z.object({
  exceptCurrent: z
    .string()
    .optional()
    .transform((v) => v === "true"),
});

export const sessionIdParamSchema = z.object({
  id: z.string().min(1),
});

export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, "password must be at least 8 characters"),
  name: z.string().trim().min(1).optional(),
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;
