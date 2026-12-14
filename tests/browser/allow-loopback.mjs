// The disposable headless profile cannot accept a native permission dialog.
// Give this test copy only the loopback origin used by the Markdown fixtures.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
export async function allowLoopback(extension) {
  const file = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  manifest.host_permissions.push('http://127.0.0.1/*');
  await writeFile(file, JSON.stringify(manifest));
}
