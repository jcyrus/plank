import {
  closestCenter,
  type ClientRect,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
  pointerWithin,
  type UniqueIdentifier,
} from "@dnd-kit/core";

type HasData = { data: { current?: Record<string, unknown> } } | null | undefined;

export const isColumn = (item: HasData): boolean => item?.data.current?.type === "column";

/** Columns land on columns. A task lands on the nearest task in the column under it. */
export const detectCollisions: CollisionDetection = (args) => {
  const { active, droppableContainers, collisionRect } = args;
  const columns = { ...args, droppableContainers: droppableContainers.filter(isColumn) };
  if (isColumn(active)) return closestCenter(columns);

  const point = args.pointerCoordinates ?? {
    x: collisionRect.left + collisionRect.width / 2,
    y: collisionRect.top + collisionRect.height / 2,
  };
  // Between or beyond the columns, the nearest one counts.
  const column = pointerWithin({ ...columns, pointerCoordinates: point })[0] ?? closestCenter(columns)[0];
  if (!column) return [];
  const inside = droppableContainers.filter(({ data }) => data.current?.columnId === column.id);
  return inside.length ? closestCenter({ ...args, droppableContainers: inside }) : [column];
};

/** Up and down go by task, left and right by column. */
export const keyboardCoordinates: KeyboardCoordinateGetter = (event, { active, context }) => {
  const vertical = event.code === "ArrowUp" || event.code === "ArrowDown";
  if (!vertical && event.code !== "ArrowLeft" && event.code !== "ArrowRight") return;
  event.preventDefault();
  const step = event.code === "ArrowDown" || event.code === "ArrowRight" ? 1 : -1;
  const { collisionRect, droppableContainers, droppableRects, over } = context;
  if (!collisionRect) return;

  const items = droppableContainers.getEnabled().flatMap(({ id, data }) => {
    const rect = droppableRects.get(id);
    return rect ? [{ id, rect, column: isColumn({ data }), columnId: data.current?.columnId as UniqueIdentifier }] : [];
  });
  const columns = items.filter(({ column }) => column).sort((a, b) => a.rect.left - b.rect.left);
  const currentId = over?.id ?? active;
  const current = items.find(({ id }) => id === currentId);
  if (!current) return;
  const nextColumn = columns[columns.findIndex(({ id }) => id === (current.columnId ?? current.id)) + step];

  if (isColumn(context.active)) {
    return vertical || !nextColumn ? undefined : { x: nextColumn.rect.left, y: nextColumn.rect.top };
  }
  const tasksIn = (columnId: UniqueIdentifier) =>
    items.filter((item) => item.columnId === columnId).sort((a, b) => a.rect.top - b.rect.top);
  const middle = (rect: ClientRect) => rect.top + rect.height / 2;
  const centredOn = (rect: ClientRect) => ({ x: rect.left, y: middle(rect) - collisionRect.height / 2 });

  if (vertical) {
    const tasks = tasksIn(current.columnId);
    const next = tasks[tasks.indexOf(current) + step];
    return next && centredOn(next.rect);
  }
  if (!nextColumn) return;
  const distance = ({ rect }: { rect: ClientRect }) => Math.abs(middle(rect) - middle(collisionRect));
  const [nearest] = tasksIn(nextColumn.id).sort((a, b) => distance(a) - distance(b));
  return nearest ? centredOn(nearest.rect) : { x: nextColumn.rect.left, y: collisionRect.top };
};
