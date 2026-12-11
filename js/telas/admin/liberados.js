// Painel admin > aba "Cursos liberados".
// Visão por curso: quem tem acesso a cada curso, agrupado por sistema. Dá para liberar o curso para mais pessoas
// ou revogar o acesso de alguém sem sair desta tela. Só muda o curso escolhido: os outros acessos da pessoa ficam como estão,
// e o progresso nunca é apagado.
import { sb } from "../../config/supabase.js";
import { Store } from "../../nucleo/store.js";
import { esc, plural, normTexto, porOrdem } from "../../nucleo/helpers.js";
import { ICONE, avisar, abrirJanela, estadoVazio } from "./ui.js";
import { COM_CURSOS, PAPEIS, dataBR, situacaoAcesso } from "./usuarios.js";

const L = { corpo: null, usuarios: [], sistema: "", termo: "" };

export async function desenharLiberados(corpo) {
  L.corpo = corpo;
  corpo.addEventListener("click", aoClicar);
  corpo.addEventListener("input", (e) => {
    if (e.target.id === "lib-q") { L.termo = e.target.value; pintar(); }
    if (e.target.id === "lib-sis") { L.sistema = e.target.value; pintar(); }
  });
  corpo.innerHTML = `<div class="adm-carregando"><span></span><span></span><span></span></div>`;
  await recarregar();
}

async function recarregar() {
  const { data, error } = await sb.rpc("portal_admin_listar_usuarios");
  if (!L.corpo || !L.corpo.isConnected) return;
  if (error) {
    console.error(error);
    L.corpo.innerHTML = estadoVazio(ICONE.alerta, "Não foi possível carregar", "Rode o arquivo <b>banco/painel-cursos.sql</b> no Supabase e recarregue a página. " + esc(error.message || ""));
    return;
  }
  L.usuarios = (data || []).filter(u => COM_CURSOS.includes(u.papel)).map(u => ({ ...u, cursos: Array.isArray(u.cursos) ? u.cursos : [] }));
  desenhar();
}

function desenhar() {
  const total = L.usuarios.reduce((n, u) => n + u.cursos.length, 0);
  const sistemas = Store.todos("categorias").slice().sort(porOrdem);
  L.corpo.innerHTML = `
    <div class="adm-stats">
      <div class="adm-stat"><span class="adm-stat-ico">${ICONE.curso}</span><div><strong>${Store.todos("cursos").length}</strong><small>Cursos cadastrados</small></div></div>
      <div class="adm-stat"><span class="adm-stat-ico">${ICONE.usuarios}</span><div><strong>${L.usuarios.length}</strong><small>Clientes e colaboradores</small></div></div>
      <div class="adm-stat"><span class="adm-stat-ico">${ICONE.ativar}</span><div><strong>${total}</strong><small>Acessos liberados</small></div></div>
    </div>
    <div class="adm-ferramentas">
      <label class="adm-busca">${ICONE.busca}<input type="search" id="lib-q" placeholder="Buscar curso ou pessoa" value="${esc(L.termo)}" autocomplete="off" aria-label="Buscar curso ou pessoa"></label>
      <label class="adm-filtro-curso"><span>Sistema</span>
        <select id="lib-sis" aria-label="Filtrar por sistema">
          <option value="">Todos os sistemas</option>
          ${sistemas.map(s => `<option value="${esc(s.id)}"${L.sistema === s.id ? " selected" : ""}>${esc(s.nome)}</option>`).join("")}
        </select>
      </label>
    </div>
    <div id="lib-lista"></div>`;
  pintar();
}

const pessoasDoCurso = (cursoId) => L.usuarios
  .map(u => ({ u, a: u.cursos.find(x => String(x.curso_id) === String(cursoId)) }))
  .filter(x => x.a);

function pintar() {
  const alvo = document.getElementById("lib-lista");
  if (!alvo) return;
  const t = normTexto(L.termo.trim());
  const sistemas = Store.todos("categorias").slice().sort(porOrdem).filter(s => !L.sistema || s.id === L.sistema);

  const html = sistemas.map(s => {
    const cursos = Store.todos("cursos").filter(c => c.categoria_id === s.id).sort(porOrdem).filter(c => {
      if (!t) return true;
      return normTexto(c.titulo).includes(t) || pessoasDoCurso(c.id).some(({ u }) => normTexto((u.nome || "") + " " + (u.email || "")).includes(t));
    });
    if (!cursos.length) return "";
    return `
      <section class="adm-no adm-grupo adm-lib-sistema">
        <div class="adm-linha adm-linha-fixa">
          <span class="adm-ico adm-ico-sistema">${ICONE.sistema}</span>
          <span class="adm-titulo"><strong>${esc(s.nome)}</strong><small>${plural(cursos.length, "curso", "cursos")}</small></span>
        </div>
        <div class="adm-lib-cursos">
          ${cursos.map(c => {
            const gente = pessoasDoCurso(c.id);
            return `
              <div class="adm-lib-curso">
                <div class="adm-lib-topo">
                  <span class="adm-ico adm-ico-curso">${ICONE.curso}</span>
                  <span class="adm-titulo"><strong>${esc(c.titulo)}</strong><small>${plural(gente.length, "pessoa com acesso", "pessoas com acesso")}${c.ativo ? "" : " · rascunho"}</small></span>
                  <button type="button" class="adm-mini-btn destaque" data-acao="liberar" data-curso="${esc(c.id)}">${ICONE.mais}Liberar para…</button>
                </div>
                <div class="adm-lib-gente">
                  ${gente.map(({ u, a }) => {
                    const sit = situacaoAcesso(a);
                    return `<span class="adm-pessoa${sit === "ok" ? "" : " " + sit}" title="${esc(u.email || "")}${a.valido_ate ? " · válido até " + dataBR(a.valido_ate) : ""}">
                      ${esc(u.nome || (u.email || "").replace(/@.*/, ""))}<i>${esc((PAPEIS[u.papel] || {}).rotulo || "")}</i>
                      <button type="button" data-acao="revogar" data-curso="${esc(c.id)}" data-user="${esc(u.id)}" title="Revogar o acesso de ${esc(u.nome || u.email)}" aria-label="Revogar acesso">×</button></span>`;
                  }).join("") || '<span class="adm-muda">Ninguém ainda.</span>'}
                </div>
              </div>`;
          }).join("")}
        </div>
      </section>`;
  }).join("");

  alvo.innerHTML = html || estadoVazio(ICONE.busca, "Nada encontrado", "Tente outro nome ou escolha outro sistema.");
}

// grava a nova lista de cursos de UMA pessoa (as outras liberações dela seguem iguais)
async function gravarCursos(u, cursos) {
  const { error } = await sb.rpc("portal_admin_salvar_usuario", {
    p_user: u.id, p_nome: u.nome, p_papel: u.papel, p_ativo: u.ativo, p_acessos: null, p_cursos: cursos
  });
  if (error) throw error;
}

async function aoClicar(e) {
  const b = e.target.closest("[data-acao]");
  if (!b || !L.corpo.contains(b)) return;
  e.preventDefault();
  const curso = Store.achar("cursos", b.dataset.curso);
  if (!curso) return;

  try {
    if (b.dataset.acao === "revogar") {
      const u = L.usuarios.find(x => x.id === b.dataset.user);
      if (!u) return;
      if (!window.confirm(`Revogar o acesso de ${u.nome || u.email} a "${curso.titulo}"?\n\nOs outros cursos dela não mudam e o progresso fica guardado.`)) return;
      await gravarCursos(u, u.cursos.filter(x => String(x.curso_id) !== String(curso.id)));
      await recarregar();
      return avisar(`Acesso revogado: ${curso.titulo}.`);
    }
    if (b.dataset.acao === "liberar") return janelaLiberar(curso);
  } catch (err) {
    console.error(err);
    avisar(err.message || String(err), true);
  }
}

function janelaLiberar(curso) {
  const candidatos = L.usuarios.filter(u => u.ativo && !u.cursos.some(x => String(x.curso_id) === String(curso.id)));
  abrirJanela({
    icone: ICONE.ativar, titulo: "Liberar curso", subtitulo: curso.titulo, textoSalvar: "Liberar acesso",
    corpo: candidatos.length ? `
      <p class="adm-muda adm-nota">Marque quem pode acessar este curso. Os outros cursos de cada pessoa não mudam.</p>
      <div class="adm-sistemas adm-cursos-lista">
        ${candidatos.map(u => `
          <div class="adm-sis-linha">
            <label class="adm-check"><input type="checkbox" data-user="${esc(u.id)}">
              <span>${esc(u.nome || (u.email || "").replace(/@.*/, ""))} <small class="adm-muda">· ${esc(u.email || "")} · ${esc((PAPEIS[u.papel] || {}).rotulo || "")}</small></span></label>
          </div>`).join("")}
      </div>`
      : '<p class="adm-muda">Todos os clientes e colaboradores ativos já têm este curso. Para liberar para alguém novo, crie a conta na aba Usuários.</p>',
    semSalvar: !candidatos.length,
    textoCancelar: candidatos.length ? "Cancelar" : "Fechar",
    async aoSalvar(form) {
      const marcados = [...form.querySelectorAll("[data-user]:checked")].map(c => c.dataset.user);
      if (!marcados.length) throw new Error("Marque pelo menos uma pessoa.");
      for (const id of marcados) {
        const u = L.usuarios.find(x => x.id === id);
        await gravarCursos(u, [...u.cursos.map(x => ({ curso_id: x.curso_id, valido_ate: x.valido_ate || null })), { curso_id: curso.id, valido_ate: null }]);
      }
      await recarregar();
      avisar(`Liberado para ${plural(marcados.length, "pessoa", "pessoas")}: ${curso.titulo}.`);
    }
  });
}
