// Painel admin > aba "Progresso".
// Visão geral do andamento de todos os clientes e colaboradores, curso por curso: percentual, aulas concluídas sobre o total
// e última atividade. Usa os registros que a plataforma já grava na tabela "progresso" (nada novo é gravado aqui).
import { sb } from "../../config/supabase.js";
import { Store } from "../../nucleo/store.js";
import { barraProgresso, STATUS } from "../../nucleo/progresso.js";
import { esc, plural, normTexto, porOrdem } from "../../nucleo/helpers.js";
import { ICONE, estadoVazio } from "./ui.js";
import { COM_CURSOS, PAPEIS, iniciais, matiz, nomeCurso, resumoCurso, janelaProgresso } from "./usuarios.js";

const P = { corpo: null, linhas: [], termo: "", sistema: "", curso: "", status: "todos" };
const STATUS_FILTROS = { todos: "Todos", "nao-iniciado": "Não iniciado", andamento: "Em andamento", concluido: "Concluído" };

export async function desenharProgresso(corpo) {
  P.corpo = corpo;
  corpo.addEventListener("click", (e) => {
    const f = e.target.closest("[data-status]");
    if (f) { P.status = f.dataset.status; desenhar(); return; }
    const d = e.target.closest("[data-detalhe]");
    if (d) { const l = P.linhas.find(x => x.u.id === d.dataset.detalhe); if (l) janelaProgresso(l.u); }
  });
  corpo.addEventListener("input", (e) => {
    if (e.target.id === "prg-q") { P.termo = e.target.value; pintar(); }
    if (e.target.id === "prg-sis") { P.sistema = e.target.value; P.curso = ""; desenhar(); }
    if (e.target.id === "prg-curso") { P.curso = e.target.value; pintar(); }
  });
  corpo.innerHTML = `<div class="adm-carregando"><span></span><span></span><span></span></div>`;

  const [usr, prg] = await Promise.all([
    sb.rpc("portal_admin_listar_usuarios"),
    sb.from("progresso").select("*").range(0, 19999)
  ]);
  if (!P.corpo || !P.corpo.isConnected) return;
  if (usr.error || prg.error) {
    const erro = usr.error || prg.error;
    console.error(erro);
    corpo.innerHTML = estadoVazio(ICONE.alerta, "Não foi possível carregar o progresso",
      "Se acabou de instalar, rode o arquivo <b>banco/painel-cursos.sql</b> no Supabase e recarregue. " + esc(erro.message || ""));
    return;
  }

  const feitasPor = {}, ultimaPor = {};
  (prg.data || []).forEach(r => {
    if (r.concluida === false) return;   // linha só com a posição do vídeo não conta como aula concluída
    (feitasPor[r.user_id] = feitasPor[r.user_id] || {})[r.aula_id] = true;
  });
  (prg.data || []).forEach(r => {
    const t = Date.parse(r.atualizado_em) || 0;
    (ultimaPor[r.user_id] = ultimaPor[r.user_id] || {})[r.aula_id] = t;
  });

  // uma linha para cada curso liberado de cada pessoa
  P.linhas = [];
  (usr.data || []).filter(u => COM_CURSOS.includes(u.papel)).forEach(u => {
    const cursos = Array.isArray(u.cursos) ? u.cursos : [];
    const feitas = feitasPor[u.id] || {};
    cursos.forEach(a => {
      const curso = Store.achar("cursos", a.curso_id);
      if (!curso) return;
      const r = resumoCurso(curso.id, feitas);
      const ultima = Math.max(0, ...Store.aulasDoCurso(curso.id).map(x => (ultimaPor[u.id] || {})[x.id] || 0));
      P.linhas.push({ u: { ...u, cursos }, curso, r, ultima });
    });
  });
  desenhar();
}

const dataCurta = (ms) => ms ? new Date(ms).toLocaleDateString("pt-BR") : "—";

function desenhar() {
  const L = P.linhas;
  const concluidos = L.filter(l => l.r.status === "concluido").length;
  const media = L.length ? Math.round(L.reduce((n, l) => n + l.r.pct, 0) / L.length) : 0;
  const sistemas = Store.todos("categorias").slice().sort(porOrdem);
  const cursosDoFiltro = Store.todos("cursos").filter(c => !P.sistema || c.categoria_id === P.sistema).sort(porOrdem);

  P.corpo.innerHTML = `
    <div class="adm-stats">
      <div class="adm-stat"><span class="adm-stat-ico">${ICONE.usuarios}</span><div><strong>${new Set(L.map(l => l.u.id)).size}</strong><small>Pessoas com curso liberado</small></div></div>
      <div class="adm-stat"><span class="adm-stat-ico">${ICONE.curso}</span><div><strong>${L.length}</strong><small>Cursos liberados no total</small></div></div>
      <div class="adm-stat"><span class="adm-stat-ico">${ICONE.grafico}</span><div><strong>${media}%</strong><small>Conclusão média</small></div></div>
      <div class="adm-stat"><span class="adm-stat-ico">${ICONE.ativar}</span><div><strong>${concluidos}</strong><small>${concluidos === 1 ? "Curso concluído" : "Cursos concluídos"}</small></div></div>
    </div>
    <div class="adm-ferramentas">
      <label class="adm-busca">${ICONE.busca}<input type="search" id="prg-q" placeholder="Buscar pessoa ou curso" value="${esc(P.termo)}" autocomplete="off" aria-label="Buscar"></label>
      <label class="adm-filtro-curso"><span>Sistema</span>
        <select id="prg-sis" aria-label="Filtrar por sistema"><option value="">Todos</option>
          ${sistemas.map(s => `<option value="${esc(s.id)}"${P.sistema === s.id ? " selected" : ""}>${esc(s.nome)}</option>`).join("")}</select></label>
      <label class="adm-filtro-curso"><span>Curso</span>
        <select id="prg-curso" aria-label="Filtrar por curso"><option value="">Todos</option>
          ${cursosDoFiltro.map(c => `<option value="${esc(c.id)}"${P.curso === String(c.id) ? " selected" : ""}>${esc(c.titulo)}</option>`).join("")}</select></label>
      <div class="adm-filtros" role="group" aria-label="Situação">
        ${Object.keys(STATUS_FILTROS).map(k => `<button type="button" class="adm-chip${P.status === k ? " ativo" : ""}" data-status="${k}" aria-pressed="${P.status === k}">${STATUS_FILTROS[k]}<span>${k === "todos" ? L.length : L.filter(l => l.r.status === k).length}</span></button>`).join("")}
      </div>
    </div>
    <div class="adm-usuarios" id="prg-lista"></div>`;
  pintar();
}

function pintar() {
  const alvo = document.getElementById("prg-lista");
  if (!alvo) return;
  const t = normTexto(P.termo.trim());
  const lista = P.linhas
    .filter(l => P.status === "todos" || l.r.status === P.status)
    .filter(l => !P.curso || String(l.curso.id) === P.curso)
    .filter(l => !P.sistema || l.curso.categoria_id === P.sistema)
    .filter(l => !t || normTexto((l.u.nome || "") + " " + (l.u.email || "") + " " + l.curso.titulo).includes(t))
    .sort((a, b) => (a.u.nome || a.u.email || "").localeCompare(b.u.nome || b.u.email || "") || a.curso.titulo.localeCompare(b.curso.titulo));

  if (!lista.length) {
    alvo.innerHTML = P.linhas.length
      ? estadoVazio(ICONE.busca, "Nada encontrado", "Tente outro nome ou mude os filtros.")
      : estadoVazio(ICONE.grafico, "Nenhum curso liberado ainda", "Libere cursos para clientes e colaboradores nas abas <b>Usuários</b> ou <b>Cursos liberados</b> e o andamento aparece aqui.");
    return;
  }

  alvo.innerHTML = `
    <div class="adm-prgl adm-prgl-cab" aria-hidden="true"><span></span><span>Pessoa</span><span>Curso</span><span>Progresso</span><span>Aulas</span><span>Última atividade</span><span></span></div>
    ${lista.map(l => {
      const cat = Store.categoria(l.curso.categoria_id);
      return `
        <article class="adm-prgl">
          <span class="adm-avatar" style="--matiz:${matiz(l.u.email || l.u.id)}" aria-hidden="true">${esc(iniciais(l.u))}</span>
          <div class="adm-usr-id"><strong>${esc(l.u.nome || (l.u.email || "").replace(/@.*/, ""))}</strong><small>${esc((PAPEIS[l.u.papel] || {}).rotulo || "")} · ${esc(l.u.email || "")}</small></div>
          <div class="adm-usr-id"><strong>${esc(l.curso.titulo)}</strong><small>${esc(cat ? cat.nome : "")}</small></div>
          <div class="adm-prgl-barra">${barraProgresso(l.r)}<span class="status status-${l.r.status}">${STATUS[l.r.status]}</span></div>
          <div class="adm-usr-meta">${l.r.feitas}/${l.r.total}<small>${plural(l.r.total, "aula", "aulas")}</small></div>
          <div class="adm-usr-meta">${dataCurta(l.ultima)}</div>
          <div class="adm-acoes"><button type="button" class="adm-mini-btn" data-detalhe="${esc(l.u.id)}">${ICONE.grafico}Detalhes</button></div>
        </article>`;
    }).join("")}`;
}
