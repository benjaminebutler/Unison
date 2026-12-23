import { createChat } from "./renderer";
import { catalog, library, preferences, memoryFit } from "./studio-data";
import { populateChoices } from "./choices";

const view = document.querySelector<HTMLElement>("#view")!;
const recent = document.querySelector<HTMLElement>("#recent-list")!;
const sidebar = document.querySelector<HTMLElement>(".sidebar")!;
const theme = document.querySelector<HTMLButtonElement>("#theme")!;
const back = document.querySelector<HTMLButtonElement>("#back")!;
const forward = document.querySelector<HTMLButtonElement>("#forward")!;
const template = document.querySelector<HTMLTemplateElement>("#chat-template")!;
const chats = new Map<
  string,
  { node: HTMLElement; title: string; pinned: boolean }
>();
const history: string[] = [];
let cursor = -1;
const names: Record<string, string> = {
  find: "Find models",
  library: "My models",
  skills: "Skills",
  plugins: "MCP Plugins",
  settings: "Settings",
};
const skills = new Map([
  ["Code review", true],
  ["Writing assistance", false],
]);
const plugins = new Map([
  ["Filesystem", false],
  ["Web search", false],
]);

function icon(name: string) {
  const element = document.createElement("i");
  element.className = "icon i-" + name;
  element.ariaHidden = "true";
  return element;
}
const panelButton =
  document.querySelector<HTMLButtonElement>("#toggle-sidebar")!;
function togglePanel(open: boolean) {
  document.body.classList.toggle("collapsed", !open);
  sidebar.inert = !open;
  panelButton.title = open ? "Close sidebar" : "Open sidebar";
  panelButton.ariaLabel = panelButton.title;
  panelButton.ariaExpanded = String(open);
  panelButton.replaceChildren(
    icon(open ? "panel-left-close" : "panel-left-open"),
  );
}
function applyTheme() {
  const light = document.documentElement.classList.toggle("light");
  theme.title = light ? "Switch to dark mode" : "Switch to light mode";
  theme.ariaLabel = theme.title;
}
function syncCaption() {
  (
    window as Window & {
      unisonAppearance?: { setLight: (light: boolean) => void };
    }
  ).unisonAppearance?.setLight(
    document.documentElement.classList.contains("light"),
  );
}
function toggleTheme() {
  if (
    !document.startViewTransition ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    applyTheme();
    syncCaption();
    return;
  }
  const transition = document.startViewTransition(applyTheme);
  // Change contrast at the midpoint of the renderer's theme crossfade.
  transition.ready.then(() => {
    const fade = document
      .getAnimations()
      .find(
        (animation) =>
          (animation.effect as KeyframeEffect)?.pseudoElement ===
          "::view-transition-new(root)",
      );
    const duration = Number(fade?.effect?.getComputedTiming().duration ?? 0);
    window.setTimeout(syncCaption, duration / 2);
  }, syncCaption);
}
theme.onclick = toggleTheme;
panelButton.onclick = () => togglePanel(sidebar.inert);
const recentToggle =
  document.querySelector<HTMLButtonElement>("#recent-toggle")!;
recentToggle.onclick = () => {
  recent.hidden = !recent.hidden;
  recentToggle.ariaExpanded = String(!recent.hidden);
};
function renderRecent() {
  recent.replaceChildren();
  const entries = [...chats]
    .reverse()
    .sort(([, a], [, b]) => Number(b.pinned) - Number(a.pinned));
  for (const [key, chat] of entries) {
    if (!chat.title) continue;
    const button = document.createElement("button");
    button.dataset.route = key;
    button.title = chat.title;
    const label = document.createElement("span");
    label.textContent = chat.title;
    button.append(icon(chat.pinned ? "pin" : "message-square"), label);
    button.oncontextmenu = (event) => {
      event.preventDefault();
      const rect = button.getBoundingClientRect();
      openChatActions(
        key,
        event.clientX || rect.left,
        event.clientY || rect.bottom,
      );
    };
    recent.append(button);
  }
  markActive();
}
const actions = document.querySelector<HTMLElement>("#chat-actions")!;
const edit = document.querySelector<HTMLDialogElement>("#edit-chat")!;
edit.querySelector<HTMLButtonElement>('[value="cancel"]')!.onclick = () =>
  edit.close("cancel");
function openChatActions(key: string, x: number, y: number) {
  const chat = chats.get(key)!;
  const pin = actions.querySelector<HTMLButtonElement>("#pin-chat")!;
  pin.replaceChildren(
    icon(chat.pinned ? "pin-off" : "pin"),
    chat.pinned ? "Unpin chat" : "Pin chat",
  );
  pin.onclick = () => {
    actions.hidePopover();
    chat.pinned = !chat.pinned;
    renderRecent();
  };
  actions.querySelector<HTMLButtonElement>("#rename-chat")!.onclick = () =>
    editChat(key, false);
  actions.querySelector<HTMLButtonElement>("#delete-chat")!.onclick = () =>
    editChat(key, true);
  actions.showPopover();
  actions.style.left =
    Math.max(8, Math.min(x, innerWidth - actions.offsetWidth - 8)) + "px";
  actions.style.top =
    Math.max(8, Math.min(y, innerHeight - actions.offsetHeight - 8)) + "px";
  pin.focus({ preventScroll: true });
}

function editChat(key: string, deleting: boolean) {
  actions.hidePopover();
  const chat = chats.get(key)!;
  const input = edit.querySelector("input")!;
  const confirm = edit.querySelector<HTMLButtonElement>('[value="confirm"]')!;
  edit.querySelector("h2")!.textContent = deleting
    ? "Delete chat?"
    : "Rename chat";
  const detail = edit.querySelector("p")!;
  detail.hidden = !deleting;
  detail.textContent = deleting
    ? "Remove “" + chat.title + "” from this session?"
    : "";
  input.value = chat.title;
  input.hidden = input.disabled = deleting;
  confirm.textContent = deleting ? "Delete" : "Save";
  confirm.classList.toggle("danger", deleting);
  edit.returnValue = "";
  edit.onclose = () => {
    if (edit.returnValue !== "confirm") return;
    if (deleting) {
      chats.delete(key);
      const current = history[cursor];
      const retained: string[] = [];
      let newCursor = 0;
      history.forEach((route, index) => {
        if (route === key || route === retained.at(-1)) return;
        retained.push(route);
        if (index <= cursor) newCursor = retained.length - 1;
      });
      history.splice(0, history.length, ...retained);
      if (!history.length) history.push(newChat());
      cursor = newCursor;
      if (current === key) show();
      else updateArrows();
    } else chat.title = input.value.trim();
    renderRecent();
  };
  edit.showModal();
  if (!deleting) input.select();
}
function markActive() {
  sidebar
    .querySelectorAll<HTMLButtonElement>("[data-route]")
    .forEach((button) =>
      button.toggleAttribute(
        "data-active",
        button.dataset.route === history[cursor],
      ),
    );
}
function newChat() {
  const id = crypto.randomUUID();
  const node = template.content.firstElementChild!.cloneNode(
    true,
  ) as HTMLElement;
  const state = { node, title: "", pinned: false };
  chats.set(id, state);
  createChat(node, (title) => {
    state.title = title.replace(/\s+/g, " ").slice(0, 68);
    renderRecent();
  });
  return id;
}
function navigate(route: string) {
  const key = route === "new" ? newChat() : route;
  if (history[cursor] === key) return;
  history.splice(cursor + 1, Infinity, key);
  cursor++;
  show();
}
function show() {
  view
    .querySelector<HTMLButtonElement>(
      ".chat-search:not([hidden]) .close-search",
    )
    ?.click();
  const key = history[cursor],
    chat = chats.get(key);
  if (chat) {
    view.replaceChildren(chat.node);
    chat.node.querySelector("textarea")!.focus({ preventScroll: true });
  } else view.replaceChildren(page(key));
  updateArrows();
  markActive();
}
function updateArrows() {
  back.disabled = cursor === 0;
  forward.disabled = cursor === history.length - 1;
}
back.onclick = () => {
  if (cursor > 0) {
    cursor--;
    show();
  }
};
forward.onclick = () => {
  if (cursor < history.length - 1) {
    cursor++;
    show();
  }
};
sidebar.addEventListener("click", (e) => {
  const key = (e.target as Element).closest<HTMLElement>("[data-route]")
    ?.dataset.route;
  if (key) navigate(key);
});
function page(key: string) {
  const section = document.createElement("section");
  section.className = "page";
  const heading = document.createElement("h1");
  heading.textContent = names[key];
  section.append(heading);
  function note(text: string) {
    const p = document.createElement("p");
    p.textContent = text;
    section.append(p);
  }
  function row(
    name: string,
    detail: string,
    action: HTMLElement,
    parent: HTMLElement = section,
  ) {
    const row = document.createElement("div");
    row.className = "list-row";
    const body = document.createElement("div");
    const title = document.createElement("strong"),
      meta = document.createElement("small");
    title.textContent = name;
    meta.textContent = detail;
    body.append(title, meta);
    row.append(body, action);
    parent.append(row);
    return row;
  }
  function button(text: string, fn: () => void) {
    const el = document.createElement("button");
    el.textContent = text;
    el.onclick = fn;
    return el;
  }
  function preferencePicker(
    label: string,
    options: string[],
    current: string,
    set: (value: string) => void,
  ) {
    const trigger = document.createElement("button");
    trigger.className = "provider-trigger";
    trigger.ariaLabel = label;
    const selected = document.createElement("span");
    selected.textContent = current;
    trigger.append(selected, icon("chevron-down"));
    const menu = document.createElement("div");
    menu.className = "picker provider-picker";
    menu.popover = "auto";
    trigger.popoverTargetElement = menu;
    const list = document.createElement("fieldset");
    list.className = "model-list";
    const legend = document.createElement("legend");
    legend.textContent = label;
    list.append(legend);
    menu.append(list);
    populateChoices(list, label, options, current, (value) => {
      selected.textContent = value;
      set(value);
      menu.hidePopover();
      trigger.focus();
    });
    section.append(menu);
    return trigger;
  }
  if (key === "find") {
    section.classList.add("catalog");
    const memory = preferencePicker(
      "Memory budget",
      [4, 8, 12, 16, 24, 32, 48, 64].map((gb) => gb + " GB RAM"),
      preferences.memory + " GB RAM",
      (value) => {
        preferences.memory = parseInt(value, 10);
        refresh();
      },
    );
    memory.prepend(icon("cpu"));
    const top = document.createElement("div");
    top.className = "catalog-heading";
    top.append(heading, memory);
    section.prepend(top);
    const searchBox = document.createElement("label");
    searchBox.className = "search-box";
    const search = document.createElement("input");
    search.type = "search";
    search.placeholder = "Search models by name or size…";
    search.ariaLabel = "Search models";
    searchBox.append(icon("search"), search);
    const filters = document.createElement("div");
    filters.className = "filters";
    const count = document.createElement("small");
    count.setAttribute("role", "status");
    const results = document.createElement("div");
    results.className = "results";
    section.append(searchBox, filters, results);
    const criteria = {
      "All models": () => true,
      "Fits in memory": (item: (typeof catalog)[number]) =>
        item.memory <= preferences.memory,
      "In library": (item: (typeof catalog)[number]) => item.installed,
    };
    let active = "All models" as keyof typeof criteria;
    function refresh() {
      filters
        .querySelectorAll("button")
        .forEach((el) => (el.ariaPressed = String(el.textContent === active)));
      const words = search.value.toLowerCase().trim().split(/\s+/);
      const matches = catalog.filter((item) => {
        const text = [item.name, item.size, item.memory + " GB"]
          .join(" ")
          .toLowerCase();
        return (
          criteria[active](item) && words.every((word) => text.includes(word))
        );
      });
      count.textContent =
        matches.length + (matches.length === 1 ? " model" : " models");
      results.replaceChildren();
      for (const item of matches) {
        const action = button(
          item.installed ? "In library" : "Add to library",
          () => {
            item.installed = true;
            refresh();
          },
        );
        action.prepend(icon(item.installed ? "check" : "plus"));
        action.disabled = item.installed;
        const entry = row(
          item.name,
          item.size +
            " download · " +
            item.memory +
            " GB RAM · " +
            memoryFit(item.memory),
          action,
          results,
        );
        entry.prepend(icon("layers-2"));
      }
      if (!matches.length) {
        const empty = document.createElement("div");
        empty.className = "empty";
        empty.append(
          "No matching models",
          button("Clear filters", () => {
            search.value = "";
            active = "All models";
            refresh();
            search.focus();
          }),
        );
        results.append(empty);
      }
    }
    for (const name of Object.keys(criteria) as (keyof typeof criteria)[]) {
      filters.append(
        button(name, () => {
          active = name;
          refresh();
        }),
      );
    }
    filters.append(count);
    search.oninput = refresh;
    refresh();
    note("Sample estimates for 4-bit models using the selected memory budget.");
  } else if (key === "library") {
    note(
      "Sample estimates with " +
        preferences.memory +
        " GB of available memory.",
    );
    for (const model of library()) {
      const status = document.createElement("small");
      status.textContent = "In library";
      row(
        model.name,
        model.size +
          " download · " +
          model.memory +
          " GB estimated RAM · " +
          memoryFit(model.memory),
        status,
      );
    }
  } else if (key === "settings") {
    note("Preferences for this session.");
    const provider = preferencePicker(
      "Search provider",
      ["DuckDuckGo", "Brave Search", "Bing"],
      preferences.provider,
      (value) => {
        preferences.provider = value;
      },
    );
    row("Search provider", "Used when web search is enabled.", provider);
    row(
      "Appearance",
      "Choose a light or dark workspace.",
      button("Change theme", toggleTheme),
    );
  } else {
    const items = key === "skills" ? skills : plugins;
    note(
      key === "skills"
        ? "Choose skills for this demo workspace."
        : "Manage sample Model Context Protocol connections.",
    );
    items.forEach((enabled, name) => {
      const control = document.createElement("label");
      control.className = "toggle";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("role", "switch");
      input.ariaLabel = name;
      input.checked = enabled;
      input.onchange = () => items.set(name, input.checked);
      const thumb = document.createElement("span");
      thumb.className = "switch";
      control.append(input, thumb);
      row(
        name,
        key === "skills" ? "Workspace skill" : "Demo connection",
        control,
      );
    });
  }
  return section;
}
if (matchMedia("(max-width: 580px)").matches) togglePanel(false);
navigate("new");
