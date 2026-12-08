export const charts={
 basic:[['a','ア'],['i','イ'],['u','ウ'],['e','エ'],['o','オ'],['ka','カ'],['ki','キ'],['ku','ク'],['ke','ケ'],['ko','コ'],['sa','サ'],['shi','シ'],['su','ス'],['se','セ'],['so','ソ'],['ta','タ'],['chi','チ'],['tsu','ツ'],['te','テ'],['to','ト'],['na','ナ'],['ni','ニ'],['nu','ヌ'],['ne','ネ'],['no','ノ'],['ha','ハ'],['hi','ヒ'],['fu','フ'],['he','ヘ'],['ho','ホ'],['ma','マ'],['mi','ミ'],['mu','ム'],['me','メ'],['mo','モ'],['ya','ヤ'],null,['yu','ユ'],null,['yo','ヨ'],['ra','ラ'],['ri','リ'],['ru','ル'],['re','レ'],['ro','ロ'],['wa','ワ'],null,['n','ン'],null,['wo','ヲ']],
 voiced:[['ga','ガ'],['gi','ギ'],['gu','グ'],['ge','ゲ'],['go','ゴ'],['za','ザ'],['ji','ジ'],['zu','ズ'],['ze','ゼ'],['zo','ゾ'],['da','ダ'],['di (dji)','ヂ'],['du (dzu)','ヅ'],['de','デ'],['do','ド'],['ba','バ'],['bi','ビ'],['bu','ブ'],['be','ベ'],['bo','ボ'],['pa','パ'],['pi','ピ'],['pu','プ'],['pe','ペ'],['po','ポ']],
 combinations:[['kya','キャ'],['kyu','キュ'],['kyo','キョ'],['sha','シャ'],['shu','シュ'],['sho','ショ'],['cha','チャ'],['chu','チュ'],['cho','チョ'],['nya','ニャ'],['nyu','ニュ'],['nyo','ニョ'],['hya','ヒャ'],['hyu','ヒュ'],['hyo','ヒョ'],['mya','ミャ'],['myu','ミュ'],['myo','ミョ'],['rya','リャ'],['ryu','リュ'],['ryo','リョ'],['gya','ギャ'],['gyu','ギュ'],['gyo','ギョ'],['ja','ジャ'],['ju','ジュ'],['jo','ジョ'],['bya','ビャ'],['byu','ビュ'],['byo','ビョ'],['pya','ピャ'],['pyu','ピュ'],['pyo','ピョ']],
 foreign:[['fa','ファ'],['fi','フィ'],['fe','フェ'],['fo','フォ'],['fyu','フュ'],['va','ヴァ'],['vi','ヴィ'],['vu','ヴ'],['ve','ヴェ'],['vo','ヴォ'],['ti','ティ'],['tu','トゥ'],['di','ディ'],['du','ドゥ'],['dyu','デュ'],['wi','ウィ'],['we','ウェ'],['wo','ウォ'],['she','シェ'],['che','チェ'],['je','ジェ'],['tsa','ツァ'],['tsi','ツィ'],['tse','ツェ'],['tso','ツォ'],['kwa','クァ'],['kwi','クィ'],['kwe','クェ'],['kwo','クォ'],['ye','イェ']]};
export const specials=[['xa','ァ'],['xi','ィ'],['xu','ゥ'],['xe','ェ'],['xo','ォ'],['xya','ャ'],['xyu','ュ'],['xyo','ョ'],['xtsu','ッ'],[':','ー'],['dot','・']];
const map={};
for(const group of Object.values(charts))for(const row of group){if(row)map[row[0].split(' ')[0].replace('*','')]=row[1]}
Object.assign(map,{wo:'ヲ',who:'ウォ',si:'シ',ci:'シ',sya:'シャ',syu:'シュ',syo:'ショ',tya:'チャ',tyu:'チュ',tyo:'チョ',hu:'フ',zi:'ジ',jya:'ジャ',jyu:'ジュ',jyo:'ジョ',dji:'ヂ',dzu:'ヅ',xtsu:'ッ',ltsu:'ッ',xa:'ァ',xi:'ィ',xu:'ゥ',xe:'ェ',xo:'ォ',xya:'ャ',xyu:'ュ',xyo:'ョ',la:'ァ',li:'ィ',lu:'ゥ',le:'ェ',lo:'ォ',lya:'ャ',lyu:'ュ',lyo:'ョ',wok:'ヲ'});
// The foreign-sound keys di/du deliberately take precedence over historical ヂ/ヅ.
const keys=Object.keys(map).sort((a,b)=>b.length-a.length);
export const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
// A full name can have several parts, such as given, middle, and family names. Spaces and hyphens separate them.
export const nameParts=input=>input.trim().split(/[\s-]+/).filter(Boolean);
export function filterKana(input){
 const query=input.normalize('NFKC').toLowerCase().trim();
 const rows=[...Object.values(charts).flat().filter(Boolean),...specials];
 if(!query)return rows;
 return rows.filter(([romaji,kana])=>{
  const readings=[...romaji.toLowerCase().split(/[ ()]+/),...Object.keys(map).filter(key=>map[key]===kana)];
  if(kana==='ー')readings.push('-', 'long');
  if(kana==='・')readings.push('.', '·');
  return kana.startsWith(query)||readings.some(reading=>reading.startsWith(query));
 });
}
export function fromRomaji(input){
 const s=input.toLowerCase().normalize('NFKC').replace(/[āīūēō]/g,c=>({ā:'a:',ī:'i:',ū:'u:',ē:'e:',ō:'o:'}[c])).replace(/[\s-]+/g,'');
 let kana='',i=0;
 while(i<s.length){
  if(/[ァ-ヺー・]/.test(s[i])){kana+=s[i++];continue}
  if(s[i]===':'){kana+='ー';i++;continue}
  if(s[i]==='.'||s[i]==='·'){kana+='・';i++;continue}
  if(s[i]==='n'&&(i===s.length-1||s[i+1]==="'"||!/[aeiouy]/.test(s[i+1]))){kana+='ン';i+=s[i+1]==="'"||s.slice(i)==='nn'?2:1;continue}
  if(s.startsWith('tch',i)){kana+='ッ';i++;continue}
  if(s[i]===s[i+1]&&/[bcdfghjkmprstvwxyz]/.test(s[i])){kana+='ッ';i++;continue}
  const key=keys.find(k=>s.startsWith(k,i));
  if(!key)return {kana:'',error:`Couldn’t read “${s.slice(i,i+8)}”. Try syllables such as ka, shi, ti, or jo.`};
  kana+=map[key];i+=key.length;
 }
 return {kana,error:null};
}
const reverse={};
for(const group of Object.values(charts))for(const row of group)if(row&&!reverse[row[1]])reverse[row[1]]=row[0].split(' ')[0].replace('*','');
// Legacy チァ represents チャ, as in クリスチァン / クリスチャン.
// https://repository.ninjal.ac.jp/record/2872/files/LR-CCG-10-05-02.pdf
Object.assign(reverse,{'チァ':'cha','ヂ':'ji','ヅ':'zu','ヲ':'o','ァ':'a','ィ':'i','ゥ':'u','ェ':'e','ォ':'o','ャ':'ya','ュ':'yu','ョ':'yo','ヴ':'vu','ー':'long','・':'·','ッ':'pause'});
export function breakdown(kana){
 const tokens=[];
 for(let i=0;i<kana.length;i++){
  const two=kana.slice(i,i+2);
  if(reverse[two]){tokens.push({kana:two,romaji:reverse[two]});i++}
  else tokens.push({kana:kana[i],romaji:reverse[kana[i]]||kana[i]});
 }
 return tokens;
}
export function toRomaji(kana){
 const tokens=breakdown(kana);
 return tokens.map((t,i)=>{if(t.kana==='ー')return '—';if(t.kana==='ッ'){const n=tokens[i+1]?.romaji||'';return /^[bcdfghjklmnpqrstvwxyz]/.test(n)?(n.startsWith('ch')?'t':n[0]):'’'}if(t.kana==='ン'&&/^[aeiouy]/.test(tokens[i+1]?.romaji||''))return "n'";return t.romaji}).join('').replace(/([aeiou])—/g,(_,v)=>({a:'ā',i:'ī',u:'ū',e:'ē',o:'ō'}[v])).replace(/—/g,'-');
}
// An English-style respelling for each sound (mu = moo), grouped so that ー and ッ join the sound before them; ー reads as “bah (long)”.
const vowelSounds={a:'ah',i:'ee',u:'oo',e:'eh',o:'oh'};
function respell(romaji){
 if(romaji==='n')return 'n';
 const m=romaji.match(/^([^aeiou]*)([aeiou])$/);
 return m?m[1]+vowelSounds[m[2]]:romaji;
}
export function pronunciationGuide(kana){
 const tokens=breakdown(kana),groups=[];
 tokens.forEach((t,i)=>{
  const last=groups[groups.length-1];
  if(t.kana==='・'){groups.push({kana:t.kana,guide:''});return}
  if(t.kana==='ー'&&last&&(last.vowel||last.long)){last.kana+=t.kana;if(!last.long)last.guide+=' (long)';last.long=true;last.vowel=null;return}
  if(t.kana==='ッ'){
   const next=tokens[i+1]?.romaji||'',consonant=/^[bcdfghjklmnpqrstvwxyz]/.test(next)?(next.startsWith('ch')?'t':next.startsWith('sh')?'sh':next[0]):'';
   // After a long vowel the consonant can't join "bah (long)", so ッ gets its own column.
   if(last&&last.kana!=='・'&&!last.long){last.kana+=t.kana;last.guide+=consonant;last.vowel=null}
   else groups.push({kana:t.kana,guide:consonant});
   return;
  }
  const vowel=/[aeiou]$/.test(t.romaji)?t.romaji.slice(-1):null;
  groups.push({kana:t.kana,guide:t.kana==='ー'?'':respell(t.romaji),vowel});
 });
 return groups.map(({kana,guide})=>({kana,guide}));
}
// Heuristics for names absent from the library. This does not infer a person's pronunciation.
export function guessName(input,language='en'){
 const original=input.trim();if(!original)return {kana:'',error:'Enter a name first.'};
 if(!/^[\p{L}\s'’.-]+$/u.test(original))return {kana:'',error:'Use letters, spaces, apostrophes, or hyphens in the name.'};
 const parts=original.split(/[\s-]+/).filter(Boolean);const result=[];
 for(const part of parts){
  let s=normalize(part.replace(/ñ/gi,'ny').replace(/ç/gi,'s')).replace(/['’]/g,'');
  if(!/^[a-z]+$/.test(s))return {kana:'',error:'Use a Latin-letter name, or enter Japanese-style romaji.'};
  if(language==='es')s=s.replace(/^h/,'').replace(/ch/g,'ty').replace(/ll/g,'y').replace(/rr/g,'r').replace(/qu(?=[ei])/g,'k').replace(/gu(?=[ei])/g,'g').replace(/g(?=[ei])/g,'h').replace(/j/g,'h').replace(/c(?=[ei])/g,'s').replace(/c/g,'k').replace(/z/g,'s').replace(/v/g,'b').replace(/ñ/g,'ny').replace(/ty/g,'ch');
  else if(language==='pt_BR')s=s.replace(/lh/g,'ly').replace(/nh/g,'ny').replace(/ch/g,'sh').replace(/qu(?=[ei])/g,'k').replace(/gu(?=[ei])/g,'g').replace(/g(?=[ei])/g,'j').replace(/c(?=[ei])/g,'s').replace(/c/g,'k').replace(/^r|rr/g,'h').replace(/ti(?=[aou])/g,'chi').replace(/di(?=[aou])/g,'ji').replace(/ao$/,'aon').replace(/s$/,'su');
  else s=s.replace(/tion/g,'shon').replace(/ph/g,'f').replace(/th/g,'s').replace(/sh/g,'sh').replace(/ch/g,'ch').replace(/ck/g,'k').replace(/qu/g,'kw').replace(/ee/g,'i:').replace(/oo/g,'u:').replace(/ea/g,'i:').replace(/ai|ay/g,'ei').replace(/oa/g,'o:').replace(/c(?=[eiy])/g,'s').replace(/c/g,'k').replace(/x/g,'ks').replace(/([b-df-hj-np-tv-z])e$/,'$1');
  let kana='',i=0;
  const sounds={a:'ア',i:'イ',u:'ウ',e:'エ',o:'オ',b:'ブ',d:'ド',f:'フ',g:'グ',h:'ハ',j:'ジ',k:'ク',l:'ル',m:'ム',n:'ン',p:'プ',q:'ク',r:'ル',s:'ス',t:'ト',v:'ヴ',w:'ウ',x:'クス',y:'イ',z:'ズ',':':'ー'};
  s=s.replace(/l/g,'r');
  while(i<s.length){
   if(s[i]===s[i+1]&&/[bcdfgkmpst]/.test(s[i])){kana+='ッ';i++;continue}
   const key=keys.find(k=>!k.startsWith('x')&&s.startsWith(k,i)&&k!=='n');
   if(key){kana+=map[key];i+=key.length}else{kana+=sounds[s[i]]||'';i++}
  }
  result.push(kana);
 }
 return {kana:result.join('・'),error:null};
}
