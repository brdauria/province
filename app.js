'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const SVG = 'http://www.w3.org/2000/svg';
  const geoNode = $('geo-data');
  const configNode = $('app-config');
  if (!geoNode || !configNode) {
    console.error('I dati della mappa non sono incorporati. Esegui: python build.py');
    return;
  }
  const geo = JSON.parse(geoNode.textContent);
  const cfg = JSON.parse(configNode.textContent);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const decodeVal = Object.fromEntries([...alphabet].map((c,i) => [c,i]));
  const arcPoints = geo.arcs.map(s => {
    const result=[];
    for(let i=0;i<s.length;i+=4){
      const lon=6+(decodeVal[s[i]]*64+decodeVal[s[i+1]])/200;
      const lat=48-(decodeVal[s[i+2]]*64+decodeVal[s[i+3]])/200;
      result.push([lon,lat]);
    }
    return result;
  });
  const projected = arcPoints.map(a=>a.map(([x,y])=>[36+(x-6)*47,20+(48-y)*49.5]));
  const location = (lon,lat) => [36+(lon-6)*47,20+(48-lat)*49.5];
  const arcAt = n => n>=0 ? projected[n] : [...projected[~n]].reverse();
  function lineFor(refs, close) {
    const all=[];
    for(const n of refs){const pts=arcAt(n);all.push(...(all.length?pts.slice(1):pts));}
    if(all.length<2)return '';
    return 'M'+all.map(p=>`${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('L')+(close?'Z':'');
  }
  const createSVG=(tag,attrs={})=>{
    const el=document.createElementNS(SVG,tag);
    for(const [key,val] of Object.entries(attrs)) el.setAttribute(key,String(val));
    return el;
  };
  const domUnit=new Map();
  const byId=new Map(geo.units.map(u=>[u.id,u]));
  const allRegions=new Set(geo.units.map(u=>u.region));
  const state={game:null, audio:null, sound:!!cfg.soundEnabledByDefault,zoom:1,panX:0,panY:0,drag:null,unlocked:false,flashTimeout:null,tickHandle:null,advanceTimeout:null};

  function makeMap(){
    const provinces=$('provinceLayer'), regionLines=$('regionLines');
    const regionArcUse=new Map();
    for(const unit of geo.units){
      const group=regionArcUse.get(unit.region)||new Map();
      for(const poly of unit.polygons){for(const ring of poly){
        for(const a of ring){const n=a<0?~a:a;group.set(n,(group.get(n)||0)+1);}
      }}
      regionArcUse.set(unit.region,group);
      const path=createSVG('path',{
        d:unit.polygons.map(poly=>poly.map(refs=>lineFor(refs,true)).join('')).join(''),
        'class':'province-shape', 'data-id':unit.id,'data-region':unit.region,
        'fill-rule':'evenodd',tabindex:'0',role:'button',
        'aria-label':`${unit.name}, ${unit.region}`
      });
      provinces.appendChild(path);
      domUnit.set(unit.id,path);
    }
    const borderRefs=new Set();
    for(const group of regionArcUse.values())for(const [n,count] of group)if(count===1)borderRefs.add(n);
    const border=createSVG('path',{'class':'region-boundary',d:[...borderRefs].map(n=>lineFor([n],false)).join('')});
    regionLines.appendChild(border);
    const svg=$('italyMap');
    let hovered='';
    function hoverUnit(el){
      const g=state.game;
      const id=el?.dataset?.id||'';
      const value=g?.mode==='regione' && id ? byId.get(id).region : id;
      if(value===hovered)return;
      hovered=value;
      for(const u of geo.units){
        domUnit.get(u.id).classList.toggle('is-hovered',!!g && !g.locked && !!id && (g.mode==='regione'?u.region===value:u.id===value));
      }
    }
    provinces.addEventListener('pointerover',e=>{if(!state.drag?.moved)hoverUnit(e.target.closest('.province-shape'));});
    provinces.addEventListener('pointerout',e=>{
      if(!e.relatedTarget?.closest || !e.relatedTarget.closest('.province-shape'))hoverUnit(null);
    });
    provinces.addEventListener('click',e=>{
      const p=e.target.closest('.province-shape');
      if(!p || state.drag?.suppressClick)return;
      selectUnit(p.dataset.id);
    });
    provinces.addEventListener('keydown',e=>{
      if(e.key!=='Enter' && e.key!==' ')return;
      const p=e.target.closest('.province-shape');
      if(p){e.preventDefault();selectUnit(p.dataset.id);}
    });
    svg.addEventListener('pointerdown',e=>{
      if(e.button!==0)return;
      state.drag={id:e.pointerId,startX:e.clientX,startY:e.clientY,panX:state.panX,panY:state.panY,moved:false,suppressClick:false};
      // Keep province paths as click targets; capture would retarget clicks to the SVG.
    });
    svg.addEventListener('pointermove',e=>{
      const drag=state.drag;
      if(!drag ||drag.id!==e.pointerId)return;
      const dx=e.clientX-drag.startX,dy=e.clientY-drag.startY;
      if(Math.abs(dx)+Math.abs(dy)>8)drag.moved=true;
      if(drag.moved && state.zoom>1){
        const ratio=720/svg.getBoundingClientRect().width;
        state.panX=drag.panX+dx*ratio;state.panY=drag.panY+dy*ratio;
        limitPan();applyZoom();svg.classList.add('grabbing');
      }
    });
    const endDrag=e=>{
      const drag=state.drag;
      if(!drag||drag.id!==e.pointerId)return;
      drag.suppressClick=drag.moved && state.zoom>1;
      svg.classList.remove('grabbing');
      if(drag.suppressClick){
        // SVG click follows pointerup; clear after it has been dispatched.
        setTimeout(()=>{if(state.drag===drag)state.drag=null;},0);
      }else state.drag=null;
    };
    svg.addEventListener('pointerup',endDrag);
    svg.addEventListener('pointercancel',endDrag);
    svg.addEventListener('dblclick',e=>{e.preventDefault();adjustZoom(cfg.zoomFactor);});
    svg.addEventListener('wheel',e=>{
      e.preventDefault();adjustZoom(e.deltaY<0?cfg.zoomFactor:1/cfg.zoomFactor);
    },{passive:false});
  }
  function limitPan(){
    const limitX=360*(state.zoom-1);
    const limitY=350*(state.zoom-1);
    state.panX=Math.max(-limitX,Math.min(limitX,state.panX));
    state.panY=Math.max(-limitY,Math.min(limitY,state.panY));
  }
  function applyZoom(){
    const cx=360,cy=350;
    $('mapWorld').setAttribute('transform',`translate(${(cx+state.panX-cx*state.zoom).toFixed(2)} ${(cy+state.panY-cy*state.zoom).toFixed(2)}) scale(${state.zoom.toFixed(3)})`);
    $('zoomOut').disabled=state.zoom<=1.001;
    $('zoomIn').disabled=state.zoom>=cfg.maxZoom-.001;
  }
  function adjustZoom(multiple){
    state.zoom=Math.max(1,Math.min(cfg.maxZoom,state.zoom*multiple));
    if(state.zoom===1){state.panX=0;state.panY=0;}
    limitPan();applyZoom();
  }

  function randomize(a){
    const o=[...a];
    for(let i=o.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[o[i],o[j]]=[o[j],o[i]];}
    return o;
  }
  function timeString(seconds){let n=Math.max(0,Math.ceil(seconds));return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;}
  function current(){return state.game?.questions[state.game.index]||null;}
  function fillSettings(){
    const count=$('questionCount'), duration=$('durationMinutes');
    for(const n of cfg.questionOptions){const opt=new Option(`${n} ${n===1?'capoluogo':'capoluoghi'}`,n);count.add(opt);}
    for(const n of cfg.durationOptionsMinutes){const opt=new Option(`${n} ${n===1?'minuto':'minuti'}`,n);duration.add(opt);}
    count.value=String(cfg.defaultQuestions);
    duration.value=String(cfg.defaultDurationMinutes);
    for(const b of ['zoomIn','zoomOut','zoomReset']){
      $(b).addEventListener('click',()=>{
        if(b==='zoomReset'){state.zoom=1;state.panX=0;state.panY=0;applyZoom();}
        else adjustZoom(b==='zoomIn'?cfg.zoomFactor:1/cfg.zoomFactor);
      });
    }
    $('setupForm').addEventListener('submit',e=>{e.preventDefault();startGame();});
    $('soundButton').addEventListener('click',()=>{state.sound=!state.sound;updateSoundButton();if(state.sound)unlockAudio();});
    $('finishNow').addEventListener('click',()=>finish('interrotta'));
    $('newGame').addEventListener('click',resetGame);
    $('downloadResults').addEventListener('click',()=>{if(state.game?.result)exportCSV([state.game.result],`geoquiz-${fileSafe(state.game.result.name)}.csv`);});
    $('historyButton').addEventListener('click',showHistory);
    $('closeHistory').addEventListener('click',()=>$('historyDialog').close());
    $('historyDialog').addEventListener('click',e=>{if(e.target===$('historyDialog'))e.target.close();});
    $('exportHistory').addEventListener('click',()=>exportCSV(loadHistory(),'geoquiz-risultati.csv'));
    $('clearHistory').addEventListener('click',()=>{
      if(!window.confirm('Vuoi eliminare i risultati salvati su questo dispositivo?'))return;
      try{localStorage.removeItem(cfg.resultsStorageKey);}catch(_){/* Private browsing */}
      paintHistory();
    });
    updateSoundButton();applyZoom();
    $('mapHint').textContent='Ingrandisci per scegliere con precisione';
  }
  function updateSoundButton(){
    const b=$('soundButton');
    b.setAttribute('aria-label',state.sound?'Disattiva suoni':'Attiva suoni');
    b.title=state.sound?'Disattiva suoni':'Attiva suoni';
    b.classList.toggle('muted',!state.sound);
    b.setAttribute('aria-pressed',String(state.sound));
  }
  function unlockAudio(){
    if(!state.sound)return;
    try{
      const AudioCtx=window.AudioContext||window.webkitAudioContext;
      if(!AudioCtx)return;
      if(!state.audio)state.audio=new AudioCtx();
      if(state.audio.state==='suspended')state.audio.resume().catch(()=>{});
    }catch(_){/* Audio is optional */}
  }
  function tone(frequency,duration,type,start,gain,fallTo){
    if(!state.sound||!state.audio||state.audio.state!=='running')return;
    const ctx=state.audio, t=ctx.currentTime+start, o=ctx.createOscillator(),g=ctx.createGain();
    o.type=type;o.frequency.setValueAtTime(frequency,t);
    if(fallTo)o.frequency.exponentialRampToValueAtTime(fallTo,t+duration);
    g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(gain,t+.012);
    g.gain.exponentialRampToValueAtTime(.0001,t+duration);
    o.connect(g);g.connect(ctx.destination);o.start(t);o.stop(t+duration+.02);
  }
  function playSound(correct){
    unlockAudio();
    if(correct){tone(659,.16,'sine',0,cfg.soundVolume);tone(880,.28,'sine',.12,cfg.soundVolume*.8);}
    else{tone(145,.15,'sawtooth',0,cfg.soundVolume*.52,95);tone(120,.15,'sawtooth',.17,cfg.soundVolume*.48,75);}
  }
  function clearMap(){
    for(const path of domUnit.values())path.classList.remove('solved-correct','solved-wrong','pulse-correct','pulse-wrong','is-hovered');
    $('cityLayer').replaceChildren();
    state.zoom=1;state.panX=0;state.panY=0;applyZoom();
  }
  function startGame(){
    const name=$('studentName').value.trim();
    if(!name){$('studentName').focus();return;}
    unlockAudio();
    clearScheduled();clearMap();renderedLabels.length=0;
    const mode=document.querySelector('input[name="mode"]:checked').value;
    const n=Math.min(geo.units.length,Math.max(1,Number($('questionCount').value)||cfg.defaultQuestions));
    const minutes=Number($('durationMinutes').value)||cfg.defaultDurationMinutes;
    const units=randomize(geo.units).slice(0,n);
    const questions=units.map(unit=>({unit,city:unit.cities[Math.floor(Math.random()*unit.cities.length)]}));
    const now=Date.now();
    state.game={name,mode,questions,startedAt:now,deadline:now+minutes*60000,
      duration:minutes*60,index:0,attempts:0,correct:0,errors:0,score:0,answered:0,
      locked:false,finished:false,results:[],result:null};
    $('setupPanel').hidden=true;$('resultPanel').hidden=true;$('playPanel').hidden=false;
    $('mapInstruction').textContent=mode==='regione'?'Trova la regione sulla mappa':'Trova la provincia sulla mappa';
    $('mapHint').textContent=mode==='regione'?'Seleziona una provincia della regione':'Seleziona la provincia esatta';
    $('mapCounter').textContent=mode==='regione'?'LIVELLO · REGIONI':'LIVELLO · PROVINCE';
    $('challengeText').textContent=mode==='regione'?'In quale regione si trova...':'In quale provincia si trova...';
    refreshStats();showQuestion();tick();
    state.tickHandle=setInterval(tick,150);
  }
  function clearScheduled(){
    if(state.tickHandle){clearInterval(state.tickHandle);state.tickHandle=null;}
    if(state.advanceTimeout){clearTimeout(state.advanceTimeout);state.advanceTimeout=null;}
    if(state.flashTimeout){clearTimeout(state.flashTimeout);state.flashTimeout=null;}
  }
  function showQuestion(){
    const g=state.game, q=current();
    if(!g||g.finished)return;
    if(!q){finish('completata');return;}
    g.attempts=0;g.locked=false;
    for(const path of domUnit.values())path.classList.remove('pulse-correct','pulse-wrong','is-hovered');
    $('questionIndex').textContent=`DOMANDA ${g.index+1} DI ${g.questions.length}`;
    $('questionPercentage').textContent=`${Math.round(100*g.answered/g.questions.length)}%`;
    $('progressFill').style.width=`${100*g.answered/g.questions.length}%`;
    $('questionName').textContent=q.city.name;
    $('mapInstruction').textContent=`Trova ${q.city.name} sulla mappa`;
    feedback('Scegli una zona sulla mappa.','neutral');
    pips();
  }
  function pips(){
    const g=state.game;if(!g)return;
    const remaining=Math.max(0,cfg.maxAttempts-g.attempts);
    $('attemptPips').replaceChildren();
    for(let i=0;i<cfg.maxAttempts;i++){
      const el=document.createElement('span');el.className='pip'+(i>=remaining?' empty':'');
      $('attemptPips').appendChild(el);
    }
    $('attemptPips').setAttribute('aria-label',`${remaining} tentativi rimasti`);
  }
  function feedback(message,kind){
    const el=$('feedback');el.classList.remove('correct','wrong');
    if(kind!=='neutral')el.classList.add(kind);
    $('feedbackText').textContent=message;
    const q=current();
    const g=state.game;
    if(q && g && kind==='correct'){
      $('mapInstruction').textContent=`✓ ${q.city.name} · ${g.mode==='regione'?q.unit.region:q.unit.name}`;
    }else if(q && g && kind==='wrong'){
      const exhausted=g.attempts>=cfg.maxAttempts;
      $('mapInstruction').textContent=exhausted?`× ${q.city.name} · ${g.mode==='regione'?q.unit.region:q.unit.name}`:`Riprova: ${q.city.name}`;
    }
    el.querySelector('.feedback-icon').textContent=kind==='correct'?'✓':kind==='wrong'?'×':'↗';
  }
  function flashSelection(unit,kind){
    if(state.flashTimeout)clearTimeout(state.flashTimeout);
    for(const path of domUnit.values())path.classList.remove('pulse-correct','pulse-wrong');
    const g=state.game, all=g.mode==='regione'?geo.units.filter(u=>u.region===unit.region):[unit];
    for(const u of all)domUnit.get(u.id).classList.add(kind==='correct'?'pulse-correct':'pulse-wrong');
    state.flashTimeout=setTimeout(()=>{for(const u of all)domUnit.get(u.id).classList.remove('pulse-correct','pulse-wrong');},kind==='correct'?cfg.answerTransitionMs:cfg.wrongFlashMs);
  }
  function selectUnit(id){
    const g=state.game;
    if(!g||g.finished||g.locked)return;
    if(Date.now()>=g.deadline){finish('tempo');return;}
    const q=current(), chosen=byId.get(id);
    if(!q||!chosen)return;
    const correct=g.mode==='regione'?chosen.region===q.unit.region:chosen.id===q.unit.id;
    if(correct){
      g.correct++;
      g.score+=(cfg.pointsByAttempt[g.attempts] ?? 0);
      playSound(true);
      const label=g.mode==='regione'?q.unit.region:q.unit.name;
      feedback(`Esatto! ${q.city.name} è in ${label}.`,'correct');
      flashSelection(chosen,'correct');
      completeQuestion(true);
    }else{
      g.errors++;g.attempts++;
      playSound(false);flashSelection(chosen,'wrong');pips();refreshStats();
      const remaining=cfg.maxAttempts-g.attempts;
      if(remaining>0)feedback(`Non proprio! Riprova: ${remaining} ${remaining===1?'tentativo':'tentativi'} rimasti.`,'wrong');
      else{
        const answer=g.mode==='regione'?q.unit.region:q.unit.name;
        feedback(`La risposta era ${answer}.`,'wrong');
        completeQuestion(false);
      }
    }
  }
  function completeQuestion(won){
    const g=state.game,q=current();
    if(!g||g.finished||g.locked)return;
    g.locked=true;g.answered++;
    g.results.push({city:q.city.name,province:q.unit.name,region:q.unit.region,correct:won,errors:g.attempts});
    const path=domUnit.get(q.unit.id);
    path.classList.add(won?'solved-correct':'solved-wrong');
    addCity(q.city,won);
    refreshStats();
    $('questionPercentage').textContent=`${Math.round(100*g.answered/g.questions.length)}%`;
    $('progressFill').style.width=`${100*g.answered/g.questions.length}%`;
    if(g.answered>=g.questions.length){
      state.advanceTimeout=setTimeout(()=>finish('completata'),cfg.answerTransitionMs);
    }else{
      state.advanceTimeout=setTimeout(()=>{g.index++;showQuestion();},cfg.answerTransitionMs);
    }
  }
  const renderedLabels=[];
  function addCity(city,correct){
    const [x,y]=location(city.lon,city.lat);
    const g=createSVG('g',{'class':`city-mark ${correct?'correct-mark':'wrong-mark'} latest`});
    const outline=createSVG('circle',{'class':'city-halo',cx:x,cy:y,r:5.8});
    const dot=createSVG('circle',{'class':'city-dot',cx:x,cy:y,r:4.7});
    g.append(outline,dot);
    const text=createSVG('text',{});
    text.textContent=city.name;
    const labelWidth=Math.min(150,city.name.length*6.75+5);
    const candidates=[[10,-10,'start'],[10,20,'start'],[-10,-10,'end'],[-10,20,'end']];
    let found=candidates[0],best=Infinity;
    for(const option of candidates){
      const [dx,dy,anchor]=option;
      const sx=x+dx+(anchor==='end'?-labelWidth:0),sy=y+dy-11;
      const box={x:sx,y:sy,w:labelWidth,h:17};
      let cost=0;
      if(box.x<15||box.x+box.w>712)cost+=1e5;
      for(const old of renderedLabels){
        const overlapX=Math.max(0,Math.min(box.x+box.w,old.x+old.w)-Math.max(box.x,old.x));
        const overlapY=Math.max(0,Math.min(box.y+box.h,old.y+old.h)-Math.max(box.y,old.y));
        cost+=overlapX*overlapY;
      }
      if(cost<best){best=cost;found=option;}
    }
    text.setAttribute('x',x+found[0]);text.setAttribute('y',y+found[1]);text.setAttribute('text-anchor',found[2]);
    const bx=x+found[0]+(found[2]==='end'?-labelWidth:0);
    renderedLabels.push({x:bx,y:y+found[1]-11,w:labelWidth,h:17});
    g.append(text);$('cityLayer').appendChild(g);
    window.setTimeout(()=>g.classList.remove('latest'),1100);
  }
  function refreshStats(){
    const g=state.game;if(!g)return;
    $('correctStat').textContent=String(g.correct);
    $('errorStat').textContent=String(g.errors);
    $('scoreStat').textContent=g.score.toLocaleString('it-IT');
  }
  function tick(){
    const g=state.game;
    if(!g||g.finished)return;
    const remaining=Math.max(0,(g.deadline-Date.now())/1000);
    $('timerText').textContent=timeString(remaining);
    $('timerFill').style.width=`${100*remaining/g.duration}%`;
    $('timerCard').classList.toggle('urgent',remaining<=30);
    if(remaining<=0)finish('tempo');
  }
  function finish(reason){
    const g=state.game;
    if(!g||g.finished)return;
    clearScheduled();g.finished=true;g.locked=true;
    const finishedAt=new Date();
    const record={name:g.name,mode:g.mode,date:finishedAt.toISOString(),
      durationSeconds:g.duration,elapsedSeconds:Math.min(g.duration,Math.floor((Date.now()-g.startedAt)/1000)),
      requested:g.questions.length,asked:g.answered,correct:g.correct,errors:g.errors,
      score:g.score,reason,details:g.results};
    g.result=record;
    saveHistory(record);
    $('playPanel').hidden=true;$('resultPanel').hidden=false;
    $('resultReason').textContent=reason==='tempo'?'Il tempo è scaduto. Ecco il tuo risultato.':reason==='completata'?'Hai completato tutte le domande!':'Ecco il tuo risultato.';
    $('finalScore').innerHTML=`${g.score.toLocaleString('it-IT')}<span> PUNTI</span>`;
    $('resultCorrect').textContent=g.correct;
    $('resultErrors').textContent=g.errors;
    $('resultPlayed').textContent=`${g.answered} / ${g.questions.length}`;
    $('resultName').textContent=g.name;
    $('resultDate').textContent=finishedAt.toLocaleString('it-IT',{dateStyle:'medium',timeStyle:'short'});
    $('resultMode').textContent=g.mode==='regione'?'Regioni':'Province';
    $('resultTime').textContent=timeString(record.elapsedSeconds);
    $('mapInstruction').textContent='La tua mappa, alla fine della sfida';
    $('mapHint').textContent='Verde: risposta giusta · Rosso: risposta mancata';
    $('mapCounter').textContent='PARTITA TERMINATA';
  }
  function resetGame(){
    clearScheduled();state.game=null;renderedLabels.length=0;
    clearMap();
    $('resultPanel').hidden=true;$('playPanel').hidden=true;$('setupPanel').hidden=false;
    $('mapInstruction').textContent="Esplora i confini dell'Italia";
    $('mapHint').textContent='Ingrandisci per scegliere con precisione';
    $('mapCounter').textContent='ITALIA · 2026';
  }
  function loadHistory(){
    try{const a=JSON.parse(localStorage.getItem(cfg.resultsStorageKey)||'[]');return Array.isArray(a)?a:[];}
    catch(_){return [];}
  }
  function saveHistory(record){
    try{const history=loadHistory();history.unshift(record);localStorage.setItem(cfg.resultsStorageKey,JSON.stringify(history.slice(0,200)));}
    catch(_){/* Storage is optional */}
  }
  function paintHistory(){
    const rows=loadHistory();const host=$('historyContent');host.replaceChildren();
    $('exportHistory').disabled=rows.length===0;$('clearHistory').disabled=rows.length===0;
    if(!rows.length){const p=document.createElement('p');p.className='history-empty';p.textContent='Non ci sono ancora partite salvate.';host.appendChild(p);return;}
    const scroller=document.createElement('div');scroller.className='history-scroller';
    const table=document.createElement('table');table.className='history-table';
    table.innerHTML='<thead><tr><th>Studente</th><th>Data</th><th>Livello</th><th>Giuste</th><th>Errori</th><th>Punti</th></tr></thead>';
    const body=document.createElement('tbody');
    for(const row of rows){
      const tr=document.createElement('tr');
      for(const text of [row.name,new Date(row.date).toLocaleString('it-IT'),row.mode==='regione'?'Regioni':'Province',row.correct,row.errors,row.score]){
        const td=document.createElement('td');td.textContent=String(text);tr.appendChild(td);
      }
      body.appendChild(tr);
    }
    table.appendChild(body);scroller.appendChild(table);host.appendChild(scroller);
  }
  function showHistory(){paintHistory();$('historyDialog').showModal();}
  function fileSafe(s){return s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/gi,'-').replace(/^-|-$/g,'').toLowerCase()||'studente';}
  function exportCSV(records,filename){
    if(!records.length)return;
    const cols=['Studente','Data e ora','Livello','Durata prevista (s)','Tempo impiegato (s)','Domande previste','Domande svolte','Risposte giuste','Errori','Punti','Conclusione'];
    const esc=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
    const lines=[cols.map(esc).join(';')];
    for(const r of records){
      const values=[r.name,new Date(r.date).toLocaleString('it-IT'),r.mode==='regione'?'Regioni':'Province',r.durationSeconds,r.elapsedSeconds,r.requested,r.asked,r.correct,r.errors,r.score,r.reason];
      lines.push(values.map(esc).join(';'));
    }
    const blob=new Blob(['\uFEFF'+lines.join('\r\n')+'\r\n'],{type:'text/csv;charset=utf-8;'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  makeMap();fillSettings();
})();
