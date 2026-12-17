// Métis › Lançamentos, enxuta (UI/UX L6, 16/12/2026). Antes: 12 telas de altura no 1366 e 22 no celular, com
// formulário, KPIs, "a receber por origem", aviso de sem data e a lista inteira tudo aberto.
// Agora, à vista: o botão "Lançar" (abre a gaveta com o formulário), "A classificar" se houver, e a lista do mês
// com "mostrar mais" (no máximo LIMITE linhas por vez). KPIs, origem, sem data e os arquivos ficam em "Mais opções".
// Ações da linha: marcar pago/recebido à vista; pontual e remover no "⋯" da linha (destrutivo nunca solto).
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Financeiro, Lancamento, Note, TipoLancamento } from '../types';
import { dataCurta, rotuloRelativo } from '../lib/agenda';
import {
  aReceberPorCliente, agruparPorMes, brl, CATEGORIAS, clientesConhecidos, estaAberto, resumir, rotuloCategoria, rotuloStatus,
} from '../lib/financeiro';
import { FilaClassificar } from './FinanceiroAnalises';

const CLASSES = ['cripto', 'CDB', 'FII', 'Ação', 'outro'];
const MES_CURTO = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const rotuloMes = (mes: string) => {
  const [a, m] = mes.split('-');
  return `${MES_CURTO[Number(m) - 1] || m}/${a}`;
};
/** linhas da lista por vez: o resto vem em "mostrar mais" (lista longa sem limite pesa no DOM e na rolagem) */
const LIMITE = 15;

const VAZIO = {
  tipo: 'entrada' as TipoLancamento,
  descricao: '',
  valor: '',
  vencimento: '',
  cliente: '',
  categoria: '',
  recorrente: false,
  pontual: false,
  obs: '',
  // saldo lançado à mão (tipo investimento): cripto, corretora fora do Open Finance
  instituicao: '',
  classe: 'cripto',
  data: '',
};
// o rascunho sobrevive a trocar de aba (a página desmonta; o módulo não)
let rascunho = { ...VAZIO };

type Filtro = 'abertos' | 'todos';

export interface LancamentosProps {
  financeiro: Financeiro;
  notes: Note[];
  hoje: string;
  onOpen: (id: string) => void;
  onLancar: (l: Record<string, unknown>) => Promise<void>;
  onAcao: (acao: 'liquidar' | 'reabrir' | 'remover', mes: string, id: string) => Promise<void>;
  onClassificar: (mes: string, id: string, categoria: string, lembrar: boolean) => Promise<{ lembrou: boolean; motivo?: string } | null>;
  onPontual: (mes: string, id: string, valor: boolean) => Promise<void>;
}

const eh = (l: Lancamento) => (l.tipo === 'saida' ? 'saida' : l.tipo === 'reserva' ? 'reserva' : l.tipo === 'investimento' ? 'saldo' : 'entrada');
const seta = (k: string) => (k === 'saida' ? '↑' : k === 'reserva' ? '→' : k === 'saldo' ? '=' : '↓');

export function MetisLancamentos({ financeiro, notes, hoje, onOpen, onLancar, onAcao, onClassificar, onPontual }: LancamentosProps) {
  const ls = financeiro.lancamentos;
  const [gaveta, setGaveta] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>('abertos');
  const [limite, setLimite] = useState(LIMITE);
  const temNota = useMemo(() => new Set(notes.map((n) => n.id)), [notes]);
  // categorias para a fila "a classificar": as que já existem no razão primeiro
  const categoriasUsadas = useMemo(() => {
    const cont = new Map<string, number>();
    for (const l of ls) {
      const c = (l.categoria || '').trim();
      if (c && c !== 'a classificar' && l.tipo === 'saida') cont.set(c, (cont.get(c) || 0) + 1);
    }
    return [...cont.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, 14);
  }, [ls]);
  // abertos: o que vence primeiro no topo (atrasado, este mês, os próximos); todos: o mais recente primeiro
  const meses = useMemo(() => {
    const g = agruparPorMes(filtro === 'abertos' ? ls.filter(estaAberto) : ls);
    return filtro === 'abertos' ? g.reverse() : g;
  }, [ls, filtro]);
  const total = meses.reduce((s, [, itens]) => s + itens.length, 0);
  // corta em `limite` linhas, mês a mês, na ordem acima
  const visiveis: [string, Lancamento[], number][] = [];
  let resta = limite;
  for (const [mes, itens] of meses) {
    if (resta <= 0) break;
    visiveis.push([mes, itens.slice(0, resta), itens.length]);
    resta -= itens.length;
  }
  const escondidas = Math.max(0, total - limite);

  return (
    <div className="ml">
      <div className="ml-barra">
        <button type="button" className="ml-lancar" aria-haspopup="dialog" aria-expanded={gaveta} onClick={() => setGaveta(true)}>+ Lançar</button>
        <details className="mais-opcoes ml-mais">
          <summary>Mais opções</summary>
          <MaisLancamentos financeiro={financeiro} hoje={hoje} onOpen={onOpen} />
        </details>
      </div>

      <FilaClassificar ls={ls} categorias={categoriasUsadas.length ? categoriasUsadas : CATEGORIAS} onClassificar={onClassificar} />

      <section className="fin-bloco">
        <div className="fin-listahead">
          <h3>Lançamentos <span className="muted">{total}</span></h3>
          <div className="ag-tabs ml-filtro" role="group" aria-label="Quais lançamentos">
            {(['abertos', 'todos'] as const).map((f) => (
              <button key={f} className={'proj-tab' + (filtro === f ? ' active' : '')} aria-pressed={filtro === f}
                onClick={() => { setFiltro(f); setLimite(LIMITE); }}>{f}</button>
            ))}
          </div>
        </div>

        {!total && <p className="muted">Nada aqui ainda. Use "Lançar".</p>}

        {visiveis.map(([mes, itens, n]) => (
          <div key={mes} className="fin-mes">
            <div className="fin-mes-head">
              <b>{rotuloMes(mes)}</b>
              <span className="muted small">
                {n} · entra {brl(itens.filter((l) => eh(l) === 'entrada').reduce((s, l) => s + Number(l.valor || 0), 0))}
                {' · '}sai {brl(itens.filter((l) => eh(l) === 'saida').reduce((s, l) => s + Number(l.valor || 0), 0))}
                {itens.length < n ? ` (${itens.length} à vista)` : ''}
              </span>
            </div>
            <table className="fin-tabela">
              <tbody>
                {itens.map((l) => (
                  <Linha key={l.mes + l.id} l={l} hoje={hoje} temNota={temNota} onOpen={onOpen} onAcao={onAcao} onPontual={onPontual} />
                ))}
              </tbody>
            </table>
          </div>
        ))}
        {escondidas > 0 && (
          <button type="button" className="ml-mais-linhas" onClick={() => setLimite(limite + LIMITE)}>
            Mostrar mais {Math.min(LIMITE, escondidas)} <span className="muted">de {escondidas}</span>
          </button>
        )}
      </section>

      {gaveta && <GavetaLancar financeiro={financeiro} onLancar={onLancar} onFechar={() => setGaveta(false)} />}
    </div>
  );
}

/* ------------------------------------------------------------ uma linha da lista */

function Linha({ l, hoje, temNota, onOpen, onAcao, onPontual }: {
  l: Lancamento; hoje: string; temNota: Set<string>;
  onOpen: (id: string) => void;
  onAcao: LancamentosProps['onAcao'];
  onPontual: LancamentosProps['onPontual'];
}) {
  const k = eh(l);
  const atrasado = estaAberto(l) && !!l.vencimento && l.vencimento < hoje;
  return (
    <tr className={atrasado ? 'atrasado' : ''}>
      <td className="fin-td-tipo"><span className={'fin-seta ' + k}>{seta(k)}</span></td>
      <td className="fin-td-venc">
        {l.vencimento ? <>{dataCurta(l.vencimento)}<span className="muted"> {rotuloRelativo(hoje, l.vencimento)}</span></>
          : <span className="fin-semdata">sem data</span>}
      </td>
      <td className="fin-td-desc">
        <span className="fin-desc">{l.descricao}</span>
        <span className="fin-meta">
          {l.cliente && <span className="fin-tag">{l.cliente}</span>}
          {l.categoria && <span className="fin-tag fraca">{rotuloCategoria(l.categoria)}</span>}
          {l.recorrente && <span className="fin-tag fraca">mensal</span>}
          {l.pontual && <span className="fin-tag fraca">pontual</span>}
          <span className={'fin-tag st-' + l.status}>{rotuloStatus(l)}</span>
        </span>
        {l.obs && <span className="fin-obs" title={l.obs}>{l.obs}</span>}
      </td>
      <td className={'fin-td-valor ' + k}>
        {k === 'entrada' ? '+' : k === 'reserva' ? '→' : k === 'saldo' ? '=' : '−'}{brl(Number(l.valor || 0))}
      </td>
      <td className="fin-td-acoes">
        {l.tipo === 'investimento' ? null : estaAberto(l) ? (
          <button className="fin-mini ok" title={k === 'saida' ? 'marcar como pago' : 'marcar como recebido'}
            aria-label={k === 'saida' ? 'Marcar como pago' : 'Marcar como recebido'} onClick={() => onAcao('liquidar', l.mes, l.id)}>✓</button>
        ) : (
          <button className="fin-mini" title="reabrir" aria-label="Reabrir" onClick={() => onAcao('reabrir', l.mes, l.id)}>↺</button>
        )}
        <details className="ml-linha-mais">
          <summary className="fin-mini" aria-label={`Mais ações de ${l.descricao}`} title="mais ações">⋯</summary>
          <div className="ml-linha-menu">
            {l.nota && temNota.has(l.nota) && <button type="button" className="ml-item" onClick={() => onOpen(l.nota!)}>Abrir nota</button>}
            {l.tipo === 'saida' && (
              <button type="button" className={'ml-item ml-pontual' + (l.pontual ? ' on' : '')} aria-pressed={!!l.pontual}
                onClick={(e) => { (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; onPontual(l.mes, l.id, !l.pontual); }}>
                {l.pontual ? 'Deixar de ser pontual' : 'Marcar como pontual (não se repete)'}
              </button>
            )}
            <button type="button" className="ml-item ml-remover"
              onClick={() => { if (confirm(`Remover "${l.descricao}"?`)) onAcao('remover', l.mes, l.id); }}>Remover</button>
          </div>
        </details>
      </td>
    </tr>
  );
}

/* ------------------------------------------------------------ Mais opções: números, origem, sem data, arquivos */

function MaisLancamentos({ financeiro, hoje, onOpen }: { financeiro: Financeiro; hoje: string; onOpen: (id: string) => void }) {
  const resumo = useMemo(() => resumir(financeiro.lancamentos, hoje), [financeiro.lancamentos, hoje]);
  const porCliente = useMemo(() => aReceberPorCliente(financeiro.lancamentos), [financeiro.lancamentos]);
  return (
    <div className="ml-mais-corpo">
      <div className="fin-kpis">
        <div className="fin-kpi entrada"><span className="fin-kpi-rot">A receber</span><b>{brl(resumo.aReceber)}</b><span className="fin-kpi-sub">{resumo.qtdReceber} lançamento(s)</span></div>
        <div className="fin-kpi saida"><span className="fin-kpi-rot">A pagar</span><b>{brl(resumo.aPagar)}</b><span className="fin-kpi-sub">{resumo.qtdPagar} lançamento(s)</span></div>
        <div className={'fin-kpi' + (resumo.qtdAtrasado ? ' alerta' : '')}><span className="fin-kpi-rot">Vencido e aberto</span><b>{brl(resumo.atrasado)}</b><span className="fin-kpi-sub">{resumo.qtdAtrasado} lançamento(s)</span></div>
        <div className={'fin-kpi' + (resumo.qtdSemData ? ' aviso' : '')}><span className="fin-kpi-rot">Sem data definida</span><b>{brl(resumo.semData)}</b><span className="fin-kpi-sub">{resumo.qtdSemData} lançamento(s)</span></div>
        <div className="fin-kpi reserva"><span className="fin-kpi-rot">Reserva</span><b>{brl(resumo.guardado)}</b><span className="fin-kpi-sub">+ {brl(resumo.guardar)} programado</span></div>
        <div className="fin-kpi"><span className="fin-kpi-rot">Sobra prevista</span><b>{brl(resumo.saldoPrevisto)}</b><span className="fin-kpi-sub">a receber − a pagar − a guardar</span></div>
      </div>
      {porCliente.length > 0 && (
        <div className="fin-quebra">
          <span className="fin-quebra-rot">A receber por origem</span>
          {porCliente.map(([nome, v]) => <span key={nome} className="fin-quebra-item"><b>{nome}</b> {brl(v.total)} <em>{v.qtd}</em></span>)}
        </div>
      )}
      {resumo.qtdSemData > 0 && (
        <p className="fin-nota">
          <b>{brl(resumo.semData)} sem data de vencimento</b>: {brl(resumo.semDataReceber)} a receber
          e {brl(resumo.semDataPagar)} a pagar. Não é atraso, é indefinição: some da agenda enquanto
          não tiver data, porque calendário não mostra o que não tem dia.
        </p>
      )}
      {financeiro.meses.length > 0 && (
        <p className="muted small fin-dica">
          Arquivos:{' '}
          {financeiro.meses.map((m, i) => (
            <span key={m.rel}>{i > 0 && ' · '}<button className="linkbtn" onClick={() => onOpen(m.id)}>{m.mes}</button></span>
          ))}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ gaveta "Lançar" */

function GavetaLancar({ financeiro, onLancar, onFechar }: { financeiro: Financeiro; onLancar: LancamentosProps['onLancar']; onFechar: () => void }) {
  const [form, setFormEstado] = useState(rascunho);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const ref = useRef<HTMLElement>(null);
  const fechar = useRef(onFechar);
  fechar.current = onFechar;
  const clientes = useMemo(() => clientesConhecidos(financeiro.lancamentos), [financeiro.lancamentos]);
  const setForm = (f: typeof VAZIO) => { rascunho = f; setFormEstado(f); };
  const set = (k: keyof typeof VAZIO, v: unknown) => setForm({ ...form, [k]: v });
  const saldo = form.tipo === 'investimento';

  // Esc ou toque fora fecha (sem fundo escuro por cima: o menu e a lista seguem clicáveis)
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar.current(); };
    const fora = (e: PointerEvent) => {
      const t = e.target as Element;
      if (ref.current?.contains(t) || t.closest?.('.ml-lancar')) return;
      fechar.current();
    };
    document.addEventListener('keydown', tecla);
    document.addEventListener('pointerdown', fora);
    (ref.current?.querySelector('.fin-campo input') as HTMLInputElement | null)?.focus();
    return () => { document.removeEventListener('keydown', tecla); document.removeEventListener('pointerdown', fora); };
  }, []);

  async function lancar(e: React.FormEvent) {
    e.preventDefault();
    setErro(''); setOk('');
    const valor = Number(String(form.valor).replace(/\./g, '').replace(',', '.'));
    if (!form.descricao.trim()) return setErro('Escreve o que é.');
    if (!Number.isFinite(valor) || valor <= 0) return setErro(saldo ? 'Saldo tem que ser um número maior que zero.' : 'Valor tem que ser um número maior que zero.');
    setSalvando(true);
    try {
      await onLancar({ ...form, valor, pontual: form.tipo === 'saida' && form.pontual });
      setOk(`Lançado: ${form.descricao.trim()}.`);
      setForm({ ...VAZIO, tipo: form.tipo }); // mantém o tipo: lançar vários seguidos é o caso comum
    } catch (err) {
      setErro((err as Error).message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <aside ref={ref} className="ml-gaveta" role="dialog" aria-label="Lançar">
      <div className="ml-gaveta-cab">
        <h3>Lançar</h3>
        <button type="button" className="ml-fechar" aria-label="Fechar" onClick={onFechar}>×</button>
      </div>
      <form className="fin-form ml-form" onSubmit={lancar}>
        <div className="fin-tipo">
          <button type="button" className={'fin-tbtn entrada' + (form.tipo === 'entrada' ? ' on' : '')} onClick={() => set('tipo', 'entrada')}>↓ Entra</button>
          <button type="button" className={'fin-tbtn saida' + (form.tipo === 'saida' ? ' on' : '')} onClick={() => set('tipo', 'saida')}>↑ Sai</button>
          <button type="button" className={'fin-tbtn reserva' + (form.tipo === 'reserva' ? ' on' : '')} onClick={() => set('tipo', 'reserva')}
            title="destinação: sai do disponível sem ser gasto">→ Guarda</button>
          <button type="button" className={'fin-tbtn saldo' + (saldo ? ' on' : '')} onClick={() => set('tipo', 'investimento')}
            title="saldo de um investimento que não vem pelo banco (cripto): entra no patrimônio">= Saldo</button>
        </div>

        <label className="fin-campo">
          <span>O que é</span>
          <input value={form.descricao} onChange={(e) => set('descricao', e.target.value)} placeholder={saldo ? 'ex.: Bitcoin' : 'ex.: mensalidade de setembro'} autoComplete="off" />
        </label>
        <label className="fin-campo">
          <span>{saldo ? 'Saldo (R$)' : 'Valor (R$)'}</span>
          <input value={form.valor} onChange={(e) => set('valor', e.target.value)} placeholder="250,00" inputMode="decimal" autoComplete="off" />
        </label>

        {saldo ? (<>
          <label className="fin-campo"><span>Data do saldo</span><input type="date" value={form.data} onChange={(e) => set('data', e.target.value)} /></label>
          <label className="fin-campo"><span>Onde está</span><input value={form.instituicao} onChange={(e) => set('instituicao', e.target.value)} placeholder="corretora, carteira" autoComplete="off" /></label>
          <label className="fin-campo">
            <span>Classe</span>
            <select value={form.classe} onChange={(e) => set('classe', e.target.value)}>{CLASSES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
          </label>
        </>) : (<>
          <label className="fin-campo"><span>Vencimento</span><input type="date" value={form.vencimento} onChange={(e) => set('vencimento', e.target.value)} /></label>
          <label className="fin-campo">
            <span>Cliente</span>
            <input value={form.cliente} onChange={(e) => set('cliente', e.target.value)} list="fin-clientes" placeholder="opcional" autoComplete="off" />
            <datalist id="fin-clientes">{clientes.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          <label className="fin-campo">
            <span>Categoria</span>
            <input value={form.categoria} onChange={(e) => set('categoria', e.target.value)} list="fin-categorias" placeholder="opcional" autoComplete="off" />
            <datalist id="fin-categorias">{CATEGORIAS.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
        </>)}

        <label className="fin-campo">
          <span>Observação</span>
          <input value={form.obs} onChange={(e) => set('obs', e.target.value)} placeholder="opcional: o porquê, a condição, o combinado" autoComplete="off" />
        </label>

        {!saldo && (
          <label className="fin-check"><input type="checkbox" checked={form.recorrente} onChange={(e) => set('recorrente', e.target.checked)} /><span>repete todo mês</span></label>
        )}
        {form.tipo === 'saida' && (
          <label className="fin-check"><input type="checkbox" checked={form.pontual} onChange={(e) => set('pontual', e.target.checked)} /><span>não se repete (pontual)</span></label>
        )}

        <div className="fin-acoes">
          <button className="fin-salvar" disabled={salvando}>{salvando ? 'salvando…' : 'Lançar'}</button>
          <button type="button" className="linkbtn" onClick={() => { setForm({ ...VAZIO }); setErro(''); setOk(''); }}>limpar</button>
        </div>
        {erro && <p className="fin-erro">{erro}</p>}
        {ok && <p className="ml-ok" role="status">{ok}</p>}
        <p className="muted small fin-dica">
          {saldo
            ? 'O saldo entra no patrimônio na data informada (sem data: hoje). Para atualizar, lance o novo saldo com o mesmo nome e o mesmo "onde está": vale o mais recente.'
            : <>Sem vencimento o lançamento cai no mês corrente e fica marcado como <b>sem data</b>. O arquivo do mês é criado sozinho se não existir.</>}
        </p>
      </form>
    </aside>
  );
}
