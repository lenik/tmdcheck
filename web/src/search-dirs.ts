import { invoke } from "@tauri-apps/api/core";
import { rt } from "./state";

interface SearchDirs {
  dirs: string[];
  tmdpath: string[];
  project: string;
  file: string;
}

let generation = 0;

function chinese(): boolean {
  const locale = rt.doc.settings.locale;
  if (locale && locale !== "auto") return locale.toLowerCase().startsWith("zh");
  return (document.documentElement.lang || navigator.language).toLowerCase().startsWith("zh");
}

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

export function loadSearchDirs(form: HTMLFormElement): void {
  const general = form.querySelector<HTMLElement>('.settings-page[data-settings-page="general"]');
  if (!general) return;
  let box = general.querySelector<HTMLElement>("#search-dirs-settings");
  if (!box) {
    box = node("div", "", "search-dirs-settings");
    box.id = "search-dirs-settings";
    box.style.cssText = "margin: 12px 0; display: flex; flex-direction: column; gap: 8px;";
    general.insertBefore(box, general.querySelector("#grp-proxy"));
    // These controls are stored separately from the main application settings.
    for (const event of ["input", "change"]) {
      box.addEventListener(event, (e) => e.stopPropagation());
    }
  }
  const container = box;
  const current = ++generation;
  const tr = (en: string, zh: string) => chinese() ? zh : en;
  container.replaceChildren(node("div", tr("Default search directories", "默认搜索目录"), "settings-group-title"));

  void invoke<SearchDirs>("get_search_dirs").then((data) => {
    if (current !== generation) return;
    let dirs = [...data.dirs];
    const help = node("div", tr(
      `Default directories searched by the tmd command. Saved separately in ${data.file}.`,
      `tmd 命令默认搜索的目录。单独保存在 ${data.file} 中。`,
    ));
    help.style.cssText = "font-size: 12px; opacity: .8; overflow-wrap: anywhere;";
    const list = node("div");
    list.style.cssText = "display: flex; flex-direction: column; gap: 4px;";
    const row = node("div");
    row.style.cssText = "display: flex; gap: 6px; flex-wrap: wrap;";
    const input = node("input");
    input.type = "text";
    input.id = "search-dir-input";
    input.placeholder = "~/Documents";
    input.setAttribute("aria-label", tr("Search directory", "搜索目录"));
    input.style.cssText = "flex: 1; min-width: 120px;";
    const add = node("button", tr("Add", "添加"));
    const browse = node("button", tr("Browse…", "浏览…"));
    add.type = browse.type = "button";
    add.id = "search-dir-add";
    browse.id = "search-dir-browse";
    row.append(input, add, browse);
    const status = node("div");
    status.id = "search-dirs-status";
    status.setAttribute("role", "status");
    status.style.cssText = "font-size: 12px; overflow-wrap: anywhere;";

    let queue = Promise.resolve();
    // Compute updates from the latest saved list when several actions are queued.
    const update = (change: (dirs: string[]) => string[], clearInput = false) => {
      queue = queue.then(async () => {
        try {
          dirs = await invoke<string[]>("save_search_dirs", { dirs: change([...dirs]) });
          if (clearInput) input.value = "";
          status.textContent = tr("Search directories saved.", "搜索目录已保存。");
          status.style.color = "";
        } catch (e) {
          status.textContent = String(e);
          status.style.color = "#c0392b";
        }
        paint();
      });
    };
    const paint = () => {
      list.replaceChildren();
      if (!dirs.length) {
        const empty = node("div", tr("No default search directories configured.", "尚未设置默认搜索目录。"));
        empty.style.cssText = "font-size: 12px; opacity: .75;";
        list.append(empty);
      }
      for (const dir of dirs) {
        const item = node("div", "", "search-dir-item");
        item.style.cssText = "display: flex; align-items: center; gap: 6px;";
        const label = node("span", dir);
        label.style.cssText = "flex: 1; min-width: 0; overflow-wrap: anywhere;";
        const remove = node("button", tr("Remove", "移除"));
        remove.type = "button";
        remove.setAttribute("aria-label", `${tr("Remove", "移除")} ${dir}`);
        remove.addEventListener("click", () => update((all) => all.filter((d) => d !== dir)));
        item.append(label, remove);
        list.append(item);
      }
    };
    const addInput = () => {
      const value = input.value.trim();
      if (value) update((all) => [...all, value], true);
    };
    add.addEventListener("click", addInput);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        addInput();
      }
    });
    browse.addEventListener("click", () => {
      void invoke<string | null>("pick_search_dir").then((dir) => {
        if (dir) update((all) => [...all, dir]);
      }).catch((e) => {
        status.textContent = String(e);
        status.style.color = "#c0392b";
      });
    });

    const automatic = node("div");
    automatic.id = "search-dirs-automatic";
    automatic.style.cssText = "font-size: 12px; overflow-wrap: anywhere;";
    automatic.append(node("div", tr(
      "tmd also searches TMDPATH and the project directory in use:",
      "tmd 还会搜索 TMDPATH 和当前使用的项目目录：",
    )));
    const ul = node("ul");
    ul.style.cssText = "margin: 4px 0 0; padding-left: 20px;";
    if (data.project) ul.append(node("li", `${tr("Current project", "当前项目")}: ${data.project}`));
    for (const dir of data.tmdpath) ul.append(node("li", `TMDPATH: ${dir}`));
    if (!data.tmdpath.length) ul.append(node("li", tr("TMDPATH is not set.", "未设置 TMDPATH。")));
    automatic.append(ul);

    container.append(help, list, row, status, automatic);
    paint();
  }).catch((e) => {
    if (current !== generation) return;
    const error = node("div", String(e));
    error.style.color = "#c0392b";
    container.append(error);
  });
}
