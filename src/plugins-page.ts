import { formDialog } from './form-dialog';
import { button, icon, iconButton, row, toggle } from './models-page';
import { errorText } from './studio-data';
import { joinCommand } from './text';
import type { McpServer } from './chat-types';

type Confirm = (title: string, text: string, action: () => void) => void;

/** Read the JSON most MCP servers show in their setup guide. */
function parseConfig(text: string) {
  try {
    const json = JSON.parse(text);
    const servers = json.mcpServers ?? json.servers ?? json;
    const [name, server] = Object.entries(servers)[0] as [
      string,
      {
        command?: string;
        args?: string[];
        url?: string;
        env?: Record<string, string>;
        headers?: Record<string, string>;
      },
    ];
    if (!server.url && !server.command) return undefined;
    return {
      name,
      target:
        server.url ?? joinCommand([server.command!, ...(server.args ?? [])]),
      variables: Object.entries(server.env ?? server.headers ?? {})
        .map(([key, value]) => key + '=' + value)
        .join('\n'),
    };
  } catch {
    return undefined;
  }
}

function parseVariables(text: string) {
  const variables: Record<string, string> = {};
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const at = line.indexOf('=');
    if (at < 1) throw new Error('Write each variable as NAME=value.');
    variables[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return variables;
}

function addServer() {
  const inputs = formDialog({
    title: 'Add a server',
    note: 'A server runs with your own access to this PC, so add only ones you trust.',
    confirm: 'Add and connect',
    fields: [
      { label: 'Name', placeholder: 'GitHub' },
      {
        label: 'Command or web address',
        placeholder: 'npx -y some-mcp-server',
        hint: 'You can also paste a server’s JSON setup here.',
        changed: (value) => {
          const found = value.trim().startsWith('{') && parseConfig(value);
          if (!found) return;
          inputs[0].value = found.name;
          inputs[1].value = found.target;
          inputs[2].value = found.variables;
        },
      },
      {
        label: 'Keys and variables',
        kind: 'long',
        optional: true,
        placeholder: 'API_KEY=value',
        hint: 'One per line. Saved encrypted on this PC. For a web address these are sent as headers.',
      },
    ],
    save: ([name, target, variables]) =>
      Promise.resolve().then(() =>
        window.unisonChat.addMcp({
          name,
          target,
          variables: parseVariables(variables),
        }),
      ),
  });
}

export function pluginsPage(
  section: HTMLElement,
  heading: HTMLElement,
  confirmDelete: Confirm,
) {
  const about =
    'Give models real tools through the Model Context Protocol. Unison asks before a tool runs unless you always allow it.';
  const status = document.createElement('p');
  status.setAttribute('role', 'status');
  status.textContent = about;
  const run = (action: Promise<unknown>) =>
    action.then(
      () => {
        status.textContent = about;
      },
      async (error) => {
        status.textContent = errorText(error);
        // Put switches back to what is really saved.
        show(await window.unisonChat.mcpServers());
      },
    );

  const list = document.createElement('div');
  // Lists that are open stay open when a server's state changes.
  const open = new Set<string>();

  function toolList(server: McpServer) {
    const tools = document.createElement('details');
    tools.className = 'reasoning tools-list';
    tools.open = open.has(server.name);
    tools.ontoggle = () => {
      if (tools.open) open.add(server.name);
      else open.delete(server.name);
    };
    const summary = document.createElement('summary');
    const label = document.createElement('span');
    label.textContent = 'Tools that run without asking';
    summary.append(label, icon('chevron-down'));
    const items = document.createElement('div');
    items.append(
      ...server.tools.map((tool) =>
        row(
          tool.name,
          tool.description,
          toggle('Always allow ' + tool.name, tool.allowed, (allowed) =>
            run(
              window.unisonChat.allowMcpTool(server.name, tool.name, allowed),
            ),
          ),
        ),
      ),
    );
    tools.append(summary, items);
    return tools;
  }

  function serverRow(server: McpServer) {
    const actions = document.createElement('div');
    actions.className = 'row-actions';
    if (server.state === 'error')
      actions.append(
        button(
          'Retry',
          () => void run(window.unisonChat.retryMcp(server.name)),
        ),
      );
    actions.append(
      iconButton('trash-2', 'Remove ' + server.name, () =>
        confirmDelete(
          'Remove server?',
          'Remove “' + server.name + '” and its saved keys from Unison?',
          () => void run(window.unisonChat.removeMcp(server.name)),
        ),
      ),
      toggle('Use ' + server.name, server.enabled, (enabled) =>
        run(window.unisonChat.enableMcp(server.name, enabled)),
      ),
    );
    const count = server.tools.length;
    const entry = row(
      server.name,
      {
        off: 'Off',
        connecting: 'Connecting… The first start can take a minute.',
        ready: 'Connected · ' + count + (count === 1 ? ' tool' : ' tools'),
        error: server.error,
      }[server.state],
      actions,
    );
    const target = document.createElement('small');
    target.className = 'target';
    target.textContent = server.target;
    entry.firstElementChild!.append(target);
    if (count) entry.firstElementChild!.append(toolList(server));
    return entry;
  }

  function show(servers: McpServer[]) {
    list.replaceChildren(...servers.map(serverRow));
    if (servers.length) return;
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'No servers yet';
    list.append(empty);
  }

  const add = button('Add a server', addServer);
  add.prepend(icon('plus'));
  const top = document.createElement('div');
  top.className = 'catalog-heading';
  top.append(heading, add);
  section.classList.add('library');
  section.append(top, status, list);

  // The page is rebuilt on every visit, so stop listening once it is gone.
  let attached = false;
  const stop = window.unisonChat.onMcp((servers) => {
    if (section.isConnected) attached = true;
    else if (attached) return stop();
    show(servers);
  });
  void window.unisonChat.mcpServers().then(show, (error) => {
    status.textContent = errorText(error);
  });
}
