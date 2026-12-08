import {charts,specials,filterKana,normalize,fromRomaji,pronunciationGuide,guessName,nameParts} from './kana.js?v=868d1dafac0e';
import {loadLibrary} from './library.js?v=012ef79a6b7b';
import {loadTransliterator} from './transliterate.js?v=b0368966ce2b';
import {LAUNCH_NAMES} from './launch-names.js';
// Step through LAUNCH_NAMES, one per launch. Falls back to the first name if storage is unavailable.
function nextLaunchName(){try{const i=((parseInt(localStorage.getItem('launch-name-index'),10)||0)+1)%LAUNCH_NAMES.length;localStorage.setItem('launch-name-index',i);return LAUNCH_NAMES[i]}catch{return LAUNCH_NAMES[0]}}
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
let names=[],meta={},mode='known',filter='all',chart='basic',limit=7,selected=null,selectedName='',variantIndex=0,builder='',history=[],toastTimer;
const labels={en:'English',es:'Spanish',pt_BR:'Brazilian Portuguese'};
let sampledNames=[],sampleFilter=null;
// Filter values: 'all', 'lang:<code>' for the language subsets, or 'origin:<name>' for any recorded origin.
const matchesFilter=n=>filter==='all'||(filter.startsWith('lang:')?n.languages.includes(filter.slice(5)):(n.origins||[]).includes(filter.slice(7)));
let output={name:'Emma',kana:'エマ',kind:'known'},guessOutput={name:'',kana:'',kind:'guess'};
const mobileLayout=matchMedia('(max-width:900px)'),resultCard=$('.name-card');
function placeResultCard(){const parent=mobileLayout.matches?$('.workspace'):$('.preview-area');if(resultCard.parentElement!==parent)parent.prepend(resultCard)}
mobileLayout.addEventListener('change',placeResultCard);
placeResultCard();
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e};
function toast(text){$('#toast').textContent=text;$('#toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').classList.remove('show'),3000)}
function variants(row){return [...new Map(row.variants.map(v=>[v.kana,v])).values()]}
function otherSpellings(row,name){return [row.name,...(row.aliases||[])].filter(transcription=>normalize(transcription)!==normalize(name)).join(' · ')}
function enteredSpelling(row,raw){return [row.name,...(row.aliases||[])].some(name=>normalize(name)===normalize(raw))?raw:row.name}
function choose(row,index=0,interactive=false,name=row.name){if(mode==='known'){selected=row;selectedName=name;variantIndex=index}const v=variants(row)[index];setOutput({name,kana:v.kana,kind:'known',row,variant:v});renderResults();if(interactive&&matchMedia('(max-width:900px)').matches)resultCard.scrollIntoView({behavior:'smooth',block:'start'})}
// Katakana with its phonetic guide (mu = moo, リー = ree (long)) centred under each sound; used by the card and the label.
// The guide is hidden from screen readers so the card's live region announces only the katakana.
function syllables(kana){return pronunciationGuide(kana).map(g=>{const s=el('span','syllable'),guide=el('span','syllable-guide',g.guide||'\u00a0');guide.lang='en';guide.setAttribute('aria-hidden','true');s.append(el('span','',g.kana),guide);return s})}
function setOutput(value){output=value;if(mode==='guess')guessOutput=value;$('#undo').disabled=history.length===0;$('#selected-name').textContent=value.kind==='known'?value.name||'':'';if(value.kana)$('#selected-kana').replaceChildren(...syllables(value.kana));else $('#selected-kana').textContent='…';
 $('#variants-area').replaceChildren();$('#source-area').replaceChildren();$('#source-area').hidden=value.kind==='build'||!value.kana;
 if(value.composite)renderCompositeDetails(value);else if(value.kind==='known'&&value.row){if(value.row.aliases?.length)$('#variants-area').append(el('div','','Also transcribed: '+otherSpellings(value.row,value.name)));const vs=variants(value.row);if(vs.length>1){$('#variants-area').append(el('span','','Published alternatives: '));vs.forEach((v,i)=>{const b=el('button','variant-button'+(v.kana===value.kana?' active':''),v.kana);b.lang='ja';b.setAttribute('aria-pressed',String(v.kana===value.kana));b.onclick=()=>choose(value.row,i,false,value.name);$('#variants-area').append(b)});$('#variants-area').append(el('div','','Alternatives may reflect other languages or pronunciations.'))}
 if(value.variant.source==='user')$('#source-area').textContent=value.variant.label;
 else{const a=el('a','',value.variant.label||'Published source');a.href=value.variant.url||'https://www.wikidata.org/';a.target='_blank';a.rel='noopener';$('#source-area').append('Source: ',a);}}
 else{$('#source-area').textContent=value.kind==='guess'?(value.engine==='model'?'Estimated by a small model trained on this library’s documented transcriptions; not a verified name transcription.':'Generated from simple transcription rules; not a verified name transcription.'):'';
 if(value.kind==='guess'&&value.alternatives?.length){$('#variants-area').append(el('span','','Other guesses: '));for(const k of value.alternatives){const b=el('button','variant-button',k);b.lang='ja';b.onclick=()=>setOutput({...value,kana:k,alternatives:[value.kana,...value.alternatives.filter(a=>a!==k)]});$('#variants-area').append(b)}}}
 $('#copy').disabled=!value.kana;$('#print-label-button').disabled=!value.kana;$('#edit-builder').hidden=mode==='build'||!value.kana;
 fitPreview();
}
// Best guess uses the learned model (dist/model/, trained on the library) once it has loaded, and the simple rules until then or if it cannot load.
let estimator=null;loadTransliterator().then(m=>{estimator=m}).catch(()=>{});
function estimate(text){
 const rules=guessName(text);if(rules.error||!estimator)return {kana:rules.kana,alternatives:[],engine:'rules'};
 try{const found=estimator.transliterate(text,'none',{width:4});if(found.length)return {kana:found[0].kana,alternatives:found.slice(1).map(f=>f.kana),engine:'model'}}catch{}
 return {kana:rules.kana,alternatives:[],engine:'rules'};
}
// Multi-part names join each part's kana with a middle dot. Parts found in the library keep their chosen transcription; the rest use simple rules.
let nameIndex=null;
function findNamePart(text){
 if(!nameIndex){
  if(!names.length)return null;
  nameIndex=new Map();
  for(const n of names)if(!nameIndex.has(normalize(n.name)))nameIndex.set(normalize(n.name),n);
  for(const n of names)for(const alias of n.aliases||[])if(!nameIndex.has(normalize(alias)))nameIndex.set(normalize(alias),n);
 }
 return nameIndex.get(normalize(text))||null;
}
function compositeKana(c){return c.parts.map(p=>p.row?variants(p.row)[p.index].kana:p.kana).join('・')}
function compositeOutput(c){return {name:c.name,kana:compositeKana(c),kind:c.parts.every(p=>p.row)?'known':'guess',composite:c}}
function chooseComposite(c,interactive=false){if(mode==='known')selected=c;setOutput(compositeOutput(c));renderResults();if(interactive&&mobileLayout.matches)resultCard.scrollIntoView({behavior:'smooth',block:'start'})}
// Known names: a multi-part search becomes one result only when every part is in the library.
function compositeSearch(raw){
 const parts=nameParts(raw);
 if(parts.length<2||findNamePart(raw))return {composite:null,missing:[]};
 const missing=[],pieces=parts.map(text=>{const row=findNamePart(text);if(!row)missing.push(text);return {text,row,index:0}});
 if(missing.length)return {composite:null,missing};
 if(filter!=='all'&&pieces.some(p=>!matchesFilter(p.row)))return {composite:null,missing:[]};
 const key=pieces.map(p=>normalize(p.text)).join(' ');
 // Keep the user's chosen alternative for each part while the same name stays on screen.
 if(selected?.composite&&selected.key===key)return {composite:selected,missing:[]};
 return {composite:{composite:true,key,name:raw,parts:pieces},missing:[]};
}
function compositeButton(c){
 const active=output.composite===c;
 const b=el('button','result'+(active?' selected':''));b.setAttribute('aria-pressed',String(active));
 const left=el('div');left.append(el('div','result-name',c.name),el('div','result-language',`Combined from ${c.parts.length} name parts`));
 const right=el('div','result-right');const kana=el('span','result-kana',active?output.kana:compositeKana(c));kana.lang='ja';right.append(kana,el('span','selection-mark',active?'✓':''));
 b.append(left,right);b.onclick=()=>chooseComposite(c,true);return b;
}
function renderCompositeDetails(value){
 const c=value.composite,area=$('#variants-area'),sources=$('#source-area');
 let alternatives=false;
 for(const p of c.parts){
  if(!p.row)continue;
  const vs=variants(p.row);if(vs.length<2)continue;
  alternatives=true;
  const line=el('div','composite-part',p.text+': ');
  vs.forEach((v,i)=>{const b=el('button','variant-button'+(i===p.index?' active':''),v.kana);b.lang='ja';b.setAttribute('aria-pressed',String(i===p.index));b.onclick=()=>{p.index=i;chooseComposite(c)};line.append(b)});
  area.append(line);
 }
 if(alternatives)area.append(el('div','','Alternatives may reflect other languages or pronunciations.'));
 for(const p of c.parts){
  if(!p.row)continue;
  const v=variants(p.row)[p.index],line=el('div','',p.text+': ');
  if(v.source==='user')line.append(v.label||'Custom transcription');
  else{const a=el('a','',v.label||'Published source');a.href=v.url||'https://www.wikidata.org/';a.target='_blank';a.rel='noopener';line.append(a)}
  sources.append(line);
 }
 if(c.parts.some(p=>!p.row))sources.append(el('div','','Parts without a library entry are estimated by a small model trained on the library (or by simple rules if it is unavailable); they are not verified transcriptions.'));
}
// Keep names on one line and find the largest size that fits the actual font.
function fitTextLine(line,maximum,heightLimit=Infinity){
 if(!line.clientWidth)return;
 const range=document.createRange();range.selectNodeContents(line);
 const fits=size=>{
  line.style.fontSize=size+'px';
  return range.getBoundingClientRect().width<=line.clientWidth-2&&line.scrollWidth<=line.clientWidth&&line.scrollHeight<=heightLimit;
 };
 if(fits(maximum))return;
 let lower=.1,upper=maximum;
 for(let step=0;step<16;step++){
  const size=(lower+upper)/2;
  if(fits(size))lower=size;else upper=size;
 }
 line.style.fontSize=(Math.floor(lower*100)/100)+'px';
}
function fitPreview(){
 const kana=$('#selected-kana');
 kana.style.fontSize='';
 const style=getComputedStyle(kana),maximum=parseFloat(style.fontSize),heightLimit=Math.ceil(parseFloat(style.maxHeight));
 fitTextLine(kana,maximum,heightLimit);
}
let previewWidth=0;
new ResizeObserver(([entry])=>{if(entry.contentRect.width!==previewWidth){previewWidth=entry.contentRect.width;fitPreview()}}).observe($('.card-center'));
document.fonts.addEventListener('loadingdone',()=>{fitPreview();if($('#print-dialog').open)updateLabel()});
const nameFonts={system:'','dela-gothic-one':'Dela Gothic One','rampart-one':'Rampart One','mochiy-pop-p-one':'Mochiy Pop P One','noto-sans-jp-900':'Noto Sans JP'};
async function loadNameFont(){
 const family=nameFonts[$('#name-font').value];
 if(family)await document.fonts.load(`${family==='Noto Sans JP'?900:400} 36px "${family}"`,output.kana||'サメ');
 await document.fonts.ready;
}
$('#name-font').onchange=async()=>{
 const choice=$('#name-font').value,family=nameFonts[choice];
 document.body.dataset.kanaFont=choice;
 document.documentElement.style.setProperty('--name-font',family?`"${family}", var(--jp)`:'var(--jp)');
 try{await loadNameFont();fitPreview();if($('#print-dialog').open)updateLabel()}catch{toast('The font could not load. Try the system font.')}
};
// Measure using the selected font so long names fit without truncation.
function fitLabel(label){
 const content=label.querySelector('.label-content'),lines=[...content.children].filter(line=>!line.hidden);
 if(!content.clientWidth||!content.clientHeight)return;
 const sizes=[10,54];
 [...content.children].forEach((line,i)=>fitTextLine(line,sizes[i]*96/72));
 const gap=Math.max(0,lines.length-1)*parseFloat(getComputedStyle(content).rowGap);
 // Reserve space for the optional lines, then reduce together only if needed.
 for(let step=0;step<5;step++){
  const height=lines.reduce((sum,line)=>sum+line.getBoundingClientRect().height,0);
  if(height+gap<=content.clientHeight)break;
  const scale=Math.max(.01,(content.clientHeight-gap-1)/height);
  lines.forEach(line=>line.style.fontSize=(parseFloat(line.style.fontSize)*scale)+'px');
 }
}
function updateLabel(){
 const name=output.kind==='build'?'':output.name;
 for(const label of $$('.thermal-label')){
  const [nameLine,kanaLine]=label.querySelector('.label-content').children;
  nameLine.textContent=name;nameLine.hidden=!name||!$('#label-show-name').checked;
  // With the guide on, each sound is a column: katakana above, its respelling centred beneath.
  if($('#label-show-guide').checked)kanaLine.replaceChildren(...syllables(output.kana));
  else kanaLine.textContent=output.kana;
  fitLabel(label);
 }
}
$('#print-label-button').onclick=()=>{
 $('#label-show-name').disabled=output.kind==='build'||!output.name;
 $('#print-dialog').showModal();updateLabel();
};
$('#label-show-name').onchange=updateLabel;$('#label-show-guide').onchange=updateLabel;
$('#close-print').onclick=()=>$('#print-dialog').close();
// Safari's print preview can look cropped, so explain it once before printing from Safari.
const isSafari=/Safari\//.test(navigator.userAgent)&&!/Chrome|Chromium|Android/.test(navigator.userAgent);
function confirmSafariPrintNote(){
 let hidden=false;try{hidden=localStorage.getItem('hideSafariPrintNote')==='1'}catch{}
 if(!isSafari||hidden)return Promise.resolve();
 const note=$('#safari-print-note');
 // Escape must not dismiss it: the user has to press OK.
 note.addEventListener('cancel',event=>event.preventDefault());
 note.showModal();
 return new Promise(resolve=>{
  $('#safari-note-ok').onclick=()=>{
   if($('#safari-note-hide').checked){try{localStorage.setItem('hideSafariPrintNote','1')}catch{}}
   note.close();resolve();
  };
 });
}
$('#print-confirm').onclick=async()=>{
 const button=$('#print-confirm');button.disabled=true;
 try{
  await confirmSafariPrintNote();
  await loadNameFont();updateLabel();window.print();
 }catch{toast('Could not open printing. Please try again.')}finally{button.disabled=false}
};
window.addEventListener('beforeprint',updateLabel);
new ResizeObserver(()=>{if($('#print-dialog').open)updateLabel()}).observe($('#label-preview-shell'));
// List every origin recorded in the library, A–Z, with how many names carry it.
function buildOriginOptions(){
 const counts=new Map();
 names.forEach(n=>(n.origins||[]).forEach(origin=>counts.set(origin,(counts.get(origin)||0)+1)));
 const options=[...counts].sort((a,b)=>a[0].localeCompare(b[0])).map(([origin,count])=>{const option=el('option','',`${origin} (${count.toLocaleString()})`);option.value='origin:'+origin;return option});
 $('#origin-options').replaceChildren(...options);
}
function renderResults(){if(!names.length)return;const raw=$('#name-search').value.trim(),q=normalize(raw);let pool=names.filter(n=>matchesFilter(n)&&(!q||normalize(n.name).includes(q)||(n.aliases||[]).some(alias=>normalize(alias).includes(q))||n.variants.some(v=>v.kana.includes(q))));
 if(q)pool.sort((a,b)=>(normalize(a.name)===q?-2:normalize(a.name).startsWith(q)?-1:0)-(normalize(b.name)===q?-2:normalize(b.name).startsWith(q)?-1:0)||a.name.localeCompare(b.name));
 else{
  // Keep the sample stable while choosing transcriptions or showing more results.
  if(sampleFilter!==filter||!sampledNames.length){
   sampledNames=[...pool];sampleFilter=filter;
   for(let i=sampledNames.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[sampledNames[i],sampledNames[j]]=[sampledNames[j],sampledNames[i]]}
  }
  pool=sampledNames;
 }
 const {composite,missing}=compositeSearch(raw),count=pool.length+(composite?1:0);
 $('#results-label').textContent=q?`${count.toLocaleString()} MATCH${count===1?'':'ES'}`:'A SAMPLING OF NAMES';
 const container=$('#results');container.replaceChildren();if(composite)container.append(compositeButton(composite));pool.slice(0,limit).forEach(row=>{const active=output.kind==='known'&&output.row===row,name=enteredSpelling(row,raw);const b=el('button','result'+(active?' selected':''));b.setAttribute('aria-pressed',String(active));const left=el('div');left.append(el('div','result-name',name),el('div','result-language',row.usage||(row.languages.length?row.languages.map(l=>labels[l]).join(' · '):(row.origins?.length?row.origins.join(' · ')+' origin':'Expanded dictionary'))));if(row.aliases?.length)left.append(el('div','result-language','Also transcribed: '+otherSpellings(row,name)));const right=el('div','result-right');const kana=el('span','result-kana',active?output.kana:variants(row)[0].kana);kana.lang='ja';right.append(kana,el('span','selection-mark',active?'✓':''));b.append(left,right);b.onclick=()=>choose(row,0,true,name);container.append(b)});
 if(!pool.length&&!composite)container.append(el('div','empty-state',missing.length?`Not found in the library: ${missing.join(', ')}. Try All names, make a best guess, or build the sounds yourself.`:'No documented match in this subset. Try All names, make a best guess, or build the sounds yourself.'));
 $('#load-more').hidden=pool.length<=limit;
}
function switchMode(next){mode=next;document.body.dataset.mode=next;placeResultCard();$('#edit-builder').hidden=next==='build'||!output.kana;for(const m of ['known','guess','build'])$('#'+m+'-panel').hidden=m!==next;$$('.mode').forEach(b=>{b.classList.toggle('active',b.dataset.mode===next);b.setAttribute('aria-pressed',String(b.dataset.mode===next))});if(next==='build')setOutput({name:'Your creation',kana:builder,kind:'build'});if(next==='known'){if(selected?.composite)chooseComposite(selected);else if(selected)choose(selected,variantIndex,false,selectedName);else setOutput({name:'',kana:'',kind:'known'})}if(next==='guess')setOutput(guessOutput)}
function changeBuilder(value){history.push(builder);builder=value;setOutput({name:'Your creation',kana:builder,kind:'build'})}
function renderChart(){
 const query=$('#romaji-input').value.trim();
 $('.builder-tabs').hidden=!!query;
 const matches=query?filterKana(query):[];
 const rows=query?matches.filter(row=>!specials.includes(row)):charts[chart];
 const marks=query?matches.filter(row=>specials.includes(row)):specials;
 const c=$('#kana-chart');
 c.style.gridTemplateColumns=!query&&chart==='combinations'?'repeat(3,1fr)':'repeat(5,1fr)';
 c.replaceChildren(...rows.map(row=>row?keyButton(row):el('span','kana-key empty')));
 $('#special-chart').replaceChildren(...marks.map(keyButton));
 $('#special-chart').hidden=marks.length===0;$('#special-heading').hidden=marks.length===0;
 $('#kana-no-matches').hidden=!query||matches.length>0;
 $('#kana-filter-status').textContent=query?`${matches.length} matching sound${matches.length===1?'':'s'} · all groups`:'';
 $('#clear-kana-filter').hidden=!query;$('.kana-filter-summary').hidden=!query;
 $$('.chart-tab').forEach(b=>{const active=!query&&b.dataset.chart===chart;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active))});
}
function resetKanaFilter(){
 $('#romaji-input').value='';renderChart();$('#romaji-input').focus();
}
const specialKeyLabels={'ァ':'small a','ィ':'small i','ゥ':'small u','ェ':'small e','ォ':'small o','ャ':'small ya','ュ':'small yu','ョ':'small yo','ッ':'consonant pause','ー':'long vowel','・':'separator'};
function keyButton(row){const b=el('button','kana-key'),label=specialKeyLabels[row[1]]||row[0];b.setAttribute('aria-label',`${label}: ${row[1]}`);if(specialKeyLabels[row[1]])b.title=`Type “${row[1]==='・'?'.':row[0]}” and press Add or Enter`;const k=el('b','',row[1]);k.lang='ja';b.append(k,el('small','',label));b.onclick=()=>{if(builder.length>=60){toast('Keep your name under 60 characters.');return}changeBuilder(builder+row[1]);resetKanaFilter();$('#romaji-feedback').textContent='Added. Type to find the next sound, or choose a key below.'};return b}
function generate(){const raw=$('#guess-name').value.trim();if(!raw){toast('Enter your name to begin.');$('#guess-name').focus();return}
 const match=names.find(n=>normalize(n.name)===normalize(raw))||names.find(n=>(n.aliases||[]).some(alias=>normalize(alias)===normalize(raw)));if(match){const vs=variants(match);const v=vs[0];setOutput({name:raw,kana:v.kana,kind:'known',row:match,variant:v});toast(v.source==='user'?'Using your custom name transcription.':'Found a published transcription in the name library.');return}
 const parts=nameParts(raw);
 if(parts.length>1){
  // Validate the whole name first so unsupported characters get the same message as before.
  const whole=guessName(raw);if(whole.error){toast(whole.error);return}
  const pieces=parts.map(text=>{const row=findNamePart(text);return row?{text,row,index:0}:{text,kana:estimate(text).kana}});
  setOutput(compositeOutput({name:raw,parts:pieces}));
  toast(pieces.every(p=>p.row)?'Found published transcriptions for each name part.':'Found published transcriptions for some name parts. Other parts are estimated by a model trained on the library.');
  return;
 }
 const r=guessName(raw);if(r.error){toast(r.error);return}const est=estimate(raw);setOutput({name:raw,kana:est.kana,kind:'guess',engine:est.engine,alternatives:est.alternatives});
}
function capitalizeName(text){return text.replace(/(^|[\s\p{Pd}'’])(\p{L})/gu,(_,separator,letter)=>separator+letter.toUpperCase())}
function capitalizeNameField(input){
 const value=input.value,next=capitalizeName(value);
 if(next===value)return;
 const start=input.selectionStart,end=input.selectionEnd,direction=input.selectionDirection;
 input.value=next;
 if(start!==null&&end!==null)input.setSelectionRange(capitalizeName(value.slice(0,start)).length,capitalizeName(value.slice(0,end)).length,direction||'none');
}
for(const id of ['name-search','guess-name']){
 const input=$('#'+id),update=()=>{capitalizeNameField(input);if(id==='name-search'){limit=7;if(!input.value.trim())sampledNames=[];renderResults()}};
 input.addEventListener('input',event=>{if(!event.isComposing)update()});
 input.addEventListener('compositionend',update);
}
$$('.mode').forEach(b=>b.onclick=()=>switchMode(b.dataset.mode));$('#name-filter').onchange=e=>{filter=e.target.value;limit=7;renderResults()};
$('#load-more').onclick=()=>{limit+=40;renderResults()};$('#try-guess').onclick=()=>{if($('#name-search').value)$('#guess-name').value=$('#name-search').value;switchMode('guess');$('#guess-name').focus()};$('#try-build').onclick=()=>switchMode('build');const generateAndReveal=()=>{const before=output;generate();if(output!==before&&matchMedia('(max-width:900px)').matches)resultCard.scrollIntoView({behavior:'smooth',block:'start'})};$('#generate').onclick=generateAndReveal;$('#clear-guess').onclick=()=>{$('#guess-name').value='';setOutput({name:'',kana:'',kind:'guess'});$('#guess-name').focus()};$('#guess-name').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)generateAndReveal()};
$('#edit-builder').onclick=()=>{builder=output.kana;history=[];switchMode('build');if(matchMedia('(max-width:900px)').matches)resultCard.scrollIntoView({behavior:'smooth',block:'start'})};
$$('.chart-tab').forEach(b=>b.onclick=()=>{chart=b.dataset.chart;$('#romaji-input').value='';renderChart()});
$('#romaji-input').oninput=()=>{renderChart();$('#romaji-feedback').textContent='Type to filter all sounds. Choose a key, or press Add / Enter to add your romaji.'};
$('#clear-kana-filter').onclick=resetKanaFilter;renderChart();
$('#add-romaji').onclick=()=>{const value=$('#romaji-input').value;if(!value.trim())return;const r=fromRomaji(value);if(r.error){$('#romaji-feedback').textContent=r.error;return}if((builder+r.kana).length>60){toast('Keep your name under 60 characters.');return}changeBuilder(builder+r.kana);resetKanaFilter();$('#romaji-feedback').textContent='Added. Type to find the next sound, or choose a key below.'};$('#romaji-input').onkeydown=e=>{if(e.key==='Enter')$('#add-romaji').click()};$('#clear-builder').onclick=()=>changeBuilder('');$('#undo').onclick=()=>{if(history.length){builder=history.pop();setOutput({name:'Your creation',kana:builder,kind:'build'})}};
$('#copy').onclick=async()=>{try{await navigator.clipboard.writeText(output.kana);toast('Katakana copied.')}catch{const t=el('textarea');t.value=output.kana;t.style.position='fixed';t.style.opacity='0';document.body.append(t);t.select();const ok=document.execCommand('copy');t.remove();toast(ok?'Katakana copied.':'Copy unavailable. Select the katakana text to copy it.')}};
function showAbout(){$('#about-dialog').showModal()}$('#sources-footer').onclick=showAbout;$('#close-about').onclick=()=>$('#about-dialog').close();$('#about-dialog').onclick=e=>{if(e.target===$('#about-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close()}};
document.addEventListener('keydown',e=>{if(e.key==='/'&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)&&!$('#about-dialog').open){e.preventDefault();switchMode('known');$('#name-search').focus()}});
try{({names,meta}=await loadLibrary());const download=document.querySelector('#download-library');download.href=URL.createObjectURL(new Blob([JSON.stringify({names,meta},null,2)],{type:'application/json'}));download.download='kana-name-library.json';buildOriginOptions();$('#library-count').textContent=`${names.length.toLocaleString()} documented names`;$('#about-count').textContent=`${names.length.toLocaleString()} name records, including ${meta.languageCounts.en.toLocaleString()} in the English subset, ${meta.languageCounts.es.toLocaleString()} Spanish, and ${meta.languageCounts.pt_BR.toLocaleString()} Brazilian Portuguese. Subsets overlap. Dictionary snapshot: ${meta.dictionaryDate.replace(/\s*-->.*/,'')}.`;const launchName=nextLaunchName();selected=names.find(n=>n.name===launchName)||names[0];if(mode==='known')choose(selected);else renderResults();}catch(error){$('#library-count').textContent='Library unavailable';$('#results').append(el('div','empty-state','The name library could not load. Refresh to retry. Best guess and the syllabary builder are still available.'));if(mode==='known')setOutput({name:'Your name',kana:'',kind:'known'})}
