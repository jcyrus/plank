"use client";

import { FileUpIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { importTasksAction, startImportAction } from "@/app/w/[slug]/import/actions";
import { Field } from "@/components/common/form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { assign, type ImportBundle, ImportFileError, suggestPeople } from "@/lib/import/bundle";
import { onLeave } from "@/lib/leave";
import type { StartedImport } from "@/services/imports";

interface Props {
  slug: string;
  boards: { people: string[]; id: string; key: string; name: string; columns: { id: string; name: string }[] }[];
  members: { admin: boolean; id: string; name: string; email: string }[];
}
interface Source {
  fileName: string;
  bundles: ImportBundle[];
}
const MAX_BYTES = 200 * 1024 * 1024;

export function Importer(props: Props) {
  const [source, setSource] = useState<Source>();
  const [chosen, setChosen] = useState(0);
  const [reading, setReading] = useState<string>();
  const [error, setError] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  async function read(file: File) {
    setError(undefined);
    setReading(`Reading ${file.name}`);
    try {
      if (/\.zip$/i.test(file.name)) throw new ImportFileError("Unzip the download first, then choose the file inside it.");
      if (file.size > MAX_BYTES) throw new ImportFileError("That file is over 200 MB. Export fewer projects at a time.");
      // Loaded only when needed, because no other page uses the converters.
      const readFile = /\.csv$/i.test(file.name)
        ? (await import("@/lib/import/jira")).readJira
        : (await import("@/lib/import/plane")).readPlane;
      const bundles = await readFile(await file.text(), (done) => setReading(`Reading ${file.name}: ${done} tasks`));
      setChosen(0);
      setSource({ fileName: file.name, bundles });
    } catch (caught) {
      setError(caught instanceof ImportFileError ? caught.message : "That file could not be read. Export it again and retry.");
    }
    setReading(undefined);
  }

  const bundle = source?.bundles[chosen];
  if (source && bundle) {
    return (
      <div className="grid gap-8">
        {source.bundles.length > 1 && (
          <Field label="Project to import" htmlFor="project" hint="Import the others afterwards, one at a time.">
            <NativeSelect id="project" value={chosen} onChange={(event) => setChosen(Number(event.target.value))}>
              {source.bundles.map(({ project, tasks }, index) => (
                <NativeSelectOption key={project.key} value={index}>
                  {project.name} ({tasks.length})
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Preview
          key={`${source.fileName}-${chosen}`}
          {...props}
          fileName={source.fileName}
          bundle={bundle}
          onReset={() => setSource(undefined)}
        />
      </div>
    );
  }
  return (
    <section
      className="grid justify-items-start gap-3 rounded-lg border border-dashed p-6"
      aria-label="Choose a file"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const file = event.dataTransfer.files[0];
        if (file && !reading) void read(file);
      }}
    >
      <p>Choose a Jira export (.csv) or a Plane export (.json). You can check everything before it is imported.</p>
      <input
        ref={input}
        type="file"
        accept=".csv,.json,text/csv,application/json"
        hidden
        aria-label="Export file"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void read(file);
        }}
      />
      <Button disabled={Boolean(reading)} onClick={() => input.current?.click()}>
        <FileUpIcon /> Choose file
      </Button>
      <p role="status" className="text-muted-foreground empty:hidden">
        {reading}
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </section>
  );
}

const count = (amount: number, noun: string) => `${amount.toLocaleString("en")} ${noun}${amount === 1 ? "" : "s"}`;
const NEW = "new:";
const NOBODY = "";

function Preview({
  slug,
  boards,
  members: directory,
  fileName,
  bundle,
  onReset,
}: Props & { fileName: string; bundle: ImportBundle; onReset: () => void }) {
  const key = bundle.project.key.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^[0-9]+/, "").slice(0, 10);
  // Importing the same project again belongs on the board it already has.
  const [target, setTarget] = useState(boards.find((board) => board.key === key)?.id ?? NEW);
  const [name, setName] = useState(bundle.project.name.slice(0, 80));
  const [boardKey, setBoardKey] = useState(key);
  // Only what the person changed. Everything else follows the suggestion, even as members join.
  const [people, setPeople] = useState<Record<string, string>>({});
  const [columns, setColumns] = useState<Record<string, string>>({});
  const [withExtras, setWithExtras] = useState(false);

  const [progress, setProgress] = useState<{ done: number; added: number; running: boolean }>();
  const [error, setError] = useState<string>();
  /** Survives a failed batch, so trying again carries on instead of starting over. */
  const started = useRef<StartedImport>(undefined);
  const [boardLink, setBoardLink] = useState<string>();

  const board = boards.find(({ id }) => id === target);
  const [restricted, setRestricted] = useState(false);
  const members = directory.filter((m) => board ? board.people.includes(m.id) : !restricted || m.admin);
  const suggested = suggestPeople(bundle.people, members);
  const personFor = (id: string): string | null => {
    // Names come from the file, so one could match something built in, such as "constructor".
    const picked = Object.hasOwn(people, id) ? people[id] : undefined;
    if (picked === undefined) return suggested[id] ?? null;
    return members.some((member) => member.id === picked) ? picked : null;
  };
  const mapping = Object.fromEntries(bundle.people.map(({ id }) => [id, personFor(id)]));
  const unmatched = bundle.people.filter(({ id }) => !mapping[id]);
  const assignments = bundle.tasks.map((task) => assign(task, mapping));
  const noted = assignments.filter((assignment) => assignment.unmatched.length).length;
  const nameOf = new Map(bundle.people.map((person) => [person.id, person.name]));

  const columnFor = (status: string): string => {
    const options = board ? board.columns.map(({ id }) => id) : bundle.statuses.map((other) => NEW + other);
    const picked = Object.hasOwn(columns, status) ? columns[status] : undefined;
    if (picked && (options.includes(picked) || picked === NEW + status)) return picked;
    const same = board?.columns.find((column) => column.name.toLowerCase() === status.toLowerCase());
    return same?.id ?? NEW + status;
  };
  const extras = new Set(bundle.tasks.flatMap((task) => task.extras));
  const labelsOf = (task: ImportBundle["tasks"][number]) => [...task.labels, ...(withExtras ? task.extras : [])];
  const running = progress?.running ?? false;
  const finished = progress && !running && progress.done === bundle.tasks.length;

  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const result = useRef<HTMLHeadingElement>(null);
  // The form it replaces held the focus.
  useEffect(() => result.current?.focus(), [finished]);
  useEffect(() => {
    if (!running) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    const stop = onLeave(() => window.confirm("The import is still running. Leave and stop it part-way? To add the rest later, import the same file again."));
    return () => {
      window.removeEventListener("beforeunload", warn);
      stop();
    };
  }, [running]);

  function describe(index: number): string {
    const { assigneeIds, unmatched: names } = assignments[index]!;
    const { description } = bundle.tasks[index]!;
    if (!names.length) return description;
    const list = names.map((id) => nameOf.get(id)?.replace(/[\\`*_[\]<>#~|]/g, "\\$&")).join(", ");
    return [description, `*${assigneeIds.length ? "Also assigned" : "Originally assigned"}: ${list}*`].filter(Boolean).join("\n\n");
  }

  /** Splits what is left by count and size, because one request can hold only so much. */
  function nextBatch(from: number, at: StartedImport) {
    const batch = [];
    let size = 0;
    for (let index = from; index < bundle.tasks.length && batch.length < 100; index++) {
      const task = bundle.tasks[index]!;
      const item = {
        key: task.key,
        title: task.title,
        description: describe(index),
        columnId: at.columns[task.status]!,
        priority: task.priority,
        assigneeIds: assignments[index]!.assigneeIds,
        dueDate: task.dueDate,
        archived: task.archived,
        createdAt: task.createdAt,
        labelIds: [...new Set(labelsOf(task).flatMap((label) => at.labels[label] ?? []))].slice(0, 100),
        comments: task.comments,
      };
      size += JSON.stringify(item).length;
      if (batch.length && size > 700_000) break;
      batch.push(item);
    }
    return batch;
  }

  async function run() {
    let { done, added } = progress ?? { done: 0, added: 0 };
    setError(undefined);
    setProgress({ done, added, running: true });
    try {
      if (!started.current) {
        const state = await startImportAction(slug, {
          fileName,
          board: board ? { id: board.id } : { name, key: boardKey, visibility: restricted ? "restricted" : "workspace" },
          statuses: bundle.statuses.map((status) => {
            const value = columnFor(status);
            return { name: status, column: value.startsWith(NEW) ? { name: value.slice(NEW.length) } : { id: value } };
          }),
          labels: [...new Set(bundle.tasks.flatMap(labelsOf))],
        });
        if (!state.started) throw new ImportFileError(state.error);
        started.current = state.started;
        setBoardLink(`/w/${slug}/b/${state.started.boardKey}`);
      }
      while (done < bundle.tasks.length && !gone.current) {
        const batch = nextBatch(done, started.current);
        const state = await importTasksAction(slug, { importId: started.current.id, tasks: batch });
        if (state.error) throw new ImportFileError(state.error);
        done += batch.length;
        added = state.imported ?? added;
        setProgress({ done, added, running: true });
      }
    } catch (caught) {
      setError(caught instanceof ImportFileError ? caught.message : "Plank could not be reached. Check your connection, then continue. Nothing will be added twice.");
    }
    setProgress({ done, added, running: false });
  }

  if (finished) {
    const skipped = bundle.tasks.length - progress.added;
    return (
      <section className="grid justify-items-start gap-3" aria-label="Import result">
        <div role="status">
          <h2 ref={result} tabIndex={-1} className="outline-none">
            Imported {count(progress.added, "task")}
          </h2>
        </div>
        {skipped > 0 && <p>{count(skipped, "task")} skipped, already on this board.</p>}
        <div className="flex gap-2">
          <Link href={boardLink!} className={buttonVariants()}>
            Open board
          </Link>
          <Button variant="outline" onClick={onReset}>
            Import another file
          </Button>
        </div>
      </section>
    );
  }

  return (
    <form
      className="grid gap-8"
      aria-label="Import preview"
      onSubmit={(event) => {
        event.preventDefault();
        if (!running) void run();
      }}
    >
      <div className="grid justify-items-start gap-1">
        <h2>{bundle.project.name}</h2>
        <p className="text-muted-foreground">
          {[
            count(bundle.tasks.length, "task"),
            count(bundle.tasks.reduce((sum, task) => sum + task.comments.length, 0), "comment"),
            count(new Set(bundle.tasks.flatMap(({ labels }) => labels.map((label) => label.toLowerCase()))).size, "label"),
          ].join(", ")}{" "}
          in {fileName}
        </p>
        {bundle.warnings.map((warning) => (
          <p key={warning} className="mt-2 rounded-md border px-3 py-2">
            {warning}
          </p>
        ))}
      </div>

      {/* Once the import has begun, changing these would split it across two sets of answers. */}
      <fieldset disabled={running || Boolean(boardLink)} className="grid min-w-0 gap-8">
        <section className="grid gap-3" aria-labelledby="import-board">
          <h2 id="import-board">Board</h2>
          <NativeSelect aria-label="Import into" value={target} onChange={(event) => setTarget(event.target.value)}>
            <NativeSelectOption value={NEW}>New board</NativeSelectOption>
            {boards.map(({ id, key: existing, name: title }) => (
              <NativeSelectOption key={id} value={id}>
                {title} ({existing})
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {!board && (
            <div className="flex flex-wrap items-start gap-4">
              <label className="flex items-center gap-2"><input type="checkbox" checked={restricted} onChange={(e) => setRestricted(e.target.checked)} />
                Restricted board · Only workspace admins until you add members
              </label>
              <Field label="Board name" htmlFor="board-name">
                <Input id="board-name" required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
              </Field>
              <Field
                label="Key"
                htmlFor="board-key"
                hint={boardKey === bundle.project.key ? "Tasks keep their original numbers." : "Tasks keep their numbers only with the original key."}
              >
                <Input
                  id="board-key"
                  required
                  maxLength={10}
                  className="w-32"
                  value={boardKey}
                  onChange={(event) => setBoardKey(event.target.value.toUpperCase())}
                />
              </Field>
            </div>
          )}
        </section>

        {bundle.people.length > 0 && (
          <section className="grid gap-3" aria-labelledby="import-people">
            <div className="grid gap-1">
              <h2 id="import-people">Assignees</h2>
              <p className="text-muted-foreground">
                Choose who each person is in this workspace. Matches by email or full name are filled in.
              </p>
            </div>
            <ul className="divide-y border-y">
              {bundle.people.map((person) => (
                <li key={person.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2">
                  <span className="grid min-w-0">
                    <span className="truncate">{person.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {[person.email, count(person.tasks, "task")].filter(Boolean).join(", ")}
                    </span>
                  </span>
                  <NativeSelect
                    className="w-60 max-w-full"
                    aria-label={`${person.name}${person.email ? ` (${person.email})` : ""} in this workspace`}
                    value={mapping[person.id] ?? NOBODY}
                    onChange={(event) => setPeople((all) => ({ ...all, [person.id]: event.target.value }))}
                  >
                    <NativeSelectOption value={NOBODY}>Leave unassigned</NativeSelectOption>
                    {members.map((member) => (
                      <NativeSelectOption key={member.id} value={member.id}>
                        {members.some(({ id, name: other }) => id !== member.id && other === member.name)
                          ? `${member.name} (${member.email})`
                          : member.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </li>
              ))}
            </ul>
            <div className="grid gap-1 text-muted-foreground" role="status">
              {unmatched.length > 0 && (
                <p>
                  {unmatched.length === 1 ? "1 person is" : `${unmatched.length} people are`} not matched to anyone. Missing someone?{" "}
                  <a
                    href={`/w/${slug}/members`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-foreground underline underline-offset-4"
                  >
                    Invite them in a new tab
                  </a>
                  . They appear here once they join.
                </p>
              )}
              {noted > 0 && (
                <p>{count(noted, "task")} will name unmatched people in the description instead.</p>
              )}
            </div>
          </section>
        )}

        <section className="grid gap-3" aria-labelledby="import-columns">
          <h2 id="import-columns">Columns</h2>
          <ul className="divide-y border-y">
            {bundle.statuses.map((status) => (
              <li key={status} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 py-2">
                <span className="grid min-w-0">
                  <span className="truncate">{status}</span>
                  <span className="text-xs text-muted-foreground">
                    {count(bundle.tasks.filter((task) => task.status === status).length, "task")}
                  </span>
                </span>
                <NativeSelect
                  className="w-60 max-w-full"
                  aria-label={`Column for ${status}`}
                  value={columnFor(status)}
                  onChange={(event) => setColumns((all) => ({ ...all, [status]: event.target.value }))}
                >
                  {(board ? [status] : bundle.statuses).map((column) => (
                    <NativeSelectOption key={column} value={NEW + column}>
                      {board ? `New column: ${column}` : column}
                    </NativeSelectOption>
                  ))}
                  {board?.columns.map((column) => (
                    <NativeSelectOption key={column.id} value={column.id}>
                      {column.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </li>
            ))}
          </ul>
        </section>

        {extras.size > 0 && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={withExtras} onChange={(event) => setWithExtras(event.target.checked)} />
            Turn {bundle.extras} into labels ({extras.size})
          </label>
        )}
      </fieldset>

      {(bundle.dropped.length > 0 || (extras.size > 0 && !withExtras)) && (
        <section className="grid gap-2" aria-labelledby="import-dropped">
          <h2 id="import-dropped">Left out</h2>
          <ul className="list-disc pl-5 text-muted-foreground">
            {bundle.dropped.map((item) => (
              <li key={item}>{item}</li>
            ))}
            {extras.size > 0 && !withExtras && <li>{bundle.extras[0]!.toUpperCase() + bundle.extras.slice(1)}: {extras.size}</li>}
          </ul>
        </section>
      )}

      <div className="grid justify-items-start gap-3">
        {progress && (
          <div className="grid w-full gap-1.5" role="status">
            <progress className="h-2 w-full accent-primary" max={bundle.tasks.length} value={progress.done} aria-label="Import progress" />
            {progress.done} of {count(bundle.tasks.length, "task")}
          </div>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" disabled={running}>
            {running ? "Importing" : boardLink ? "Continue import" : `Import ${count(bundle.tasks.length, "task")}`}
          </Button>
          {!running && (
            <Button type="button" variant="outline" onClick={onReset}>
              Choose another file
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
