/** Native Admin editor URLs; independent of remote mappings and sync state. */
const paths: Readonly<Record<string, string>> = Object.freeze({
  breeds: "/admin/plemena",
  directory: "/admin/adresar",
  events: "/admin/podujatia",
  eshops: "/admin/recenzie/eshopy",
  organizations: "/admin/organizacie",
  adoptions: "/admin/adopcie",
  "help-cases": "/admin/pomoc",
  "lost-found": "/admin/stratene-najdene",
});

export function adminProfileEditorHref(scope: string, id: unknown): string | null {
  const key = scope.startsWith("directory:") ? "directory" : scope;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || !Object.hasOwn(paths, key)) return null;
  return paths[key] + "/" + id;
}
