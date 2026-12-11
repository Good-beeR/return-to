// Reproducible, offline single-file distribution; development uses ES modules.
import { readFile, writeFile } from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const read=path=>readFile(new URL(path,root),'utf8');
const modules=['config','math','presentation','levels','portal','tactics','hazard','locomotion','projectiles','aim','tutorial','simulation','input','audio','render/motion','render/hover','render/signals','render/models','render/arena','render/projectile-art','render/renderer','selftest','ui','net-state','network-client','online-ui','game','online-game','main'];
const code=(await Promise.all(modules.map(async name=>`// ===== ${name}.js =====\n`+(await read('src/'+name+'.js')).replace(/^import .*?;\s*$/gm,'').replace(/^export /gm,'')))).join('\n\n');
let styles=await read('styles.css');
const fontPaths=[...new Set([...styles.matchAll(/url\('\.\/(vendor\/fonts\/[^']+\.woff2)'\)/g)].map(m=>m[1]))];
for(const name of fontPaths){
  const data=(await readFile(new URL(name,root))).toString('base64');
  styles=styles.replaceAll(`url('./${name}')`,`url('data:font/woff2;base64,${data}')`);
}
const three=(await readFile(new URL('vendor/three.module.min.js',root))).toString('base64');
const html=(await read('index.html'))
  .replace('<link rel="stylesheet" href="./styles.css">',()=>`<style>\n${styles}\n</style>`)
  .replace('"three":"./vendor/three.module.min.js"',()=>`"three":"data:text/javascript;base64,${three}"`)
  .replace('<script type="module" src="./src/main.js"></script>',()=>`<script type="module">\n${code}\n</script>`);
await writeFile(new URL('preview.html',root),html);console.log('Built preview.html');
