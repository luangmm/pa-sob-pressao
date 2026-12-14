"""Verifica instalação, HTTP real, cenários, 5.000 pacientes e encerramento.
Executar a partir de qualquer diretório: python tests/validar_integracao.py
Não requer Node; --frontend-modules inclui verificações adicionais com Node opcional.
"""
from __future__ import annotations
import argparse
from contextlib import contextmanager
import gzip
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
API = 'http://127.0.0.1:8000'
FRONT = 'http://127.0.0.1:5173'


def request(path, body=None, method=None, headers=None, *, frontend=False):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request((FRONT if frontend else API) + path, data=data,
        method=method, headers={'Content-Type': 'application/json', **(headers or {})})
    try:
        response = urllib.request.urlopen(req, timeout=30)
    except urllib.error.HTTPError as exc:
        response = exc
    with response:
        raw = response.read()
        if response.headers.get('Content-Encoding') == 'gzip':
            raw = gzip.decompress(raw)
        content = json.loads(raw) if 'application/json' in response.headers.get('Content-Type', '') else raw
        return response.status, content, dict(response.headers)


class HTMLFiles(HTMLParser):
    def __init__(self):
        super().__init__(); self.refs = []; self.ids = []
    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if 'id' in attrs: self.ids.append(attrs['id'])
        for key in ('src','href'):
            if attrs.get(key,'').startswith('./'): self.refs.append(attrs[key])


def port_is_free(port):
    with socket.socket() as sock:
        if sys.platform != "win32": sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
        try: sock.bind(('127.0.0.1',port)); return True
        except OSError: return False


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--frontend-modules',action='store_true')
    parser.add_argument('--saida',type=Path,help='JSON opcional de evidências')
    args=parser.parse_args()
    tests=[]; evidence={'checks':tests,'scenario_results':[],'performance':[]}
    def check(name, fn):
        result=fn(); tests.append({'name':name,'passed':True}); print('OK',name,flush=True); return result
    def static():
        for file in ROOT.rglob('*.json'): json.loads(file.read_text(encoding='utf-8'))
        doc=HTMLFiles();doc.feed((ROOT/'frontend/index.html').read_text(encoding='utf-8'))
        assert len(doc.ids)==len(set(doc.ids))
        for ref in doc.refs: assert (ROOT/'frontend'/ref).is_file(),ref
        for file in (ROOT/'frontend/assets/js').rglob('*.js'):
            for name in re.findall(r"(?:from\s+|import\s*)['\"]([^'\"]+)['\"]",file.read_text(encoding='utf-8')):
                assert (file.parent/name).is_file(),(file,name)
        assert (ROOT/'frontend/assets/examples/normal_response.json').read_bytes()==(ROOT/'backend/docs/examples/normal_response.json').read_bytes()
        for file in (ROOT/'frontend/assets/css').glob('*.css'):
            # Verificação de balanceamento, não é um validador CSS normativo.
            text=re.sub(r'/\*.*?\*/','',file.read_text(encoding='utf-8'),flags=re.S)
            text=re.sub(r'''"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*' ''','',text,flags=re.X)
            assert text.count('{')==text.count('}'),file
        if shutil.which('node'):
            for file in (ROOT/'frontend/assets/js').rglob('*.js'):
                subprocess.run(['node','--input-type=module','--check'],input=file.read_bytes(),check=True,capture_output=True)
    check('Arquivos HTML/JSON/imports/CSS balanceado e sintaxe JS quando Node disponível',static)
    for port in [8000,5173]:
        if not port_is_free(port): raise SystemExit(f'Encerre outros servidores na porta {port} antes dos testes.')
    with tempfile.TemporaryFile(mode='w+b') as log:
        process=subprocess.Popen([sys.executable,str(ROOT/'iniciar.py'),'--sem-navegador'],cwd=tempfile.gettempdir(),stdout=log,stderr=log,
                                 creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if sys.platform=='win32' else 0)
        try:
            deadline=time.monotonic()+25
            while True:
                try:
                    assert request('/health')[1]['status']=='ok'
                    assert request('/index.html',frontend=True)[0]==200
                    break
                except (OSError,AssertionError):
                    if process.poll() is not None or time.monotonic()>deadline:
                        log.seek(0);raise RuntimeError(log.read().decode(errors='replace'))
                    time.sleep(.1)
            check('Inicializador sobe os dois servidores partindo de outro diretório',lambda:None)
            def duplicate():
                result=subprocess.run([sys.executable,str(ROOT/'iniciar.py'),'--sem-navegador'],capture_output=True,text=True,timeout=15)
                assert result.returncode==1 and 'porta 8000' in result.stderr
                assert request('/health')[0]==200
            check('Porta 8000 ocupada: falha clara sem encerrar o servidor existente',duplicate)
            def endpoints():
                assert len(request('/api/v1/config')[1]['risks'])==5
                assert len(request('/api/v1/scenarios')[1])==3
                assert request('/api/v1/scenarios/inexistente')[0]==404
            check('Health, config, catálogo e cenário inexistente por HTTP real',endpoints)
            def cors():
                status,_,headers=request('/api/v1/simulations',method='OPTIONS',headers={'Origin':FRONT,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type'})
                assert status==200 and headers.get('access-control-allow-origin')==FRONT
                assert request('/health',headers={'Origin':'http://example.invalid'})[2].get('access-control-allow-origin') is None
            check('CORS: preflight da interface permitido e origem externa sem autorização',cors)
            for name,count in [('normal',6),('sobrecarga',12),('crise',20)]:
                scenario=request('/api/v1/scenarios/'+name)[1]
                runs={}
                for strategy in ['FIFO','PRIORIDADE']:
                    def run(strategy=strategy):
                        status,result,_=request('/api/v1/simulations',{k:scenario[k] for k in ['config','events']}|{'strategy':strategy})
                        assert status==200 and result['completed'] and not result['waiting_queue']
                        assert result['metrics']['total_received']==result['metrics']['total_treated']==count
                        assert all(r['status']=='DISPONÍVEL' for r in result['resources'])
                        runs[strategy]=result
                        evidence['scenario_results'].append({'scenario':name,'strategy':strategy,'metrics':result['metrics'],'final_timestamp':result['final_timestamp']})
                    check(f'Cenário {name} / {strategy}: simulação HTTP completa',run)
                def comparison():
                    status,result,headers=request('/api/v1/simulations/compare',{k:scenario[k] for k in ['config','events']},headers={'Accept-Encoding':'gzip'})
                    assert status==200 and result['results']==runs and headers.get('content-encoding')=='gzip'
                check(f'Cenário {name}: comparação consistente e resposta gzip',comparison)
            def invalid():
                event={'timestamp':'08:00','type':'CHEGADA_PACIENTE','patient_id':'X','risk':'VERDE','duration':10}
                for body in [ {'config':{'number_of_doctors':2.5},'events':[event]}, {'events':[event,event]}, {'events':[{**event,'patient_id':''}]} ]:
                    status,result,_=request('/api/v1/simulations',body)
                    assert status==422 and result['error']['code'] in ['VALIDATION_ERROR','SIMULATION_ERROR']
            check('HTTP rejeita médicos decimais, IDs vazios e pacientes duplicados',invalid)
            def customized():
                events=[{'timestamp':'08:00','type':'CHEGADA_PACIENTE','patient_id':f'CUSTOM{i}','risk':risk,'duration':10} for i,risk in enumerate(['VERDE','VERMELHO','AMARELO'])]
                events += [{'timestamp':'08:00','type':'RECURSO_INDISPONIVEL','resource_id':'MEDICO_01'}, {'timestamp':'08:20','type':'RECURSO_DISPONIVEL','resource_id':'MEDICO_01'}]
                status,result,_=request('/api/v1/simulations',{'strategy':'PRIORIDADE','config':{'number_of_doctors':3,'alpha':2.5},'events':events})
                assert status==200 and result['metrics']['total_treated']==3
                assert result['config']['alpha']==2.5 and len(result['resources'])==3
                assert all(e['minute']>=500 for e in result['event_history'] if e['type']=='INICIO_ATENDIMENTO' and e['resource_id']=='MEDICO_01')
            check('Cenário personalizado: pacientes simultâneos, médicos, alpha e bloqueio/liberação',customized)
            for strategy in ['FIFO','PRIORIDADE']:
                def performance(strategy=strategy):
                    risks=['VERMELHO','LARANJA','AMARELO','VERDE','AZUL']
                    events=[{'timestamp':'08:00','type':'CHEGADA_PACIENTE','patient_id':f'PERF{i:05}','risk':risks[i%5],'duration':1+i%20} for i in range(5000)]
                    start=time.perf_counter()
                    status,result,_=request('/api/v1/simulations',{'strategy':strategy,'config':{'number_of_doctors':10,'alpha':1},'events':events},headers={'Accept-Encoding':'gzip'})
                    elapsed=time.perf_counter()-start
                    assert status==200 and result['completed'] and result['metrics']['total_treated']==5000
                    assert len(result['event_history'])==15000 and len({p['id'] for p in result['patients']})==5000
                    evidence['performance'].append({'strategy':strategy,'patients':5000,'http_seconds':round(elapsed,6)})
                check(f'Desempenho HTTP: 5.000 pacientes em {strategy}',performance)
            if args.frontend_modules:
                if not shutil.which('node'): raise SystemExit('Node não encontrado. O uso da aplicação não depende de Node; remova --frontend-modules.')
                subprocess.run(['node','--experimental-vm-modules',str(ROOT/'tests/frontend_regression.mjs')],cwd=ROOT,check=True)
        finally:
            if process.poll() is None:
                process.send_signal(signal.CTRL_BREAK_EVENT if sys.platform=='win32' else signal.SIGINT)
                try: process.wait(timeout=12)
                except subprocess.TimeoutExpired: process.kill();process.wait();raise
            if process.returncode:
                log.seek(0);print(log.read().decode(errors='replace'))
        def shutdown():
            assert process.returncode==0
            for port in [8000,5173]: assert port_is_free(port),port
        check('Ctrl+C encerra ambos os servidores e libera as portas',shutdown)
    # Testar a segunda porta separadamente para não mascarar seu diagnóstico pela primeira.
    with socket.socket() as blocker:
        if sys.platform != 'win32': blocker.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
        blocker.bind(('127.0.0.1',5173));blocker.listen()
        def occupied_frontend():
            result=subprocess.run([sys.executable,str(ROOT/'iniciar.py'),'--sem-navegador'],capture_output=True,text=True,timeout=15)
            assert result.returncode==1 and 'porta 5173' in result.stderr
            assert port_is_free(8000)
        check('Porta 5173 ocupada: falha clara sem deixar backend iniciado',occupied_frontend)
    evidence['passed']=len(tests);evidence['failed']=0
    if args.saida:
        args.saida.parent.mkdir(parents=True,exist_ok=True)
        args.saida.write_text(json.dumps(evidence,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(f'{len(tests)} verificações de integração aprovadas.',flush=True)
    return 0

if __name__=='__main__':
    raise SystemExit(main())
