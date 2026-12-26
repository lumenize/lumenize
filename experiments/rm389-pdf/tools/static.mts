import { chromium } from '/home/user/lumenize/node_modules/playwright/index.mjs';
import { execFileSync } from 'node:child_process';
const b = await chromium.launch({executablePath:'/opt/pw-browsers/chromium'}); const D='/tmp/claude-0/s/473692137808/scratchpad/s';
const lines = Array.from({length:120},(_,i)=>`<li>LINE ${i}</li>`).join('');
const nav = Array.from({length:60},()=>`<p>NAVTEXT</p>`).join('');
const base='body{margin:0} dialog.modal{position:fixed;inset:0;max-height:none;max-width:none;width:100%;height:100%;overflow-y:hidden;border:0;padding:0} .modal-box{max-height:80vh;overflow:auto}';
const cases: Record<string,[string,string,string]> = {
 'dialog, no print css': ['', '', 'modal'],
 'dialog, box unclipped only': ['.modal-box{max-height:none;overflow:visible}', '', 'modal'],
 'dialog, run2 css': ['dialog.modal{position:static!important;display:block!important}.modal-box{max-width:none!important;max-height:none!important;overflow:visible!important}body *{visibility:hidden!important}.print-area,.print-area *{visibility:visible!important}.print-area{position:absolute;left:0;top:0;width:100%}', '', 'modal'],
 'dialog, fully freed': ['dialog.modal{position:absolute!important;inset:0 auto auto 0!important;height:auto!important;max-height:none!important;overflow:visible!important;display:block!important}.modal-box{max-height:none!important;overflow:visible!important}#app{display:none!important}', '', 'modal'],
 'show() not modal, fully freed': ['dialog.modal{position:static!important;height:auto!important;max-height:none!important;overflow:visible!important;display:block!important}.modal-box{max-height:none!important;overflow:visible!important}#app{display:none!important}', '', 'show'],
 'page-level sheet, app hidden': ['#app,dialog.modal{display:none!important}#sheet{display:block!important}', '<div id="sheet" style="display:none"><ul>'+lines+'</ul></div>', 'modal'],
};
for (const [name,[css,extra,mode]] of Object.entries(cases)) {
  const p = await b.newPage({viewport:{width:1100,height:900}});
  await p.setContent(`<style>${base} @media print{${css}}</style><div id="app">${nav}</div>${extra}<dialog class="modal"><div class="modal-box"><div class="print-area"><ul>${extra?'':lines}</ul></div></div></dialog>`);
  await p.evaluate(mode==='modal'?`document.querySelector('dialog').showModal()`:`document.querySelector('dialog').show()`);
  const f=`${D}/${name.replace(/\W+/g,'-')}.pdf`; await p.pdf({path:f,format:'Letter'});
  const t=execFileSync('pdftotext',[f,'-']).toString(); const pages=t.split('\f').length-1;
  console.log(name.padEnd(34),'pages',pages,'lines',(t.match(/LINE/g)??[]).length,'/120 nav',(t.match(/NAVTEXT/g)??[]).length);
}
await b.close();
