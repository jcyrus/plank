/** What a new knowledgebase page can begin with. */
export const STARTERS: { name: string; hint: string; title: string; body: string; kind?: "table" }[] = [
  {
    name: "Onboarding",
    hint: "What someone new needs to know and do",
    title: "Onboarding",
    body: `## Start here

What this project is, and who it is for.

## First day

- [ ] Get access to the tools below
- [ ] Read the project spec
- [ ] Pick up a first task

## Tools and access

| Tool | What it is for | Who to ask |
| --- | --- | --- |
|  |  |  |

## How we work

Where to ask questions, and how work gets reviewed.
`,
  },
  {
    name: "Project spec",
    hint: "The problem, the scope and the decisions",
    title: "Project spec",
    body: `## Problem

What is wrong today, and for whom.

## Goals

- What will be true once this is done

## Not included

- What this project leaves out

## How it works

The approach, in enough detail to build it.

## Open questions

- What still needs deciding
`,
  },
  { name: "Blank page", hint: "Start from nothing", title: "Untitled", body: "" },
  { name: "Table", hint: "Rows with typed columns, such as contacts or accounts", title: "Untitled table", body: "", kind: "table" },
];
