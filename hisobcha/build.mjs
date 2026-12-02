import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const read = path => readFileSync(path,'utf8');
mkdirSync('dist/server',{recursive:true});
writeFileSync('dist/server/index.js','const html='+JSON.stringify(read('dist/index.html'))+';\nconst js='+JSON.stringify(read('dist/app.js'))+';\n'+read('worker.mjs'));
