export function isIcloudPath(path: string | null | undefined): boolean {
  return Boolean(path && path.startsWith("icloud://"));
}

export function parentPath(path: string): string {
  if (isIcloudPath(path)) {
    const rest = path.slice("icloud://".length);
    const slash = rest.indexOf("/");
    if (slash < 0) return path;
    const id = rest.slice(0, slash);
    const rel = rest.slice(slash + 1);
    const cut = rel.lastIndexOf("/");
    if (cut < 0) return `icloud://${id}`;
    return `icloud://${id}/${rel.slice(0, cut)}`;
  }
  const cut = path.lastIndexOf("/");
  if (cut <= 0) return path.startsWith("/") ? "/" : path;
  return path.slice(0, cut) || "/";
}

export function pathBase(path: string): string {
  if (isIcloudPath(path)) {
    const rest = path.slice("icloud://".length);
    const slash = rest.lastIndexOf("/");
    return slash < 0 ? rest : rest.slice(slash + 1) || rest;
  }
  if (path === "/") return "/";
  return path.split("/").filter(Boolean).pop() || path;
}

export function joinPath(dir: string, name: string): string {
  if (isIcloudPath(dir)) {
    const root = dir.replace(/\/$/, "");
    return `${root}/${name}`;
  }
  if (dir === "/") return `/${name}`;
  return `${dir.replace(/\/$/, "")}/${name}`;
}
