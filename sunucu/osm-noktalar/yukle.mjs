// cikti/ → R2 (wrangler r2 object put; Content-Encoding: gzip, Content-Type: application/json). Bucket: kalynda-drive-veri.
import { readdirSync, statSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; import { join } from 'node:path';
const [,, kok, onek] = process.argv; const BUCKET = 'kalynda-drive-veri';
function gez(d, rel = '') { for (const ad of readdirSync(d)) { const p = join(d, ad), r = rel ? `${rel}/${ad}` : ad; if (statSync(p).isDirectory()) { gez(p, r); continue; }
  const hedef = `${onek}/${r.replace(/\.gz$/, '')}`; const args = ['r2', 'object', 'put', `${BUCKET}/${hedef}`, '--file', p, '--content-type', 'application/json'];
  if (p.endsWith('.gz')) args.push('--content-encoding', 'gzip'); execFileSync('npx', ['wrangler', ...args], { stdio: 'inherit' }); } }
gez(kok);
