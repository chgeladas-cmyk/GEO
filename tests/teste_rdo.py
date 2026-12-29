# Etapa 4A. Na raiz do projeto: python3 tests/teste_rdo.py (requer playwright + chromium)
import functools, http.server, pathlib, socketserver, threading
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

# Bibliotecas externas bloqueadas; só a classe "hidden" é reposta.
STUB = "document.addEventListener('DOMContentLoaded',()=>document.head.insertAdjacentHTML('beforeend','<style>.hidden{display:none}</style>'))"

with sync_playwright() as p:
    b = p.chromium.launch()
    c = b.new_context(service_workers="block", viewport={"width": 390, "height": 800})
    c.route(lambda u: not u.startswith(B), lambda r: r.abort())
    c.add_init_script(STUB)
    g = c.new_page()
    erros, avisos = [], []
    g.on("pageerror", lambda e: erros.append(str(e)))
    g.on("dialog", lambda d: (avisos.append(d.message), d.accept()))
    g.goto(B + "login.html")
    g.fill("#username", "tecnico"); g.fill("#password", "1234"); g.click("#login-button")
    g.wait_for_selector("#activity-0"); g.click("#claim-account-skip")
    arquivo = lambda: (g.wait_for_timeout(300), g.evaluate("async () => (await import('./storage.js')).listarArquivados()"))[1]

    g.click("[data-action=new-rdo]")
    checar("RDO vazio não é arquivado", len(arquivo()) == 0)

    g.fill("#field-endereco", "Rua Um"); g.check("#activity-0"); g.fill("#detail-activity-0", "3 postes")
    g.check("#material-0"); g.fill("#qty-material-0", "7")
    g.click("[data-action=new-rdo]")
    a = arquivo()
    checar("RDO arquivado com identificador", len(a) == 1 and bool(a[0]["uid"]))
    checar("tela nova limpa", g.input_value("#field-endereco") == "" and not g.is_checked("#activity-0"))

    g.fill("#field-endereco", "Rua Dois"); g.check("#activity-1")
    g.click("[data-action=arquivo-abrir]"); g.click("#arquivo-lista button"); g.wait_for_timeout(500)
    checar("reabre com endereço, detalhe e quantidade",
           [g.input_value("#field-endereco"), g.input_value("#detail-activity-0"), g.input_value("#qty-material-0")] == ["Rua Um", "3 postes", "7"])
    checar("RDO que estava na tela foi guardado", len(arquivo()) == 2)

    g.fill("#qty-material-0", "8"); g.click("[data-action=new-rdo]")
    um = [r for r in arquivo() if r["uid"] == a[0]["uid"]]
    checar("sem duplicar, com versão anterior", len(um) == 1 and um[0]["versoes"][0]["checkedMaterials"][0]["qty"] == "7")

    g.reload(); g.wait_for_selector("#activity-0"); g.click("#claim-account-skip")
    checar("arquivo sobrevive ao recarregar", len(arquivo()) == 2)

    g.evaluate("() => { window.__set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('cheio'); }; }")
    g.fill("#field-endereco", "Rua Três")
    checar("falha de gravação mostra aviso", g.locator("#aviso-gravacao").count() == 1)
    g.evaluate("() => { window.__put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = () => { throw new Error('cheio'); }; }")
    avisos.clear(); g.click("[data-action=new-rdo]"); g.wait_for_timeout(300)
    checar("sem arquivar, nada é apagado", g.input_value("#field-endereco") == "Rua Três" and any("Nada foi apagado" in m for m in avisos))
    g.evaluate("() => { Storage.prototype.setItem = window.__set; IDBObjectStore.prototype.put = window.__put; }"); g.fill("#field-endereco", "Rua Quatro")
    checar("aviso some quando volta a gravar", g.locator("#aviso-gravacao").count() == 0)
    checar("sem erros de JavaScript", not erros)
    b.close()
srv.shutdown()
print("FALHAS:", falhas if falhas else "nenhuma")
