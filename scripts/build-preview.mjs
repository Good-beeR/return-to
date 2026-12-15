// Reproducible, offline single-file distribution; development uses ES modules.
import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
const root=new URL('../',import.meta.url);
const read=path=>readFile(new URL(path,root),'utf8');
const modules=['config','math','control-policy','network-protocol','presentation','levels','encounters','act','act-encounters','upgrades','run','operation-presentation','content-validation','objectives','encounter-director','support-shield','rig','operation','portal','tactics','hazard','locomotion','projectiles','aim','hero-abilities','tutorial','simulation','input','audio','render/palette','render/industrial-kit','render/factions','render/motion','render/character-art','render/hover','render/signals','render/collector','render/models','render/arena','render/projectile-art','render/renderer','selftest','ui','map-landmarks','map-plan','map-terrain','module-diagram','expedition-ui','journey-art','journey-ui','operation-ui','net-state','network-client','online-ui','game','online-game','main'];
const code=(await Promise.all(modules.map(async name=>`// ===== ${name}.js =====\n`+(await read('src/'+name+'.js')).replace(/^import .*?;\s*$/gm,'').replace(/^export /gm,'')))).join('\n\n');
// Catch duplicate top-level names and malformed module boundaries before
// replacing the working offline build.
const syntax=spawnSync(process.execPath,['--input-type=module','--check'],{input:code,encoding:'utf8'});
if(syntax.error||syntax.status!==0)throw new Error(syntax.error?.message||syntax.stderr||'Preview syntax check failed');
const sheets=['styles.css','src/navigator.css','src/shell.css','src/journey.css'];
let styles=(await Promise.all(sheets.map(read))).join('\n');
const fontPaths=[...new Set([...styles.matchAll(/url\('\.\/(vendor\/fonts\/[^']+\.woff2)'\)/g)].map(m=>m[1]))];
for(const name of fontPaths){
  const data=(await readFile(new URL(name,root))).toString('base64');
  styles=styles.replaceAll(`url('./${name}')`,`url('data:font/woff2;base64,${data}')`);
}
const three=(await readFile(new URL('vendor/three.module.min.js',root))).toString('base64');
const html=(await read('index.html')).replaceAll('\r\n','\n')
  .replace(sheets.map(file=>`<link rel="stylesheet" href="./${file}">`).join('\n'),()=>`<style>\n${styles}\n</style>`)
  .replace('"three":"./vendor/three.module.min.js"',()=>`"three":"data:text/javascript;base64,${three}"`)
  .replace('<script type="module" src="./src/main.js"></script>',()=>`<script type="module">\n${code}\n</script>`);
if(!html.includes('<style>')||html.includes('<link rel="stylesheet"'))throw Error('Missing inline style bundle');
await writeFile(new URL('preview.html',root),html);console.log('Built preview.html');
