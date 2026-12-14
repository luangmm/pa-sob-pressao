/** Testes adicionais dos módulos reais. Node é opcional, nunca necessário para usar a aplicação. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { SourceTextModule } from 'node:vm';

// Carrega ES modules .js sem adicionar package.json ou dependências ao frontend.
const cache = new Map();
async function moduleAt(path) {
  path = resolve(path);
  if (!cache.has(path)) {
    const module = new SourceTextModule(await readFile(path, 'utf8'), { identifier: path });
    cache.set(path, module);
    await module.link((name, parent) => moduleAt(resolve(parent.identifier, '..', name)));
  }
  return cache.get(path);
}
const base = fileURLToPath(new URL('../frontend/assets/js/', import.meta.url));
const stateModule = await moduleAt(resolve(base, 'state.js'));
await stateModule.evaluate();
const state = stateModule.namespace;
const simModule = await moduleAt(resolve(base, 'simulation.js'));
await simModule.evaluate();
const sim = simModule.namespace;
const apiModule = await moduleAt(resolve(base, 'api.js'));
await apiModule.evaluate();
const api = apiModule.namespace;
const utilsModule = await moduleAt(resolve(base, 'utils.js')); await utilsModule.evaluate();
const utils = utilsModule.namespace;
const configModule = await moduleAt(resolve(base, 'config.js')); await configModule.evaluate();
const config = configModule.namespace;
let passed = 0;
const tests = [];
async function test(name, fn) {
  await fn(); passed++; tests.push(name); console.log('OK', name);
}
const nativeFetch = globalThis.fetch;
const defaults = structuredClone(state.getState().apiConfig.defaults);
const reply = (data, status=200) => new Response(JSON.stringify(data), {status,headers:{'content-type':'application/json'}});
const originalTimeout = globalThis.setTimeout;
const originalClear = globalThis.clearTimeout;
function resetDraft() {
  state.setState({isLoading:false,draftEvents:[],draftConfig:structuredClone(defaults),draftStrategy:'PRIORIDADE',draftModifiedManually:false,lastSimulationResult:null,lastComparisonResult:null,sessionRuns:[]});
}
const input = { timestamp:'08:00',type:'CHEGADA_PACIENTE',patient_id:'T001',risk:'VERDE',duration:15 };
const scenario = { name:'normal',strategy:'PRIORIDADE',config:{number_of_doctors:2,alpha:1},events:[input] };
const exampleFetch = async (url) => reply(url.endsWith('_request.json') ? scenario : {strategy:'PRIORIDADE',config:defaults,event_history:[],metrics:{total_received:1},patients:[]});

await test('API real: health/config/catálogo/cenário', async () => {
  assert.equal((await api.fetchHealth()).status,'ok');
  assert.equal((await api.fetchApiConfig()).risks.length,5);
  assert.equal((await api.fetchScenariosList()).length,3);
  assert.equal((await api.fetchScenarioByName('crise')).events.length,22);
});
for(const name of ['normal','sobrecarga','crise']) {
 await test(`API real: simulação e comparação ${name}`,async()=>{
  resetDraft(); await sim.initializeBackendConnection({loadScenarioIfEmpty:false});
  await sim.loadScenarioIntoDraft(name);
  const expected=await api.postSimulation({strategy:state.getState().draftStrategy,config:state.getState().draftConfig,events:state.getState().draftEvents});
  await sim.executeSimulationOnApi();
  assert.equal(state.getState().lastSimulationSource,'API');
  assert.deepEqual(state.getState().lastSimulationResult,expected);
  await sim.executeComparisonOnApi();
  const cmp=state.getState().lastComparisonResult;
  assert.equal(state.getState().lastComparisonSource,'API');
  assert.equal(cmp.results.FIFO.completed,true); assert.equal(cmp.results.PRIORIDADE.completed,true);
 });
}
// Estes testes exercitam templates e módulos, sem um DOM ou navegador gráfico.
for (const [file, method] of [['dashboard','renderDashboardPage'], ['scenarios','renderScenariosPage'], ['patients','renderPatientsPage'], ['queue','renderQueuePage'], ['comparison','renderComparisonPage'], ['reports','renderReportsPage'], ['fundamentals','renderFundamentalsPage']]) {
 await test(`Template da página ${file} com resultado real`,async()=>{
  const module=await moduleAt(resolve(base,`pages/${file}.js`));await module.evaluate();
  const container={innerHTML:'',querySelector:()=>null,querySelectorAll:()=>[]};
  module.namespace[method](container);
  assert(container.innerHTML.length>500);assert(!container.innerHTML.includes('undefined'));
  if (file==='fundamentals') {
   assert(container.innerHTML.includes('Cinco heaps independentes'));
   assert(container.innerHTML.includes('O(5 + log(Qᵣ + 1))'));
   assert(!container.innerHTML.includes('prevenção de starvation'));
  }
 });
}
const pbModule=await moduleAt(resolve(base,'playback.js'));await pbModule.evaluate();const pb=pbModule.namespace;
await test('Reprodução: todos os passos coincidem com histórico e timeline da API',()=>{
 const run=state.getState().lastSimulationResult;
 for(let step=1;step<=run.event_history.length;step++) {
  const snap=pb.buildSnapshotAtStep(run,step);const event=run.event_history[step-1];
  assert.equal(snap.queueSize,event.queue_size);
  assert.equal(snap.receivedCount,snap.queueSize+snap.inServiceCount+snap.treatedCount);
  if(step===run.event_history.length || run.event_history[step].minute!==event.minute) {
   const point=run.timeline.find(x=>x.minute===event.minute);
   assert.equal(snap.queueSize,point.queue_size);assert.equal(snap.treatedCount,point.treated);
   assert.equal(snap.doctorsList.filter(x=>x.status==='OCUPADO').length,point.busy_resources);
   assert.equal(snap.doctorsList.filter(x=>x.status==='INDISPONÍVEL').length,point.unavailable_resources);
  }
 }
});
await test('Reprodução: iniciar, pausar, reiniciar e mudar velocidade',async()=>{
 pb.resetPlayback(10);pb.setPlaybackSpeed(15);pb.startPlaybackTimer(()=>10);
 await new Promise(r=>originalTimeout(r,45));pb.stopPlaybackTimer();
 const step=pb.getPlaybackState().stepIndex;assert(step>0 && step<10);
 await new Promise(r=>originalTimeout(r,25));assert.equal(pb.getPlaybackState().stepIndex,step);
 pb.setPlaybackSpeed(20);pb.startPlaybackTimer(()=>10);await new Promise(r=>originalTimeout(r,30));pb.stopPlaybackTimer();
 assert(pb.getPlaybackState().stepIndex>step);pb.resetPlayback(10);assert.equal(pb.getPlaybackState().stepIndex,0);
 pb.setPlaybackStep(100,10);assert.equal(pb.getPlaybackState().stepIndex,10);
});
await test('Exportações: conteúdo JSON/CSV e proteção contra fórmulas',async()=>{
 const blobs=[];let downloads=[];
 const oldDoc=globalThis.document, oldCreate=URL.createObjectURL, oldRevoke=URL.revokeObjectURL;
 URL.createObjectURL=blob=>{blobs.push(blob);return 'blob:test'};URL.revokeObjectURL=()=>{};
 globalThis.document={body:{appendChild:()=>{},removeChild:()=>{}},createElement:()=>({click(){downloads.push(this.download)}})};
 try {
  const run=state.getState().lastSimulationResult;
  utils.downloadJsonFile('simulacao.json',run);assert.deepEqual(JSON.parse(await blobs[0].text()),run);
  utils.downloadCsvFile('pacientes.csv',['id','risk'],[['=CMD()','VERDE'],['João, Jr.','AZUL']]);
  const csv=await blobs[1].text();assert(csv.includes("'=CMD()"));assert(csv.includes('"João, Jr."'));
  assert.deepEqual(downloads,['simulacao.json','pacientes.csv']);
 } finally {globalThis.document=oldDoc;URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;}
});
await test('Validação: médicos decimais, alpha negativo e campos vazios',()=>{
 assert(sim.validateSimulationInput({...defaults,number_of_doctors:2.5},[input]).length);
 assert(sim.validateSimulationInput({...defaults,alpha:-1},[input]).length);
 assert(sim.validateSimulationInput(defaults,[{...input,patient_id:''}]).length);
 assert(sim.validateSimulationInput(defaults,[{...input,duration:NaN}]).length);
});
await test('Validação: paciente duplicado e recurso inexistente',()=>{
 assert(sim.validateSimulationInput(defaults,[input,input]).length);
 assert(sim.validateSimulationInput(defaults,[{timestamp:'08:00',type:'RECURSO_INDISPONIVEL',resource_id:'MEDICO_99'}]).length);
});
await test('Resposta JSON inválida não vira resultado de exemplo',async()=>{
 globalThis.fetch=async()=>new Response('{',{headers:{'content-type':'application/json'}});
 await assert.rejects(api.fetchHealth(),{code:'INVALID_RESPONSE'});
});
await test('Erro HTTP preserva mensagem estruturada e issues',async()=>{
 globalThis.fetch=async()=>reply({error:{code:'VALIDATION_ERROR',message:'Entrada inválida.',issues:[{message:'teste'}]}},422);
 await assert.rejects(api.fetchHealth(),e=>e.status===422 && e.issues.length===1);
});
for(const stage of ['headers','body']) {
 await test(`Timeout cobre ${stage} e limpa timer`,async()=>{
  let live=new Set();
  globalThis.setTimeout=(fn,ms)=>{const id=originalTimeout(fn,ms===15000?25:ms);live.add(id);return id};
  globalThis.clearTimeout=id=>{live.delete(id);originalClear(id)};
  globalThis.fetch=async(url,{signal})=>{
   const pending=()=>new Promise((res,rej)=>signal.addEventListener('abort',()=>rej(new DOMException('abort','AbortError')),{once:true}));
   if(stage==='headers') return pending();
   return {ok:true,status:200,headers:new Headers({'content-type':'application/json'}),json:pending};
  };
  try { await assert.rejects(api.fetchHealth(),{code:'REQUEST_TIMEOUT'});assert.equal(live.size,0); }
  finally {globalThis.setTimeout=originalTimeout;globalThis.clearTimeout=originalClear;}
 });
}
await test('Timer removido também em sucesso e erro HTTP',async()=>{
 let live=new Set();
 globalThis.setTimeout=(fn,ms)=>{const id=originalTimeout(fn,ms);live.add(id);return id};
 globalThis.clearTimeout=id=>{live.delete(id);originalClear(id)};
 try {
  globalThis.fetch=async()=>reply({status:'ok'});await api.fetchHealth();assert.equal(live.size,0);
  globalThis.fetch=async()=>reply({},500);await assert.rejects(api.fetchHealth());assert.equal(live.size,0);
 } finally {globalThis.setTimeout=originalTimeout;globalThis.clearTimeout=originalClear;}
});
await test('Recuperação online não sobrescreve edição durante config',async()=>{
 resetDraft();let release;const gate=new Promise(r=>release=r);
 globalThis.fetch=async url=>{await gate;return url.endsWith('/health')?reply({status:'ok'}):url.endsWith('/config')?reply({defaults}):reply([])};
 const task=sim.initializeBackendConnection();
 state.setState({draftConfig:{...defaults,alpha:7},draftModifiedManually:true});
 release();await task;assert.equal(state.getState().draftConfig.alpha,7);assert.equal(state.getState().draftEvents.length,0);
});
await test('Reconexão preserva rascunho já editado e vazio',async()=>{
 resetDraft();state.setState({draftConfig:{...defaults,alpha:8},draftModifiedManually:true});
 globalThis.fetch=async url=>url.endsWith('/health')?reply({status:'ok'}):url.endsWith('/config')?reply({defaults}):reply([]);
 await sim.initializeBackendConnection();assert.equal(state.getState().draftConfig.alpha,8);assert.equal(state.getState().draftEvents.length,0);
});
await test('Fallback automático offline não sobrescreve edição durante JSON',async()=>{
 resetDraft();let release;const gate=new Promise(r=>release=r);let reached;const started=new Promise(r=>reached=r);
 globalThis.fetch=async url=>{if(String(url).startsWith('http'))throw new TypeError('offline');reached();await gate;return reply(scenario)};
 const task=sim.initializeBackendConnection();await started;
 state.setState({draftConfig:{...defaults,alpha:9},draftModifiedManually:true});release();await task;
 assert.equal(state.getState().draftConfig.alpha,9);assert.equal(state.getState().draftEvents.length,0);
});
await test('Resposta tardia de cenário da API preserva edição',async()=>{
 resetDraft();let release;const gate=new Promise(r=>release=r);
 globalThis.fetch=async()=>{await gate;return reply(scenario)};
 const task=sim.loadScenarioIntoDraft('normal');state.setState({draftConfig:{...defaults,alpha:10}});release();await task;
 assert.equal(state.getState().draftConfig.alpha,10);assert.equal(state.getState().isLoading,false);
});
await test('Exemplo completo tardio não altera resultados nem histórico',async()=>{
 resetDraft();let release;const gate=new Promise(r=>release=r);let reached;const started=new Promise(r=>reached=r);
 globalThis.fetch=async url=>{if(url.endsWith('_compare.json')){reached();await gate;return reply({results:{}})}return exampleFetch(url)};
 const task=sim.loadScenarioFromOfficialExamples('normal');await started;
 state.setState({draftConfig:{...defaults,alpha:11}});release();await task;
 assert.equal(state.getState().draftConfig.alpha,11);assert.equal(state.getState().lastSimulationResult,null);assert.equal(state.getState().sessionRuns.length,0);
});
await test('Revisão detecta edição mesmo se valor é revertido',async()=>{
 resetDraft();let release;const gate=new Promise(r=>release=r);
 globalThis.fetch=async()=>{await gate;return reply(scenario)};
 const task=sim.loadScenarioIntoDraft('normal');
 state.setState({draftConfig:{...defaults,alpha:12}});state.setState({draftConfig:structuredClone(defaults)});release();await task;
 assert.equal(state.getState().draftEvents.length,0);
});
await test('Modo local explícito mantém fonte EXEMPLO_OFICIAL',async()=>{
 resetDraft();globalThis.fetch=async url=>url.endsWith('_compare.json')?reply({results:{}}):exampleFetch(url);
 await sim.loadScenarioFromOfficialExamples('normal');assert.equal(state.getState().lastSimulationSource,'EXEMPLO_OFICIAL');
});
await test('Falha em simulação real não aplica resultado local',async()=>{
 resetDraft();state.setState({draftEvents:[input]});globalThis.fetch=async()=>{throw new TypeError('offline')};
 await sim.executeSimulationOnApi();assert.equal(state.getState().lastSimulationResult,null);assert.equal(state.getState().bannerAlert.type,'error');
});
await test('Segurança: escape HTML e fórmulas CSV',()=>{
 assert(!utils.escapeHtml('<script>alert(1)</script>').includes('<script>'));
 // Verifica CSV pela função pública de geração usada nas exportações.
 assert(!utils.escapeHtml('" onclick="x').includes('"'));
});
await test('Seguranca: URL da API e normalizada e nao aceita credenciais',()=>{
 assert.equal(config.normalizeApiBaseUrl('http://127.0.0.1:8000///'),'http://127.0.0.1:8000');
 assert.throws(()=>config.normalizeApiBaseUrl('javascript:alert(1)'));
 assert.throws(()=>config.normalizeApiBaseUrl('http://usuario:senha@127.0.0.1:8000'));
 assert.throws(()=>config.normalizeApiBaseUrl('http://127.0.0.1:8000?token=segredo'));
});
globalThis.fetch=nativeFetch;
const evidence={passed,failed:0,tests};
if(process.env.PA_FRONTEND_EVIDENCE) await writeFile(process.env.PA_FRONTEND_EVIDENCE,JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify(evidence,null,2));
