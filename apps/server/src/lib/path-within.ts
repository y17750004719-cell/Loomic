import { isAbsolute, relative, resolve, sep } from "node:path";

/** Compare filesystem paths without assuming a platform's separator or drive. */
export function isWithinRoot(root: string, target: string): boolean {
  const path = relative(resolve(root), resolve(target));
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}
