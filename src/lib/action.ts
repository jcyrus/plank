import "server-only";
import { notFound, unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { UserError } from "@/services/errors";
import { WorkspaceNotFoundError } from "./db/tenant";

export interface ActionState {
  error?: string;
  success?: string;
  /** An invitation link to copy, shown once. */
  link?: string;
}

/** Validates form data and turns failures into messages people can act on. */
export async function formAction<S extends z.ZodType>(
  schema: S,
  form: FormData,
  run: (input: z.output<S>) => Promise<ActionState>,
  translate: (error: unknown) => unknown = (error) => error,
): Promise<ActionState> {
  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again." };
  try {
    return await run(parsed.data);
  } catch (caught) {
    unstable_rethrow(caught);
    if (caught instanceof WorkspaceNotFoundError) notFound();
    const error = translate(caught);
    if (error instanceof UserError) return { error: error.message };
    console.error("Action failed:", error);
    return { error: "Something went wrong and nothing was saved. Try again." };
  }
}
