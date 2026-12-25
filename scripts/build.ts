// site: 방 서버와 함께 올리는 화면 / PartyGameFriends.html: 이것만 있으면 되는 파일 하나
import { build, type Plugin } from 'esbuild';
import { resolve } from 'node:path';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { APP, LICENSE, SOURCE } from '../src/app/name.ts';
import { arcadeStyles } from '../src/games/arcade/styles.ts';
import { cardStyles } from '../src/games/card/styles.ts';
import { policy } from '../src/core/policy/index.ts';
import { notices } from './licenses.ts';

const OUT = process.argv[2] ?? 'dist', read = (f: string) => readFileSync(f, 'utf8');   // 시험은 다른 폴더에 만든다. 켜 둔 서버가 보고 있는 파일을 건드리지 않게
/** 게임이 되는 것과 상관없이 커지는 것을 뺀다: zod가 두 벌(ESM, CommonJS) 들어가는 것과, 안 쓰는 50개 언어의 오류 글 */
const slim: Plugin = { name: 'slim', setup(b) {
  b.onResolve({ filter: /^zod$/ }, () => ({ path: resolve('node_modules/zod/index.js') }));
  b.onLoad({ filter: /zod[\\/]v4[\\/]locales[\\/]index\.js$/ }, () => ({ contents: "export { default as en } from './en.js';" }));
} };
/** 아이폰은 파일을 통째로 주소에 담아 연다. 2MB가 넘는 주소에서 사파리가 꺼진 일이 있어(WebKit 320340) 그 아래로 지킨다 */
const LONGEST = 2_000_000;
rmSync(OUT, { recursive: true, force: true }); mkdirSync(`${OUT}/site`, { recursive: true });
const r = await build({
  entryPoints: ['src/app/main.ts'], bundle: true, minify: true, format: 'esm', target: 'es2022', outfile: `${OUT}/site/main.js`, metafile: true,
  alias: { crypto: './src/core/host/cloudflare/no-node-crypto.ts' }, define: { 'process.env.NODE_ENV': '"production"' }, plugins: [slim],
});
// 우리 파일만 실행하고, 다른 사이트가 이 화면을 품지 못하게 한다
const only = ["default-src 'none'", "script-src 'self'", `connect-src 'self' ${policy.near.posts.map(u => new URL(u).origin).join(' ')}`, "img-src 'self' data:", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", 'font-src https://fonts.gstatic.com', "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"].join('; ');
writeFileSync(`${OUT}/site/_headers`, `/*\n  Content-Security-Policy: ${only}\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n`);
const css = ['src/core/client/style.css', ...cardStyles, ...arcadeStyles].map(read).join('\n'), said = notices(Object.keys(r.metafile.inputs));
const page = read('src/app/index.html').replaceAll('{{APP}}', APP).replace('<!--licenses-->', () => `<script type="text/plain" id="licenses">\n${said.replaceAll('</script', '<\\/script')}</script>`);
writeFileSync(`${OUT}/site/index.html`, page); writeFileSync(`${OUT}/site/style.css`, css);
await build({ entryPoints: [`${OUT}/site/main.js`], format: 'iife', outfile: `${OUT}/one.js`, minify: true, target: 'es2022' });
const js = read(`${OUT}/one.js`).replaceAll('</script', '<\\/script'); rmSync(`${OUT}/one.js`);
writeFileSync(`${OUT}/${APP}.html`, page
  .replace('<meta charset="utf-8">', `<meta charset="utf-8">\n<!-- ${APP}, Copyright (C) 2026 HAWAWAIEE, ${LICENSE}. 소스: ${SOURCE} -->`)
  .replace('<link rel="stylesheet" href="/style.css">', () => `<style>\n${css}</style>`)
  .replace('<script type="module" src="/main.js"></script>', () => `<script>${js}</script>`));
const long = Math.ceil(statSync(`${OUT}/${APP}.html`).size / 3) * 4; if (long > LONGEST) throw new Error(`아이폰에서 열기에 너무 크다: 주소 ${long}자`);
console.log(`main.js ${(Object.values(r.metafile.outputs)[0].bytes / 1024).toFixed(0)}KB`);
