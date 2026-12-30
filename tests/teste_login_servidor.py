# Etapa 5, com um Firebase SIMULADO: testa o app, não testa o Firebase real nem firestore.rules.
# Na raiz do projeto: python3 tests/teste_login_servidor.py (requer playwright + chromium)
import functools, http.server, json, pathlib, socketserver, threading
from playwright.sync_api import sync_playwright

class Silencioso(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

raiz = pathlib.Path(__file__).resolve().parent.parent
srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), functools.partial(Silencioso, directory=str(raiz)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
B = f"http://127.0.0.1:{srv.server_address[1]}/"
falhas = []

def checar(nome, ok):
    print(("OK    " if ok else "FALHA ") + nome, flush=True)
    if not ok: falhas.append(nome)

BASE = "const ler=(k,p)=>JSON.parse(localStorage.getItem(k))??p, gravar=(k,v)=>localStorage.setItem(k,JSON.stringify(v));\nconst cair=()=>{ if(localStorage.getItem('fake_offline')) throw Object.assign(new Error('off'),{code:'unavailable'}); };\n"
FAKE = {
"app": "export const initializeApp=(c,n='principal')=>({n}); export const deleteApp=async()=>{};",
"auth": BASE + """
const chave=a=>'fake_atual_'+a.n;
export const getAuth=app=>({n:app.n, authStateReady:async()=>{}, get currentUser(){ return ler('fake_atual_'+app.n,null); }});
export const initializeAuth=app=>getAuth(app); export const inMemoryPersistence={};
export async function signInWithEmailAndPassword(a,email,s){ cair(); const c=ler('fake_contas',{})[email]; if(!c||c.senha!==s) throw Object.assign(new Error('x'),{code:'auth/invalid-credential'}); gravar(chave(a),{uid:c.uid}); return {user:{uid:c.uid}}; }
export async function createUserWithEmailAndPassword(a,email,s){ const t=ler('fake_contas',{}); if(t[email]) throw Object.assign(new Error('x'),{code:'auth/email-already-in-use'}); const uid='u'+Date.now(); t[email]={uid,senha:s}; gravar('fake_contas',t); gravar(chave(a),{uid}); return {user:{uid,email}}; }
export async function deleteUser(u){ const t=ler('fake_contas',{}); delete t[u.email]; gravar('fake_contas',t); }
export async function signOut(a){ localStorage.removeItem(chave(a)); }
export async function sendPasswordResetEmail(a,email){ gravar('fake_emails',[...ler('fake_emails',[]),email]); }
""",
"firestore": BASE + """
export const getFirestore=()=>({}); export const doc=(db,c,id)=>({id}); export const collection=()=>({});
export async function getDocFromServer(r){ cair(); const d=ler('fake_docs',{})[r.id]; return {exists:()=>!!d, data:()=>d}; }
export async function getDocs(){ cair(); return {docs:Object.entries(ler('fake_docs',{})).map(([id,d])=>({id,data:()=>d}))}; }
export async function setDoc(r,v){ cair(); if(localStorage.getItem('fake_recusa')) throw Object.assign(new Error('x'),{code:'permission-denied'}); const t=ler('fake_docs',{}); t[r.id]=v; gravar('fake_docs',t); }
"""}
SEMENTE = {"fake_contas": {"chefe@x.com": {"uid": "adm", "senha": "segredo1"}},
           "fake_docs": {"adm": {"nome": "Chefe", "email": "chefe@x.com", "perfil": "ADMIN", "ativo": True}}}

with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(service_workers="block")
    def rota(r):
        for nome, js in FAKE.items():
            if r.request.url.endswith(f"firebase-{nome}.js"):
                return r.fulfill(body=js, content_type="text/javascript", headers={"Access-Control-Allow-Origin": "*"})
        r.abort()
    c.route(lambda u: not u.startswith(B), rota)
    g = c.new_page(); erros = []
    g.on("pageerror", lambda e: erros.append(str(e))); g.on("dialog", lambda d: d.accept())
    ls = lambda k: g.evaluate("k => JSON.parse(localStorage.getItem(k))", k)
    por = lambda k, v: g.evaluate("([k, v]) => localStorage.setItem(k, JSON.stringify(v))", [k, v])
    def entrar(email, senha):
        g.goto(B + "login.html"); g.fill("#username", email); g.fill("#password", senha); g.click("#login-button")

    g.goto(B + "login.html")
    checar("padrão continua sendo o login local", g.get_attribute("#username", "type") == "text")
    for k, v in SEMENTE.items(): por(k, v)
    g.goto(B + "login.html?servidor=1")
    checar("modo de teste pede e-mail", g.get_attribute("#username", "type") == "email")
    entrar("chefe@x.com", "errada"); g.wait_for_selector("#login-error:not(.hidden)", state="attached"); g.wait_for_timeout(300)
    checar("senha errada recusada", "inválidos" in g.text_content("#login-error"))
    entrar("chefe@x.com", "segredo1"); g.wait_for_url("**/index.html")
    checar("ADMIN entra", ls("geo_sessao_servidor_v1")["profile"] == "ADMIN")

    g.goto(B + "usuarios.html"); g.wait_for_selector("#users-body tr")
    g.click("#new-user"); g.fill("#f-username", "tec@x.com"); g.fill("#f-name", "Tec"); g.click("#user-form button:not(#cancel)"); g.wait_for_timeout(800)
    docs = ls("fake_docs")
    checar("técnico criado com perfil no servidor", any(d["email"] == "tec@x.com" and d["perfil"] == "TECNICO" for d in docs.values()))
    checar("e-mail de senha enviado", ls("fake_emails") == ["tec@x.com"])
    checar("cadastro não troca a sessão do ADMIN", ls("fake_atual_principal")["uid"] == "adm")

    por("fake_recusa", 1)
    g.click("#new-user"); g.fill("#f-username", "outro@x.com"); g.fill("#f-name", "Outro"); g.click("#user-form button:not(#cancel)"); g.wait_for_timeout(800)
    checar("perfil recusado não deixa conta órfã", "outro@x.com" not in ls("fake_contas"))
    g.evaluate("localStorage.removeItem('fake_recusa')")

    contas = ls("fake_contas"); contas["tec@x.com"]["senha"] = "senha123"; por("fake_contas", contas)
    uid = contas["tec@x.com"]["uid"]
    g.goto(B + "index.html"); g.wait_for_selector("#activity-0"); g.click("[data-action=logout]"); g.wait_for_url("**/login.html")
    entrar("tec@x.com", "senha123"); g.wait_for_url("**/index.html")

    forjada = ls("geo_sessao_servidor_v1"); forjada.update(profile="ADMIN", permissions=["atividades", "usuarios", "configuracoes"]); por("geo_sessao_servidor_v1", forjada)
    g.reload(); g.wait_for_timeout(1200)
    checar("perfil forjado é corrigido pelo servidor", ls("geo_sessao_servidor_v1")["profile"] == "TECNICO")

    por("fake_offline", 1); g.reload(); g.wait_for_timeout(1000)
    checar("sem conexão a sessão continua", g.url.endswith("index.html") and ls("geo_sessao_servidor_v1") is not None)
    g.evaluate("localStorage.removeItem('fake_offline')")

    docs = ls("fake_docs"); docs[uid]["ativo"] = False; por("fake_docs", docs)
    g.reload(); g.wait_for_url("**/login.html", timeout=5000)
    checar("bloqueado é desconectado", ls("geo_sessao_servidor_v1") is None)

    por("geo_sessao_servidor_v1", {"id": "adm", "profile": "ADMIN", "permissions": ["usuarios"], "name": "falso"})
    g.evaluate("u => setTimeout(() => location.href = u)", B + "index.html"); g.wait_for_timeout(2500)
    checar("sessão inventada sem login é recusada", g.url.endswith("login.html") and ls("geo_sessao_servidor_v1") is None)
    g.goto(B + "login.html?servidor=0")
    checar("volta ao login local", g.get_attribute("#username", "type") == "text")
    checar("sem erros de JavaScript", not erros)
    b.close()
srv.shutdown()
print("FALHAS:", falhas if falhas else "nenhuma")
