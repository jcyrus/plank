import { Loading, Skeleton } from "@/components/ui/skeleton";

const COLUMNS = [
  ["h-18", "h-24", "h-18", "h-28"],
  ["h-24", "h-18", "h-24"],
  ["h-18", "h-18"],
  ["h-24"],
];

/** In the group above the board's layout, because a loading file does not cover a layout beside it. */
export default function BoardLoading() {
  return (
    <Loading label="Loading board" className="flex flex-col gap-3.5">
      <div className="-mx-4 -mt-4 flex h-12 items-center justify-between border-b px-4 md:-mx-6 md:-mt-5 md:px-6">
        <Skeleton className="h-6 w-36 rounded-[8px]" />
        <Skeleton className="h-8 w-32 rounded-[9px]" />
      </div>
      <div className="flex items-start gap-3.5 overflow-hidden">
        {COLUMNS.map((cards, column) => (
          <div
            key={column}
            className="grid w-[17.5rem] shrink-0 gap-2 rounded-2xl border border-border/75 bg-column p-2"
          >
            <Skeleton className="mx-1.5 my-2 h-4 w-24 rounded-full" />
            {cards.map((height, card) => (
              <div
                key={card}
                className={`grid content-between rounded-[11px] bg-card px-3 py-2.5 shadow-(--card-shadow) ${height}`}
              >
                <Skeleton className="h-3 w-14" />
                <Skeleton className="h-3.5 w-4/5" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </Loading>
  );
}
