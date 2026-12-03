export type MediaGalleryPathEntry = {
  id: string;
  name: string;
  parent_id?: string | null;
};

export function mediaGalleryPath<T extends MediaGalleryPathEntry>(
  byId: ReadonlyMap<string, T>,
  id: string,
): T[] {
  const path: T[] = [];
  const visited = new Set<string>();
  let current = byId.get(id);
  while (current && !visited.has(current.id)) {
    path.push(current);
    visited.add(current.id);
    current = current.parent_id ? byId.get(current.parent_id) : undefined;
  }
  return path.reverse();
}
