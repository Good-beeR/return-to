import { runSelfTests } from '../src/selftest.js';
const results=runSelfTests();
for(const r of results)console.log(`${r.ok?'PASS':'FAIL'} T${r.id} ${r.name}${r.err?' — '+r.err:''}`);
const failed=results.filter(r=>!r.ok).length;console.log(`
${results.length-failed}/${results.length} passed`);if(failed)process.exitCode=1;
