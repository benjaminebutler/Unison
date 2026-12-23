// Turns the packaged Windows app into the two zips on the releases page.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const packaged = path.resolve('out/unison-win32-x64');
const release = path.resolve('out/release');
if (!fs.existsSync(path.join(packaged, 'unison.exe')))
  throw new Error('Run "npm run package" on Windows first.');
fs.rmSync(release, { recursive: true, force: true });

const guide = {
  standalone: `Unison ${version} for Windows (standalone)

1. Install Ollama from https://ollama.com/download
2. Extract this whole folder anywhere.
3. Open unison.exe.

Chats, skills and settings are saved in your Windows profile:
%APPDATA%\\unison

To update, replace this folder with a newer one. Your chats are kept.
`,
  portable: `Unison ${version} for Windows (portable)

1. Install Ollama from https://ollama.com/download
2. Extract this whole folder anywhere you can write to, such as a USB drive.
3. Open unison.exe.

Chats, skills and settings are saved in the "data" folder next to unison.exe.
Keep that folder: without it, Unison saves to your Windows profile instead.
Models stay in Ollama's own folder on each PC.

To update, extract the newer version and move your "data" folder into it.
Plugin keys are encrypted for your Windows account, so enter them again on
another PC.
`,
};

for (const [kind, text] of Object.entries(guide)) {
  const name = `Unison-${version}-win32-x64-${kind}`;
  const folder = path.join(release, name);
  fs.cpSync(packaged, folder, { recursive: true });
  // The LICENSE already in the folder belongs to Electron.
  fs.renameSync(
    path.join(folder, 'LICENSE'),
    path.join(folder, 'LICENSE.electron.txt'),
  );
  fs.copyFileSync('LICENSE', path.join(folder, 'LICENSE.txt'));
  fs.writeFileSync(
    path.join(folder, 'README.txt'),
    text.replaceAll('\n', '\r\n'),
  );
  if (kind === 'portable') {
    fs.mkdirSync(path.join(folder, 'data'));
    fs.writeFileSync(
      path.join(folder, 'data', 'KEEP THIS FOLDER.txt'),
      'Unison saves your chats, skills and settings here.\r\n',
    );
  }
  const zip = folder + '.zip';
  // Windows' own tar can write zip files.
  execFileSync(
    path.join(process.env.SystemRoot, 'System32', 'tar.exe'),
    ['-a', '-c', '-f', zip, '-C', release, name],
    { stdio: 'inherit' },
  );
  fs.rmSync(folder, { recursive: true });
  const hash = createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
  const size = (fs.statSync(zip).size / 1e6).toFixed(0);
  console.log(`${path.basename(zip)}  ${size} MB\nsha256 ${hash}\n`);
}
