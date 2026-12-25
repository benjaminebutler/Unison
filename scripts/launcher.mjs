// Puts Unison.exe in the project folder. It opens the packaged app in "out".
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const compiler = path.join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'Microsoft.NET/Framework64/v4.0.30319/csc.exe',
);
if (!fs.existsSync(compiler))
  throw new Error('This needs the .NET Framework that comes with Windows.');
if (!fs.existsSync('out/unison-win32-x64/unison.exe'))
  throw new Error('Run "npm run package" first.');
execFileSync(
  compiler,
  [
    '/nologo',
    '/target:winexe',
    '/optimize',
    '/win32icon:assets\\icon.ico',
    '/reference:System.Windows.Forms.dll',
    '/out:Unison.exe',
    'scripts\\launcher.cs',
  ],
  { stdio: 'inherit' },
);
console.log('Unison.exe is ready.');
