# Changelog

All notable changes to Unison are listed here.

## Unreleased

### Added

- Ask for a picture and see it in the chat. Pictures come from Bing or Wikimedia Commons, open large when clicked, and can be saved or asked about.
- Hand off a chat: the model writes a brief you can edit, and a new chat with any model starts from it. The brief can also be copied for another app.
- See how full the model's context is once a chat gets long.
- Type `/` in the message box for shortcuts and skills.
- Edit an earlier message, or branch from any reply, in a new chat. The original is kept.
- Make files: PDF, Word, Excel with working formulas, PowerPoint, Markdown, CSV, web pages, code and more. They appear in the reply and are saved in `Documents\Unison`.
- Read PDF, Word, Excel, PowerPoint, OpenDocument, RTF, e-book, e-mail, notebook and zip files, and any text or code file. Scanned PDFs are read as pictures. The size limit is now 50 MB.
- Quizzes that open beside the chat, with instant feedback, hints, a score and follow-up practice.
- Save a chat, a reply or a code block as a file.
- 14 more skills for conversation, learning, planning, writing and making files. They are added to existing installs too, without touching skills you changed.
- Longer documents get more room, and stay available for follow-up questions.
- `npm run exe` builds the app with a `Unison.exe` in the project folder to open it.
- The app icon is sharp at every size.
- Preview attached images, and switch to a model that can see when the current one can't.

### Fixed

- Gemma 4 models from Hugging Face showed no thinking levels and answered with made-up tool calls. Unison now sets them to Ollama's own Gemma 4 format, including ones you already have.
- Large models could be loaded up to three times before the first reply, and were left with a very small context.
- A reply that ended without an answer was left blank. The reason is now shown.
- A message was lost if another page was opened right after sending it.
- A new skill could start out turned off if a deleted one had the same name.
- The chat shows when a model is still loading, and the model menu says when a model has no thinking levels.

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
