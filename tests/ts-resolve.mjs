const core = new URL("../packages/tmd-core/src/", import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "@tmd/core") {
    return nextResolve(new URL("index.ts", core).href, context);
  }
  if (/^@tmd\/core\/(doc-ast|task-syntax|task-ext|schedule|render)$/.test(specifier)) {
    return nextResolve(new URL(`${specifier.slice("@tmd/core/".length)}.ts`, core).href, context);
  }
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[cm]?[jt]s$/.test(specifier)
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    throw err;
  }
}
