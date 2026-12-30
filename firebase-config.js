// Projeto Firebase do GeoMine. Esta configuração não é segredo: a proteção vem do login e das regras.
export const CONFIG = {
  apiKey: "AIzaSyD_fQ8pjE-4dbe7_-BiGFPirWFfZDuGb08",
  authDomain: "geo-book-62b82.firebaseapp.com",
  projectId: "geo-book-62b82",
  storageBucket: "geo-book-62b82.firebasestorage.app",
  messagingSenderId: "1093496276766",
  appId: "1:1093496276766:web:1b54ae2d32ccaa5f67ab0f"
};

// Mude para true (e suba CACHE_VERSION no sw.js) só depois de testar e cadastrar a equipe.
const SERVIDOR_ATIVO = false;

// Antes disso, um aparelho pode testar abrindo login.html?servidor=1 (volta com ?servidor=0).
export function modoServidor() {
  const pedido = new URLSearchParams(globalThis.location?.search || "").get("servidor");
  if (pedido === "1") localStorage.setItem("geo_servidor_teste", "1");
  if (pedido === "0") localStorage.removeItem("geo_servidor_teste");
  return SERVIDOR_ATIVO || localStorage.getItem("geo_servidor_teste") === "1";
}
