<p align="center">
  <img src="./assets/logo.png" alt="Unison logo" width="160">
</p>

<h1 align="center">Unison</h1>

Unison is an open-source AI chat app that helps you choose a model for your hardware. You can search the web and switch models as your conversation evolves.

## Features

- **Find models that fit your PC.** Browse free models from Hugging Face and Ollama. Unison reads your VRAM, RAM and CPU and shows whether each download runs on your GPU, shares with RAM, or is too large.
- **Search the web.** DuckDuckGo, Bing and Wikipedia work without an account or API key.
- **Switch models mid-chat.** The next model gets the earlier messages. When they no longer fit, the oldest ones are condensed into notes instead of being cut off.
- **Skills.** Reusable instructions the model loads when a task matches. Each one is a `SKILL.md` file you can edit, import or share.
- **MCP plugins.** Add local or online Model Context Protocol servers by hand or by pasting their JSON setup. Unison asks before a tool runs unless you always allow it, and saves keys encrypted.
- **Dictation.** Speak instead of typing. English speech is turned into text on your PC, without sending audio anywhere.
- **Images and files.** Paste, drop or attach text files, and images for models that can see.

## Run it

Install [Node.js](https://nodejs.org) and [Ollama](https://ollama.com/download), then:

```sh
npm install
npm start
```

Chats, skills and settings stay on your PC, and fonts, icons and the speech model ship with the app, so chatting works offline. Web search, model downloads and any online plugins you add use the internet.

## Credits

Dictation uses [Moonshine](https://github.com/usefulsensors/moonshine) (MIT) with ONNX Runtime. Icons are from [Lucide](https://lucide.dev) (ISC).
