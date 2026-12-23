# Changelog

All notable changes to Unison are listed here.

## 1.0.0 (2026-12-23)

The first release.

### Models

- Find free models from Hugging Face and the Ollama library, with search, sorting by trending, most downloaded or newest, and links to each model's page.
- See whether a model fits before downloading it, based on your graphics memory, RAM, processor and free disk space.
- Pick from every available size, with quality notes and a recommended choice for your hardware.
- Follow, cancel and retry downloads, or add a model by pasting a link or name.
- Manage installed models: see their size, abilities and context length, start a chat, or delete them.
- Start Ollama automatically, and free its memory when Unison closes.

### Chat

- Chat with any installed Ollama model, with replies shown as they are written.
- Use each model's own thinking levels. Your choice is remembered per model.
- Switch models at any time, even during a reply, and keep the conversation. Older messages are condensed into notes when they no longer fit.
- Try the last reply again with the same or another model, without losing the earlier one if it fails.
- Attach, paste or drop images and text files. Long pasted text becomes an attachment.
- Get a short title for every chat, written by the model.
- Pin, rename, delete and search chats, and copy a chat as Markdown.
- Add custom instructions for every chat.
- See how fast each reply was written, in tokens per second.

### Web search

- Search with DuckDuckGo, Bing or Wikipedia, with no account or key.
- See the sources under each reply.
- Search with models that don't support tools, too.

### Skills and plugins

- Create, edit, import, turn off and delete skills, saved as `SKILL.md` files. Code review and Writing assistance are included.
- Connect local and online MCP servers by entering a command or address, or by pasting their JSON setup.
- Approve each tool before it runs: once, always, or not at all.
- Keep plugin keys encrypted.

### Dictation

- Speak instead of typing, with a bundled English speech model that works offline.

### Privacy and safety

- No account, telemetry or tracking. Chats, skills and settings stay on your PC.
- Fonts, icons and the speech model ship with the app, and the window can't load content from the internet.
- Web pages and tool results are treated as untrusted text, and web search can't reach your local network.

### Downloads

- A portable version for Windows that keeps its data in its own folder.
- A standalone version for Windows that keeps its data in your Windows profile.

### Known limits

- Dictation understands English only.
- Hugging Face models that need an account or are split into several files can't be downloaded.
- MCP servers that need a browser sign-in aren't supported.
- The Windows app isn't code-signed, so Windows may warn you the first time you open it.
- macOS and Linux have no downloads and haven't been tested.
