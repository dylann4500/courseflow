import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'public', 'courseflow-gradescope-extension.zip');
rmSync(output, { force: true });
execFileSync('zip', ['-qr', output, '.', '-x', 'README.md', '*.DS_Store'], { cwd: path.join(root, 'browser-extension') });
console.log(`Created ${path.relative(root, output)}`);
