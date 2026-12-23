<div id="unison-logo" align="center">
  <br />
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="./assets/logo-dark.png">
    <img src="./assets/logo.png" alt="Unison logo" width="180">
  </picture>
  <h1>Unison</h1>
  <h3>Private AI chat with open models that run on your own PC</h3>
</div>

<div id="badges" align="center">

[![Release: 1.0.0](https://img.shields.io/badge/release-1.0.0-blue.svg)](https://github.com/benjaminebutler/Unison/releases)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-green.svg)](./LICENSE)
[![Platform: Windows x64](https://img.shields.io/badge/platform-Windows%20x64-lightgrey.svg)](#supported-platforms)
[![Runs on Ollama](https://img.shields.io/badge/runs%20on-Ollama-black.svg)](https://ollama.com)

</div>

**Unison is a desktop app for chatting with open AI models on your own hardware. There is no account, no API key and no subscription, and your chats stay on your PC.**

![The Unison welcome screen](./assets/screenshots/welcome.png)

## Table of Contents

- [Download/Install](#download-install)
  - [Portable or standalone?](#which-download)
  - [Portable version](#install-portable)
  - [Standalone version](#install-standalone)
  - [Windows warning on first start](#smartscreen)
- [Getting Started](#getting-started)
- [Features](#features)
  - [Finding models that fit your PC](#finding-models)
  - [Chat](#chat)
  - [Thinking levels](#thinking)
  - [Switching models mid-chat](#switching-models)
  - [Web search](#web-search)
  - [Skills](#skills)
  - [MCP plugins](#mcp-plugins)
  - [Dictation](#dictation)
  - [Images and files](#images-and-files)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [Build](#build)
- [Why Does This Exist](#why)
- [More Info](#more-info)
  - [Privacy and network use](#privacy)
  - [Where your data is kept](#data)
  - [Troubleshooting](#troubleshooting)
  - [How the project is organized](#project-layout)
- [Supported Platforms](#supported-platforms)
- [Special Thanks](#thanks)
- [License](#license)

## <a id="download-install"></a>Download/Install

**[Download the latest release here.](https://github.com/benjaminebutler/Unison/releases)**

Unison needs [Ollama](https://ollama.com/download), the free program that runs the models. Install it first. If Ollama isn't running when you open Unison, Unison starts it for you.

### <a id="which-download"></a>Portable or standalone?

Both downloads are the same app and neither needs an installer. They differ only in where your data goes.

|                                    | Portable                                        | Standalone                                  |
| ---------------------------------- | ----------------------------------------------- | ------------------------------------------- |
| File                               | `Unison-<version>-win32-x64-portable.zip`       | `Unison-<version>-win32-x64-standalone.zip` |
| Chats, skills and settings live in | The `data` folder next to `unison.exe`          | Your Windows profile, `%APPDATA%\unison`    |
| Good for                           | A USB drive, or keeping everything in one place | Everyday use on one PC                      |
| Updating                           | Move your `data` folder into the new version    | Replace the folder; your data stays put     |

### <a id="install-portable"></a>Portable version

1. Download the `portable` zip and extract the whole folder.
2. Open `unison.exe`.

Keep the `data` folder. It is what makes the app portable: without it, Unison saves to your Windows profile instead. Models stay in Ollama's own folder, so each PC needs Ollama and its own models.

### <a id="install-standalone"></a>Standalone version

1. Download the `standalone` zip and extract the whole folder, for example to `C:\Apps\Unison`.
2. Open `unison.exe`. Right-click it to pin it to the taskbar or Start.

### <a id="smartscreen"></a>Windows warning on first start

The app isn't code-signed yet, so Windows may show "Windows protected your PC" the first time. If you downloaded it from this repository, choose **More info**, then **Run anyway**. Each release lists SHA-256 checksums, which you can compare in PowerShell:

```powershell
Get-FileHash .\Unison-1.0.0-win32-x64-portable.zip
```

## <a id="getting-started"></a>Getting Started

1. Install [Ollama](https://ollama.com/download) and open Unison.
2. Open **Find models**. Turn on **Runs on this PC** to hide models that are too large.
3. Choose **Download** on a model and pick a size. The one marked **Recommended** suits your hardware.
4. Start a **New chat**, check the model name beside the Send button, and ask something.

The first reply takes longer because the model has to load. After that it stays loaded for 30 minutes, and its memory is freed when you close Unison.

## <a id="features"></a>Features

### <a id="finding-models"></a>Finding models that fit your PC

Unison reads your graphics memory (VRAM), RAM, processor and free disk space, and labels every model:

| Label                    | What it means                                             |
| ------------------------ | --------------------------------------------------------- |
| Runs on your GPU         | It fits in graphics memory. This is the fastest.          |
| Uses GPU and RAM, slower | Part of it has to sit in normal memory.                   |
| Runs on your CPU, slower | No supported graphics card was found, but it fits in RAM. |
| Too large for this PC    | It doesn't fit in the memory you have.                    |

- Browse **Hugging Face** and the **Ollama library**, and sort by trending, most downloaded or newest.
- See every available size with a short note on its quality.
- Follow, cancel or retry downloads. You can also paste a link or name in **My models**.
- See in **My models** what each model can do: thinking, images, tools and context length.

The labels are estimates that leave room for the conversation. Hugging Face models that need an account, and models split into several files, can't be downloaded.

### <a id="chat"></a>Chat

- Replies appear as they are written, with formatted text, tables, code blocks and copy buttons.
- **Try again** answers the last message once more, with the same model or another one. Your earlier reply is kept if the new one fails.
- Each chat gets a short title written by the model, such as "Building a plywood boat".
- Pin, rename, delete and search chats, or copy one as Markdown.
- **Custom instructions** in Settings are sent with every chat.
- Light and dark themes.

### <a id="thinking"></a>Thinking levels

Some models can think before they answer, and each one offers different levels. Unison asks the model what it supports and shows exactly those. Your choice is remembered for each model, and you can open the thought process above a reply.

### <a id="switching-models"></a>Switching models mid-chat

Pick another model at any time, even while a reply is being written. The next model gets the conversation so far.

Models can only read a limited amount of text at once. When a chat no longer fits, Unison condenses the oldest messages into notes instead of cutting them off. Small details from very old messages can be lost, but the thread is kept.

### <a id="web-search"></a>Web search

Unison can look things up with **DuckDuckGo**, **Bing** and **Wikipedia**, without a key. By default it tries DuckDuckGo first and falls back to the others; you can choose one in Settings.

Models that support tools decide for themselves when to search. For other models, Unison searches first and adds the results to your message. Sources are listed under the reply. Turn web search off in the model menu.

### <a id="skills"></a>Skills

A skill is a set of instructions the model follows when a task matches, such as a checklist for reviewing code. Unison comes with **Code review** and **Writing assistance**, and you can change both.

![The Skills page](./assets/screenshots/skills.png)

Each skill is a `SKILL.md` file you can edit in Unison or any text editor, import, and share:

```markdown
---
name: 'Meeting notes'
description: 'Turn rough notes into a summary with action items.'
---

1. Start with a two-sentence summary.
2. List decisions.
3. List action items with an owner and a date.
```

### <a id="mcp-plugins"></a>MCP plugins

The [Model Context Protocol](https://modelcontextprotocol.io) gives models real tools, such as reading files or using a service. Open **MCP Plugins**, choose **Add a server**, and enter a command or web address. You can also paste the JSON setup most servers show in their guide:

```json
{
  "mcpServers": {
    "Files": {
      "command": "npx",
      "args": [
        "-y",
        "@modelcontextprotocol/server-filesystem",
        "C:\\Users\\you\\Documents"
      ]
    }
  }
}
```

- Unison asks before a tool runs. You can allow it once, always allow it, or decline.
- Keys and variables you enter are saved encrypted.
- Servers that start with `npx` need [Node.js](https://nodejs.org).
- Online servers must use `https://`. Servers that need a browser sign-in aren't supported yet.

A server you add runs with your own access to the PC, so add only ones you trust. The model must support tools.

### <a id="dictation"></a>Dictation

Click the microphone beside Send and speak. Text appears whenever you pause. The speech model ships with Unison and runs on your processor, so it works offline and your voice never leaves the PC. It understands English.

### <a id="images-and-files"></a>Images and files

Attach, paste or drop files into a chat:

- **Images** up to 25 MB, for models that can see.
- **Text and code files** up to 2 MB.
- **Long pasted text** becomes an attachment, so it doesn't fill the message box.

## <a id="keyboard-shortcuts"></a>Keyboard Shortcuts

| Keys                    | Action                                                       |
| ----------------------- | ------------------------------------------------------------ |
| `Enter`                 | Send the message                                             |
| `Shift+Enter`           | New line                                                     |
| `Ctrl+N`                | New chat                                                     |
| `Ctrl+F`                | Find in the open chat                                        |
| `Enter` / `Shift+Enter` | Next / previous match, while finding                         |
| `Esc`                   | Close find                                                   |
| `Ctrl+A`                | Select the whole conversation, when the message box is empty |

## <a id="build"></a>Build

You need [Node.js](https://nodejs.org) 22.13 or newer, [Git](https://git-scm.com) and [Ollama](https://ollama.com/download).

```bash
git clone https://github.com/benjaminebutler/Unison.git
cd Unison
npm install
npm start
```

| Command             | What it does                                                         |
| ------------------- | -------------------------------------------------------------------- |
| `npm start`         | Run the app while developing                                         |
| `npm run typecheck` | Check types                                                          |
| `npm run lint`      | Check code and formatting (`npm run lint:fix` repairs both)          |
| `npm run package`   | Build the app into `out/`                                            |
| `npm run zips`      | Build the portable and standalone zips into `out/release/` (Windows) |
| `npm run make`      | Build installers for the system you are on                           |

## <a id="why"></a>Why Does This Exist

Most AI chat apps send every message to someone else's servers, need an account, and choose the models for you. Open models can now do a lot of the same work on an ordinary gaming PC, but it is hard to tell which ones will run well, and moving between them usually means starting over.

Unison exists to make that simple:

- **Know before you download.** See whether a model fits your hardware first.
- **Keep your conversation.** Change models without losing the thread.
- **Keep your data.** Chats, skills and voice stay on your PC.
- **Stay in control.** Tools ask before they run.

## <a id="more-info"></a>More Info

### <a id="privacy"></a>Privacy and network use

Unison contains no telemetry or tracking. Fonts, icons and the speech model ship with the app, so with a model installed you can chat and dictate with no internet connection.

It goes online only for these things:

| When                     | Where                                                       | What is sent                           |
| ------------------------ | ----------------------------------------------------------- | -------------------------------------- |
| Web search is used       | DuckDuckGo, Bing or Wikipedia, and the pages that are found | The search words                       |
| You browse for models    | huggingface.co, ollama.com                                  | What you type in the model search      |
| You download a model     | Handled by Ollama                                           | The model's name                       |
| You use an online plugin | The address you added                                       | What the tool needs, once you allow it |

With web search on, the model may write search words based on your message. Turn it off in the model menu for chats that should stay fully offline. Local plugins are separate programs and may go online themselves.

### <a id="data"></a>Where your data is kept

The folder is `%APPDATA%\unison` for the standalone version, and `data` next to `unison.exe` for the portable one.

| Item             | Contents                                                          |
| ---------------- | ----------------------------------------------------------------- |
| `chats.sqlite`   | Your chats                                                        |
| `skills\`        | One folder for each skill, with its `SKILL.md`                    |
| `mcp.json`       | Your plugin servers, with keys encrypted for your Windows account |
| `Local Storage\` | Settings such as the theme and custom instructions                |

To back up or move your data, close Unison and copy the folder. Chats aren't encrypted. Plugin keys have to be entered again on another PC. Models are stored by Ollama, usually in `%USERPROFILE%\.ollama`.

### <a id="troubleshooting"></a>Troubleshooting

<details>
<summary><b>"Ollama isn't running or installed"</b></summary>

Install [Ollama](https://ollama.com/download), or start it from the Start menu, then open the model menu again. Settings shows whether Unison can reach it. Unison expects Ollama at its normal address, `127.0.0.1:11434`.

</details>

<details>
<summary><b>Replies are slow</b></summary>

Check the model in **My models**. "Uses GPU and RAM" means it doesn't fit in graphics memory; a smaller model or size will be much faster. A lower thinking level also helps. Hover over a reply to see its tokens per second.

</details>

<details>
<summary><b>A message is too long for the model</b></summary>

Shorten it, split up the attachment, or switch to a model with a larger context. **My models** shows the context length of each one.

</details>

<details>
<summary><b>A plugin won't connect</b></summary>

The reason is shown under its name. "Isn't installed on this PC" means the program it starts with is missing: `npx` comes with [Node.js](https://nodejs.org) and `uvx` with [uv](https://docs.astral.sh/uv/). The first start can take a minute while the server downloads.

</details>

<details>
<summary><b>The model never uses my plugin or skill</b></summary>

Check that **My models** lists "Tools" for that model. Without it, plugins can't be used, and skills are added to the instructions instead. Asking for the plugin by name also helps.

</details>

<details>
<summary><b>Dictation doesn't hear me</b></summary>

In Windows, open **Settings > Privacy & security > Microphone** and allow desktop apps. Unison uses your default microphone.

</details>

### <a id="project-layout"></a>How the project is organized

Unison is built with [Electron](https://www.electronjs.org), [Vite](https://vite.dev) and TypeScript, without a UI framework.

| Path                                  | Purpose                                           |
| ------------------------------------- | ------------------------------------------------- |
| `src/main.ts`, `src/chat-ipc.ts`      | App window, and everything the window may ask for |
| `src/turn.ts`                         | One reply: context, searches, skills and tools    |
| `src/ollama.ts`, `src/downloads.ts`   | Running and downloading models                    |
| `src/catalog.ts`, `src/hardware.ts`   | Model catalogs and hardware detection             |
| `src/web.ts`                          | Web search                                        |
| `src/skills.ts`, `src/mcp.ts`         | Skills and plugins                                |
| `src/chat-store.ts`, `src/titles.ts`  | Saved chats and their titles                      |
| `src/app.ts`, `src/renderer.ts`       | Pages and the chat view                           |
| `src/dictation.ts`, `src/speech-*.ts` | Dictation                                         |
| `assets/`                             | Fonts, icons and the speech model                 |

## <a id="supported-platforms"></a>Supported Platforms

The minimum version is limited by Electron; see its [platform prerequisites](https://www.electronjs.org/docs/latest/development/build-instructions-gn#platform-prerequisites).

- [x] Windows 10 or newer, x64 (`zip`)
- [ ] macOS: no downloads yet. You can try building from source, but it hasn't been tested.
- [ ] GNU/Linux: no downloads yet. You can try building from source, but it hasn't been tested.

Any graphics card that Ollama supports will work. A dedicated card with 8 GB of memory or more is a good start; smaller models also run without one.

## <a id="thanks"></a>Special Thanks

| Project                                                                                                                                            | For                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| [Ollama](https://ollama.com)                                                                                                                       | running the models            |
| [Moonshine](https://github.com/moonshine-ai/moonshine) and [ONNX Runtime](https://onnxruntime.ai)                                                  | offline dictation             |
| [Model Context Protocol](https://modelcontextprotocol.io)                                                                                          | the plugin standard and SDK   |
| [Lucide](https://lucide.dev)                                                                                                                       | the icons                     |
| [Inter](https://rsms.me/inter/), [Source Serif](https://github.com/adobe-fonts/source-serif) and [JetBrains Mono](https://www.jetbrains.com/mono/) | the fonts                     |
| [Marked](https://marked.js.org) and [DOMPurify](https://github.com/cure53/DOMPurify)                                                               | showing formatted text safely |
| [VSCodium](https://github.com/VSCodium/vscodium)                                                                                                   | the layout of this README     |

## <a id="license"></a>License

[Apache License 2.0](./LICENSE). Bundled fonts, icons and the speech model keep their own licenses, which are included beside them in `assets/`. Models you download have their own licenses too.
