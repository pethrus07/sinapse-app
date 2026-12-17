import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import notesData from './data/notes.json';
import graphData from './data/graph.json';
import statsData from './data/stats.json';
import roadmapData from './data/roadmap.json';
import agendaData from './data/agenda.json';
import financeiroData from './data/financeiro.json';
import aionData from './data/aion.json';
import type { Agenda, Aion, Compromisso, Financeiro, GraphData, Note, Stats } from './types';
import { GraphView } from './components/GraphView';
import { NoteView } from './components/NoteView';
import { ProjetoView } from './components/ProjetoView';
import { PanoramaView } from './components/PanoramaView';
import { SearchView } from './components/SearchView';
import { RoadmapView } from './components/RoadmapView';
import { FrentesView } from './components/FrentesView';
import { TreeView } from './components/TreeView';
import { AreaView } from './components/AreaView';
import { ClientesView } from './components/ClientesView';
import { SkillTreeView } from './components/SkillTreeView';
import { AgendaView } from './components/AgendaView';
import { FinanceiroView } from './components/FinanceiroView';
import { AionView } from './components/AionView';
import { NoteEditor } from './components/NoteEditor';
import { PlanejamentoView } from './components/PlanejamentoView';
import { acaoFinanceiro, salvarAion, buscarIndice, buscarVersao, classificarFinanceiro, criarDaily, lancarFinanceiro, pontualFinanceiro, naturezaFinanceiro, salvarOrcamento, setProgress } from './lib/api';
import { corpoDaDaily, normalizar } from './lib/agenda';
import { normalizarFin } from './lib/financeiro';
import { areaLabel, colorForArea } from './lib/colors';
import { ICONE_DA_AREA, Icone, semEmoji, type IconeMenu } from './components/IconesMenu';
import { useRolagem } from './lib/useRolagem';

const AION_VAZIO: Aion = { mercado: null, observacao: null, regra: null, metas: null, estudo: null, trilha: { nota: '', rel: '', blocos: [] }, chaves: { brapi: false, coingecko: false }, erros: [] };
function normalizarAion(a?: Partial<Aion> | null): Aion {
  if (!a) return AION_VAZIO;
  return { ...AION_VAZIO, ...a, trilha: a.trilha || AION_VAZIO.trilha, chaves: a.chaves || AION_VAZIO.chaves, erros: a.erros || [] };
}

function go(path: string) {
  window.location.hash = path;
}

type Route =
  | { type: 'graph' | 'search' | 'roadmap' | 'frentes' | 'projetos' | 'clientes' | 'panorama' | 'arvore' | 'skills' | 'nova' | 'agenda' | 'financeiro' | 'aion' }
  | { type: 'note' | 'area'; arg: string }
  | { type: 'planejamento'; arg?: string };

function useRoute(): Route {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const f = () => setHash(window.location.hash);
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  const m = hash.replace(/^#\/?/, '');
  if (m.startsWith('note/')) return { type: 'note', arg: decodeURIComponent(m.slice(5).split('?')[0]) };
  if (m.startsWith('area/')) return { type: 'area', arg: decodeURIComponent(m.slice(5)) };
  if (m.startsWith('planejamento')) return { type: 'planejamento', arg: decodeURIComponent(m.slice('planejamento/'.length).split('?')[0]) || undefined };
  if (m.startsWith('search')) return { type: 'search' };
  if (m.startsWith('grafo')) return { type: 'graph' };
  if (m.startsWith('frentes')) return { type: 'frentes' };
  if (m.startsWith('projetos')) return { type: 'projetos' };
  if (m.startsWith('clientes')) return { type: 'clientes' };
  if (m.startsWith('panorama')) return { type: 'panorama' };
  if (m.startsWith('arvore')) return { type: 'arvore' };
  if (m.startsWith('skills')) return { type: 'skills' };
  if (m.startsWith('agenda')) return { type: 'agenda' };
  if (m.startsWith('financeiro')) return { type: 'financeiro' };
  if (m.startsWith('aion')) return { type: 'aion' };
  if (m.startsWith('nova')) return { type: 'nova' };
  return { type: 'roadmap' };
}

function StatsPanel({ stats }: { stats: Stats }) {
  const level = Math.floor(stats.notes / 5) + 1;
  const p3 = stats.notes ? Math.round((stats.with3 / stats.notes) * 100) : 0;
  const density = stats.notes ? (stats.links / stats.notes).toFixed(2) : '0';
  return (
    <div className="stats">
      <div className="stats-top">
        <span className="level">Nível {level}</span>
        <span className="muted small">densidade {density}</span>
      </div>
      <div className="stat-grid">
        <div className="stat"><b>{stats.notes}</b><span>notas</span></div>
        <div className="stat"><b>{stats.links}</b><span>conexões</span></div>
        <div className="stat"><b>{stats.ghosts}</b><span>sementes</span></div>
      </div>
      <div className="xp">
        <div className="xp-label">
          <span>Regra dos 3 links</span>
          <span>{stats.with3}/{stats.notes}</span>
        </div>
        <div className="xp-bar"><div className="xp-fill" style={{ width: p3 + '%' }} /></div>
      </div>
    </div>
  );
}

/** Menu lateral em grupos. `rotas` = os route.type que acendem o item. */
const GRUPOS_MENU: { rotulo: string; itens: { href: string; rotulo: string; icone: IconeMenu; rotas: string[] }[] }[] = [
  {
    rotulo: 'Dia a dia',
    itens: [
      { href: '#/frentes', rotulo: 'Frentes', icone: 'frentes', rotas: ['frentes'] },
      { href: '#/agenda', rotulo: 'Agenda', icone: 'agenda', rotas: ['agenda'] },
      { href: '#/planejamento', rotulo: 'Planejamento', icone: 'planejamento', rotas: ['planejamento'] },
      { href: '#/panorama', rotulo: 'Panorama', icone: 'panorama', rotas: ['panorama', 'projetos'] },
    ],
  },
  {
    rotulo: 'Trabalho',
    itens: [
      { href: '#/clientes', rotulo: 'Clientes', icone: 'clientes', rotas: ['clientes'] },
    ],
  },
  {
    rotulo: 'Dinheiro',
    itens: [
      { href: '#/financeiro', rotulo: 'Métis', icone: 'metis', rotas: ['financeiro'] },
      { href: '#/aion', rotulo: 'Aion', icone: 'aion', rotas: ['aion'] },
    ],
  },
  {
    rotulo: 'Conhecimento',
    itens: [
      { href: '#/', rotulo: 'Roadmap', icone: 'roadmap', rotas: ['roadmap'] },
      { href: '#/arvore', rotulo: 'Árvore', icone: 'arvore', rotas: ['arvore'] },
      { href: '#/grafo', rotulo: 'Grafo', icone: 'grafo', rotas: ['graph'] },
      { href: '#/skills', rotulo: 'Skill Tree', icone: 'skills', rotas: ['skills'] },
    ],
  },
];

export default function App() {
  const route = useRoute();
  const [query, setQuery] = useState('');
  const campoBusca = useRef<HTMLInputElement>(null);
  // dica da barra recolhida: o nome do item ao lado do ícone (o title do navegador demora e é pequeno; o
  // overflow do menu cortaria um ::after, então a dica é fixa na tela)
  const [dica, setDica] = useState<{ texto: string; y: number } | null>(null);
  function mostrarDica(e: React.MouseEvent | React.FocusEvent) {
    if (!recolhida) return;
    const alvo = (e.target as HTMLElement).closest<HTMLElement>('[data-rotulo]');
    if (!alvo) return setDica(null);
    const r = alvo.getBoundingClientRect();
    setDica({ texto: alvo.dataset.rotulo || '', y: r.top + r.height / 2 });
  }
  // barra lateral recolhida (pedido do Pedro, 16/12/2026: "recolher barra lateral, um botão"); lembrada no navegador
  const [recolhida, setRecolhida] = useState(() => {
    try {
      return localStorage.getItem('sinapse.lateral') === 'recolhida';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('sinapse.lateral', recolhida ? 'recolhida' : 'aberta');
    } catch {
      /* navegador sem localStorage: só não lembra */
    }
  }, [recolhida]);
  const [notes, setNotes] = useState(notesData as unknown as Note[]);
  const [graph, setGraph] = useState(graphData as unknown as GraphData);
  const [stats, setStats] = useState(statsData as unknown as Stats);
  const [agenda, setAgenda] = useState<Agenda>(() => normalizar(agendaData as unknown as Agenda));
  const [financeiro, setFinanceiro] = useState<Financeiro>(() => normalizarFin(financeiroData as unknown as Financeiro));
  const [aion, setAion] = useState<Aion>(() => normalizarAion(aionData as unknown as Aion));
  // dado de reunião: só vem do servidor local (/api/indice), nunca do JSON empacotado
  const [compromissos, setCompromissos] = useState<Compromisso[]>([]);

  const byId = useMemo(() => new Map(notes.map((n) => [n.id, n])), [notes]);
  const areas = useMemo(() => Object.entries(stats.byArea).sort((a, b) => b[1] - a[1]), [stats]);
  // esmaecido do menu só no lado que tem mais (L4)
  const rolagemMenu = useRolagem<HTMLElement>([areas.length, recolhida]);

  function applyIndex(idx: any) {
    if (idx?.notes) setNotes(idx.notes as Note[]);
    if (idx?.graph) setGraph(idx.graph as GraphData);
    if (idx?.stats) setStats(idx.stats as Stats);
    if (idx?.agenda) setAgenda(normalizar(idx.agenda as Agenda));
    if (idx?.financeiro) setFinanceiro(normalizarFin(idx.financeiro as Financeiro));
    if (idx?.aion) setAion(normalizarAion(idx.aion as Aion));
    if (idx?.compromissos) setCompromissos((idx.compromissos.itens || []) as Compromisso[]);
  }

  // O JSON empacotado (src/data) fica no server.watch.ignored do Vite, logo pode estar
  // velho: reindex por CLI, edicao do .md na mao ou outra aba nao invalidam o cache.
  // Por isso a fonte de verdade e o /api/indice — no mount e ao voltar o foco.
  useEffect(() => {
    let vivo = true;
    const versaoRef = { atual: -1 };

    const puxar = async () => {
      try {
        const idx = await buscarIndice();
        if (!vivo) return;
        versaoRef.atual = idx.versao ?? versaoRef.atual;
        applyIndex(idx);
      } catch {
        /* build estatico ou servidor fora: segue com o JSON empacotado */
      }
    };

    const revalidar = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const { versao } = await buscarVersao();
        if (vivo && versao !== versaoRef.atual) await puxar();
      } catch {
        /* sem servidor: nada a revalidar */
      }
    };

    puxar();
    window.addEventListener('focus', revalidar);
    document.addEventListener('visibilitychange', revalidar);
    return () => {
      vivo = false;
      window.removeEventListener('focus', revalidar);
      document.removeEventListener('visibilitychange', revalidar);
    };
  }, []);

  async function handleProgress(rel: string, progresso: string) {
    try {
      const idx = await setProgress(rel, progresso);
      applyIndex(idx);
    } catch (e) {
      alert('Não deu pra salvar o progresso: ' + (e as Error).message + '\n(o app precisa estar rodando via npm run dev)');
    }
  }

  async function handleCriarDaily(dia: string) {
    try {
      const idx = await criarDaily(dia, corpoDaDaily(dia));
      applyIndex(idx);
      go('/note/' + encodeURIComponent(dia));
    } catch (e) {
      alert('Nao deu pra criar a daily: ' + (e as Error).message + String.fromCharCode(10) + '(o app precisa estar rodando via npm run dev)');
    }
  }

  async function handleLancar(l: Record<string, unknown>) {
    const idx = await lancarFinanceiro(l);
    applyIndex(idx);
  }

  async function handleAcaoFin(acao: 'liquidar' | 'reabrir' | 'remover', mes: string, id: string) {
    try {
      const idx = await acaoFinanceiro(acao, mes, id);
      applyIndex(idx);
    } catch (e) {
      alert('Nao deu pra salvar: ' + (e as Error).message);
    }
  }

  async function handleClassificar(mes: string, id: string, categoria: string, lembrar: boolean) {
    const idx = await classificarFinanceiro(mes, id, categoria, lembrar);
    applyIndex(idx);
    return (idx as { lembrete?: { lembrou: boolean; motivo?: string } }).lembrete || null;
  }

  async function handleNatureza(mes: string, id: string, valor: string) {
    try {
      applyIndex(await naturezaFinanceiro(mes, id, valor));
    } catch (e) {
      alert('Nao deu pra salvar: ' + (e as Error).message);
    }
  }

  // o erro sobe para o formulário de tetos mostrar (não usa alert)
  async function handleOrcamento(tetos: Record<string, string>, meta: string) {
    applyIndex(await salvarOrcamento(tetos, meta));
  }

  // o erro sobe para a tela do Aion mostrar (formulários com mensagem própria)
  async function handleAion(payload: Record<string, unknown>) {
    applyIndex(await salvarAion(payload));
  }

  async function handlePontual(mes: string, id: string, valor: boolean) {
    try {
      applyIndex(await pontualFinanceiro(mes, id, valor));
    } catch (e) {
      alert('Nao deu pra salvar: ' + (e as Error).message);
    }
  }

  function onSearchChange(v: string) {
    setQuery(v);
    if (v && route.type !== 'search') go('/search');
  }

  const roadmap = roadmapData as any;
  let main: ReactNode;
  if (route.type === 'note') {
    const note = byId.get(route.arg);
    const temRoadmap = note && roadmap.projeto === note.id && (roadmap.items?.length ?? 0) > 0;
    // projeto, nota com desenho ou com roadmap → página com abas (ProjetoView)
    main = note ? (
      temRoadmap || note.type === 'projeto' || note.desenho ? (
        <ProjetoView key={note.id} note={note} byId={byId} roadmap={temRoadmap ? roadmap : null} onNav={go} onIndex={applyIndex} />
      ) : (
        <NoteView note={note} byId={byId} onNav={go} onIndex={applyIndex} />
      )
    ) : (
      <div className="pad-scroll">
        <h2 className="page-title">Nota não encontrada</h2>
        <p className="muted">
          “{route.arg}” ainda não existe.{' '}
          <button className="linkbtn" onClick={() => go('/nova?title=' + encodeURIComponent(route.arg))}>
            Criar essa nota →
          </button>
        </p>
      </div>
    );
  } else if (route.type === 'area') {
    main = (
      <AreaView
        key={route.arg}
        area={route.arg}
        notes={notes.filter((n) => n.area.toLowerCase() === route.arg.toLowerCase())}
        onOpen={(id) => go('/note/' + encodeURIComponent(id))}
      />
    );
  } else if (route.type === 'search') {
    main = <SearchView notes={notes} query={query} onOpen={(id) => go('/note/' + encodeURIComponent(id))} />;
  } else if (route.type === 'frentes') {
    main = <FrentesView notes={notes} compromissos={compromissos} onOpen={(id) => go('/note/' + encodeURIComponent(id))} onIndex={applyIndex} />;
  } else if (route.type === 'projetos') {
    // L8: Projetos virou a vista "Lista" do Panorama (o link antigo continua abrindo)
    main = <PanoramaView key="lista" notes={notes} vistaInicial="lista" onOpen={(id) => go('/note/' + encodeURIComponent(id))} onIndex={applyIndex} />;
  } else if (route.type === 'clientes') {
    main = <ClientesView notes={notes} financeiro={financeiro} onOpen={(id) => go('/note/' + encodeURIComponent(id))} />;
  } else if (route.type === 'panorama') {
    main = <PanoramaView notes={notes} onOpen={(id) => go('/note/' + encodeURIComponent(id))} onIndex={applyIndex} />;
  } else if (route.type === 'arvore') {
    main = <TreeView notes={notes} onOpen={(id) => go('/note/' + encodeURIComponent(id))} maisOpcoes={<StatsPanel stats={stats} />} />;
  } else if (route.type === 'agenda') {
    main = (
      <AgendaView
        agenda={agenda}
        notes={notes}
        onOpen={(id) => go('/note/' + encodeURIComponent(id))}
        onCriarDaily={handleCriarDaily}
      />
    );
  } else if (route.type === 'financeiro') {
    main = (
      <FinanceiroView
        financeiro={financeiro}
        notes={notes}
        onOpen={(id) => go('/note/' + encodeURIComponent(id))}
        onLancar={handleLancar}
        onAcao={handleAcaoFin}
        onClassificar={handleClassificar}
        onPontual={handlePontual}
        onNatureza={handleNatureza}
        onOrcamento={handleOrcamento}
      />
    );
  } else if (route.type === 'aion') {
    main = <AionView aion={aion} financeiro={financeiro} onSalvar={handleAion} onOpen={(id) => go('/note/' + encodeURIComponent(id))} />;
  } else if (route.type === 'planejamento') {
    main = <PlanejamentoView id={route.arg} onIr={(id) => go('/planejamento/' + encodeURIComponent(id))} />;
  } else if (route.type === 'skills') {
    main = <SkillTreeView notes={notes} onOpen={(id) => go('/note/' + encodeURIComponent(id))} />;
  } else if (route.type === 'graph') {
    main = <GraphView data={graph} onSelect={(id) => go('/note/' + encodeURIComponent(id))} />;
  } else if (route.type === 'nova') {
    main = (
      <NoteEditor
        mode="new"
        onIndex={applyIndex}
        onDone={(id) => go('/note/' + encodeURIComponent(id))}
        onCancel={() => go('/')}
      />
    );
  } else {
    main = <RoadmapView notes={notes} onOpen={(id) => go('/note/' + encodeURIComponent(id))} onProgress={handleProgress} />;
  }

  return (
    <div className={'app' + (recolhida ? ' lateral-recolhida' : '')}>
      <aside className="sidebar" onMouseOver={mostrarDica} onFocus={mostrarDica} onMouseLeave={() => setDica(null)} onBlur={() => setDica(null)}>
        <div className="lateral-topo">
          <div className="brand">
            <span className="brand-mark">🧠</span>
            <div className="brand-textos">
              <div className="brand-name">Sinapse</div>
              <div className="brand-sub">segundo cérebro · v1</div>
            </div>
          </div>
          <button
            type="button"
            className="lateral-botao"
            onClick={() => setRecolhida((r) => !r)}
            aria-label={recolhida ? 'Abrir a barra lateral' : 'Recolher a barra lateral'}
            aria-expanded={!recolhida}
            title={recolhida ? 'Abrir a barra lateral' : 'Recolher a barra lateral'}
            data-testid="lateral-botao"
          >
            <Icone nome={recolhida ? 'abrir' : 'recolher'} />
          </button>
        </div>
        {/* busca e nova nota numa linha só (L2): o menu inteiro cabe no 1366×768 e no XPS */}
        <div className="search">
          <input ref={campoBusca} placeholder="Buscar…" aria-label="Buscar" value={query} onChange={(e) => onSearchChange(e.target.value)} />
          <button type="button" className="search-nova" onClick={() => go('/nova')} aria-label="Nova nota" title="Nova nota">
            <Icone nome="nova" />
          </button>
        </div>
        {/* barra recolhida: busca e nova nota viram ícones (a busca abre a barra e põe o cursor no campo) */}
        <div className="lateral-acoes">
          <button
            type="button"
            className="nav-item"
            data-rotulo="Buscar"
            aria-label="Buscar"
            onClick={() => {
              setRecolhida(false);
              setTimeout(() => campoBusca.current?.focus(), 0);
            }}
          >
            <span className="nav-ico"><Icone nome="busca" /></span>
          </button>
          <button type="button" className="nav-item nav-nova" data-rotulo="Nova nota" aria-label="Nova nota" onClick={() => go('/nova')}>
            <span className="nav-ico"><Icone nome="nova" /></span>
          </button>
        </div>
        <nav className="nav" aria-label="Menu" ref={rolagemMenu.ref}>
          {GRUPOS_MENU.map((g) => (
            <div className="nav-grupo" key={g.rotulo} role="group" aria-label={g.rotulo}>
              <div className="nav-label">{g.rotulo}</div>
              {g.itens.map((i) => {
                const ativo = i.rotas.includes(route.type);
                return (
                  <a
                    key={i.href}
                    className={'nav-item' + (ativo ? ' active' : '')}
                    href={i.href}
                    data-rotulo={i.rotulo}
                    aria-current={ativo ? 'page' : undefined}
                  >
                    <span className="nav-ico"><Icone nome={i.icone} /></span>
                    <span className="nav-text">{i.rotulo}</span>
                  </a>
                );
              })}
            </div>
          ))}
          <div className="nav-grupo nav-grupo-areas" role="group" aria-label="Áreas">
            <div className="nav-label">Áreas</div>
            {areas.map(([area, count]) => {
              const nome = semEmoji(areaLabel(area));
              const ativo = route.type === 'area' && route.arg === area;
              return (
                <a
                  key={area}
                  className={'nav-item nav-area' + (ativo ? ' active' : '')}
                  href={'#/area/' + encodeURIComponent(area)}
                  data-rotulo={`${nome} · ${count}`}
                  aria-label={`${nome}, ${count} notas`}
                  aria-current={ativo ? 'page' : undefined}
                  style={{ ['--area' as string]: colorForArea(area) }}
                >
                  <span className="nav-ico nav-ico-area"><Icone nome={ICONE_DA_AREA[area?.toLowerCase()] || 'areas'} tamanho={16} /></span>
                  <span className="nav-text">{nome}</span>
                  <span className="nav-count">{count}</span>
                </a>
              );
            })}
          </div>
        </nav>
        {recolhida && dica && (
          <div className="lateral-dica" role="tooltip" style={{ top: dica.y }}>
            {dica.texto}
          </div>
        )}
      </aside>
      <main className="main">{main}</main>
    </div>
  );
}
