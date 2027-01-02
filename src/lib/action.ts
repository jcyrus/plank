import "server-only";
import { notFound, unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import { UserError } from "@/services/errors";
import type { StartedImport } from "@/services/imports";
import { WorkspaceNotFoundError } from "./db/tenant";
import type { BoardMemoryData } from "./drafts";

export interface ActionState {
  error?: string;
  success?: string;
  /** An invitation link to copy, shown once. */
  link?: string;
  credentials?: string;
  /** Someone else saved first, and this change was not applied. */
  conflict?: boolean;
  /** Where the browser should send the file. */
  upload?: { id: string; url: string };
  started?: StartedImport;
  /** The task that was just added. */
  created?: { key: string; number: number };
  /** The knowledgebase page that was just added. */
  page?: { id: string };
  /** The table row that was just added. */
  row?: { id: string };
  /** How many tasks the import has added so far. */
  imported?: number;
  /** Latest saved board memory (or the conflicting version). */
  proposal?: {content:string; warnings:string[]};
  memory?: BoardMemoryData;
}

/** Validates input and turns failures into messages people can act on. */
export async function runAction<S extends z.ZodType>(
  schema: S,
  input: unknown,
  run: (input: z.output<S>) => Promise<ActionState>,
  translate: (error: unknown) => unknown = (error) => error,
): Promise<ActionState> {
  const parsed = schema.safeParse(input);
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

export const formAction = <S extends z.ZodType>(
  schema: S,
  form: FormData,
  run: (input: z.output<S>) => Promise<ActionState>,
  translate?: (error: unknown) => unknown,
): Promise<ActionState> => runAction(schema, Object.fromEntries(form), run, translate);
