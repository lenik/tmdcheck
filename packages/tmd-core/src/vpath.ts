export function isIcloudPath(path: string | null | undefined): boolean {
  return Boolean(path && path.startsWith("icloud://"));
}

export function isWindowsPath(path: string | null | undefined): boolean {
  return Boolean(path && (/^[a-zA-Z]:[\\/]/.test(path) || path.startsWith("\\\\")));
}

function windowsRoot(path: string): string {
  const drive = path.match(/^[a-zA-Z]:[\\/]/);
  if (drive) return `${path.slice(0, 2)}\\`;
  const parts = path.slice(2).split(/[\\/]/);
  return `\\\\${parts.slice(0, 2).join("\\")}`;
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
  if (isWindowsPath(path)) {
    const normalized = path.replace(/\//g, "\\");
    const root = windowsRoot(normalized);
    const trimmed = normalized.length > root.length ? normalized.replace(/\\+$/, "") : normalized;
    if (trimmed.length <= root.length) return root;
    const cut = trimmed.lastIndexOf("\\");
    if (cut < root.length) return root;
    return trimmed.slice(0, cut);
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
  if (isWindowsPath(path)) return path.split(/[\\/]/).filter(Boolean).pop() || path;
  return path.split("/").filter(Boolean).pop() || path;
}

export function joinPath(dir: string, name: string): string {
  if (isIcloudPath(dir)) {
    const root = dir.replace(/\/$/, "");
    return `${root}/${name}`;
  }
  if (dir === "/") return `/${name}`;
  if (isWindowsPath(dir)) {
    return `${dir.replace(/[\\/]+$/, "")}\\${name.replace(/\//g, "\\")}`;
  }
  return `${dir.replace(/\/$/, "")}/${name}`;
}
