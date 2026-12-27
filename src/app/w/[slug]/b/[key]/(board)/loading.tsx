import { Loading, Skeleton } from "@/components/ui/skeleton";

const COLUMNS = [
  ["h-16", "h-22", "h-16", "h-26"],
  ["h-22", "h-16", "h-22"],
  ["h-16", "h-16"],
  ["h-22"],
];

/** In the group above the board's layout, because a loading file does not cover a layout beside it. */
export default function BoardLoading() {
  return (
    <Loading label="Loading board" className="flex flex-col gap-4">
      <div className="flex h-8 items-center justify-between">
        <Skeleton className="h-5 w-36" />
        <Skeleton className="h-7 w-28" />
      </div>
      <div className="flex items-start gap-3 overflow-hidden">
        {COLUMNS.map((cards, column) => (
          <div key={column} className="grid w-72 shrink-0 gap-1.5 rounded-lg bg-column p-1.5">
            <Skeleton className="mx-1.5 my-2 h-4 w-24" />
            {cards.map((height, card) => (
              <div key={card} className={`grid content-between rounded-md border bg-card px-2.5 py-2.5 ${height}`}>
                <Skeleton className="h-3.5 w-4/5" />
                <Skeleton className="h-3 w-14" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </Loading>
  );
}
