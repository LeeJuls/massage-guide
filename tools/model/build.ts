/**
 * Rebuilds public/models/body.glb from the Z-Anatomy .blend.
 *
 *   node tools/model/build.ts [--fresh]
 *
 * BLENDER  path to Blender 5.2       ZANATOMY  path to Startup.blend (never committed)
 * MODEL_WORK  folder for disposable intermediates
 * The slow extraction step is reused from MODEL_WORK unless --fresh is given.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BLENDER = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe';
const SOURCE = process.env.ZANATOMY ?? 'E:/tmp/massage/zsrc/x/Z-Anatomy/Startup.blend';
const WORK = process.env.MODEL_WORK ?? 'E:/tmp/massage/model';

const here = fileURLToPath(new URL('.', import.meta.url));
const repo = join(here, '..', '..');
const raw = join(WORK, 'raw.blend');
const sculpted = join(WORK, 'sculpt.glb');
mkdirSync(WORK, { recursive: true });

function run(command: string, args: string[], marker?: RegExp) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  const lines = output.split(/\r?\n/);
  for (const line of marker ? lines.filter((l) => marker.test(l)) : lines) if (line.trim()) console.log(line);
  // Blender exits 0 even when its Python script throws.
  if (result.status !== 0 || output.includes('Traceback (most recent call last)')) {
    console.error(lines.slice(-30).join('\n'));
    process.exit(1);
  }
}

const extractScript = join(here, 'extract.py');
// Extraction depends on the script and on which source meshes the data files name.
const inputs = [extractScript, join(repo, 'data', 'muscles.json'), join(repo, 'data', 'bones.json')];
const stale = !existsSync(raw) || inputs.some((file) => statSync(raw).mtimeMs < statSync(file).mtimeMs);
if (stale || process.argv.includes('--fresh')) {
  if (!existsSync(SOURCE)) throw new Error(`source not found: ${SOURCE}`);
  run(BLENDER, ['-b', '--disable-autoexec', SOURCE, '--python', extractScript, '--', repo, raw], /^EXTRACT/);
}
run(BLENDER, ['-b', '--disable-autoexec', raw, '--python', join(here, 'sculpt.py'), '--', sculpted, join(WORK, 'sculpt.blend')], /^SCULPT/);
run(process.execPath, [join(here, 'pack.ts'), sculpted]);
run(process.execPath, [join(here, 'check-model.ts')]);
