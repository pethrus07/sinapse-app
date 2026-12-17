import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { QuadroInfo } from '../types';
import { lerCenaQuadro, lerQuadros, novoQuadro, salvarCenaQuadro } from '../lib/api';
import { calcarLacoDoLaser } from '../lib/excalidrawSemLaco';
import { CabecalhoPagina } from './CabecalhoPagina';
import { carregarFonteDoTexto } from './DesenhoView';
import './planejamento.css';

// Planejamento: os quadros da parede como LOUSA LIVRE (Excalidraw), no estilo Miro. Cada quadro é
// um par no vault (99-MOCS/quadros/<id>.md + .excalidraw). A lousa abre já editável: arrastar,
// redimensionar, escrever, ligar com seta, agrupar. Grava sozinha 1,2 s depois da última mudança
// feita pelo Pedro (o Excalidraw "assentando" ao abrir não conta). Se o arquivo mudou fora do app,
// o servidor responde 409 e a tela pede para recarregar em vez de gravar por cima.

(window as any).EXCALIDRAW_ASSET_PATH = '/excalidraw-ryze/';
// lousa parada não pede quadro ao navegador (o laço do laser do Excalidraw 0.17 pedia 60 por segundo)
calcarLacoDoLaser();
const CHAVE_ULTIMO = 'sinapse.planejamento.ultimo';
const Excalidraw = lazy(() => import('@excalidraw/excalidraw').then((m) => ({ default: m.Excalidraw })));

type Estado = 'salvo' | 'pendente' | 'salvando' | 'erro';

function assinatura(els: readonly any[] = []) {
  return els
    .filter((e) => !e.isDeleted)
    .map((e) => (e.type === 'text' ? `${e.id}:${e.originalText ?? e.text}:${Math.round(e.x)},${Math.round(e.y)}` : e.id + ':' + e.version))
    .join('|');
}

function Lousa({ q, onEstado }: { q: QuadroInfo; onEstado: (e: Estado, msg?: string) => void }) {
  const [cena, setCena] = useState<any>(null);
  const [erro, setErro] = useState('');
  const api = useRef<any>(null);
  const versao = useRef<string | null>(null);
  const base = useRef('');
  const mexeu = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const pendente = useRef(false);
  // 30/11/2026: o cronômetro da gravação sobrevivia à troca de quadro e lia a lousa já desmontada
  // (0 elementos), gravando o quadro VAZIO por cima. Agora: só se grava o que o onChange entregou
  // enquanto a lousa estava viva (`ultimos`), o cronômetro morre junto com a lousa, e quadro que
  // abriu com conteúdo nunca é gravado vazio (o servidor também recusa).
  const viva = useRef(true);
  const ultimos = useRef<{ elements: readonly any[]; fundo?: string; files?: any } | null>(null);
  const abriuCom = useRef(0);

  useEffect(() => {
    let vivo = true;
    Promise.all([lerCenaQuadro(q.id), carregarFonteDoTexto()])
      .then(([r]) => {
        if (!vivo) return;
        versao.current = r.versao;
        abriuCom.current = (r.cena?.elements || []).filter((e: any) => !e.isDeleted).length;
        setCena(r.cena);
        onEstado('salvo');
      })
      .catch((e) => vivo && setErro(String(e.message || e)));
    return () => {
      vivo = false;
    };
  }, [q.id]);

  const gravar = useCallback(async () => {
    window.clearTimeout(timer.current);
    const u = ultimos.current;
    if (!u || !pendente.current) return;
    pendente.current = false;
    const vivos = u.elements.filter((e: any) => !e.isDeleted);
    if (!vivos.length && abriuCom.current > 0) {
      onEstado('erro', 'o quadro ficou vazio; não gravei por segurança (recarregue a página)');
      return;
    }
    onEstado('salvando');
    try {
      const r = await salvarCenaQuadro(q.id, { elements: u.elements, appState: { viewBackgroundColor: u.fundo || '#ffffff' }, files: u.files || {} }, versao.current);
      versao.current = r.versao;
      base.current = assinatura(u.elements);
      abriuCom.current = vivos.length;
      if (viva.current) onEstado('salvo');
    } catch (e: any) {
      if (viva.current) onEstado('erro', String(e.message || e));
    }
  }, [q.id]);

  // sair do quadro: o cronômetro morre e, se havia mudança, grava a última cena VISTA viva
  useEffect(() => {
    viva.current = true;
    return () => {
      viva.current = false;
      window.clearTimeout(timer.current);
      if (pendente.current) void gravar();
    };
  }, [gravar]);

  if (erro) return <div className="plan-erro">Não abriu o quadro: {erro}</div>;
  // L9: a lousa é escura desde o primeiro quadro (antes: retângulo branco com "Loading scene…").
  // O tema escuro do Excalidraw é só aparência (filtro na tela): a cena gravada não muda.
  const abrindo = <p className="plan-abrindo">Abrindo o quadro…</p>;
  if (!cena) return <div className="plan-tela plan-tela-vazia">{abrindo}</div>;
  return (
    <div
      className="plan-tela"
      onPointerDownCapture={() => (mexeu.current = true)}
      onKeyDownCapture={() => (mexeu.current = true)}
    >
      {abrindo}
      <Suspense fallback={null}>
        <Excalidraw
          excalidrawAPI={(a: any) => {
            if (!a || api.current === a) return;
            api.current = a;
            setTimeout(() => a.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.8 }), 150);
          }}
          initialData={{ elements: cena.elements, appState: { ...cena.appState, theme: 'dark' }, files: cena.files }}
          theme="dark"
          langCode="pt-BR"
          onChange={(els: readonly any[], appState: any, files: any) => {
            if (!viva.current) return; // a lousa desmontando também chama onChange, com a cena vazia
            ultimos.current = { elements: els, fundo: appState?.viewBackgroundColor, files };
            const a = assinatura(els);
            if (!base.current || !mexeu.current) {
              base.current = a;
              return;
            }
            if (a === base.current) return;
            pendente.current = true;
            onEstado('pendente');
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => void gravar(), 1200);
          }}
        />
      </Suspense>
    </div>
  );
}

// L9 (P4): sem id na rota, abre o último quadro usado; senão o primeiro em uso que não seja de teste
function quadroPadrao(lista: QuadroInfo[]): QuadroInfo | undefined {
  let ultimo: string | null = null;
  try {
    ultimo = localStorage.getItem(CHAVE_ULTIMO);
  } catch {
    /* sem localStorage: segue o padrão */
  }
  return (
    lista.find((q) => q.id === ultimo) ||
    lista.find((q) => q.status === 'ativo' && !/\bteste\b/i.test(q.titulo)) ||
    lista.find((q) => q.status === 'ativo') ||
    lista[0]
  );
}

export function PlanejamentoView({ id, onIr }: { id?: string; onIr: (id: string) => void }) {
  const [lista, setLista] = useState<QuadroInfo[] | null>(null);
  const [erroLista, setErroLista] = useState('');
  const [estado, setEstado] = useState<Estado>('salvo');
  const [msg, setMsg] = useState('');
  const [recarga, setRecarga] = useState(0);
  const aberto = (id && lista?.find((q) => q.id === id)) || (lista ? quadroPadrao(lista) : undefined);

  const carregar = useCallback(() => {
    lerQuadros()
      .then((r) => { setLista(r.quadros); setErroLista(''); })
      .catch((e) => setErroLista(String(e.message || e)));
  }, []);
  useEffect(carregar, [carregar]);
  useEffect(() => {
    if (!aberto) return;
    try {
      localStorage.setItem(CHAVE_ULTIMO, aberto.id);
    } catch {
      /* sem localStorage */
    }
  }, [aberto?.id]);

  async function criar(base?: string) {
    const titulo = window.prompt(base ? 'Título da cópia:' : 'Título do quadro novo:', base ? `${aberto?.titulo} (cópia)` : '');
    if (!titulo) return;
    try {
      const r = await novoQuadro(titulo, base);
      const l = await lerQuadros();
      setLista(l.quadros);
      onIr(r.id);
    } catch (e: any) {
      setMsg(String(e.message || e));
      setEstado('erro');
    }
  }

  const rotulo = { salvo: 'salvo no vault', pendente: 'editando…', salvando: 'salvando…', erro: 'não salvou' }[estado];
  const emUso = lista?.filter((q) => q.status === 'ativo') || [];
  const anteriores = lista?.filter((q) => q.status !== 'ativo') || [];
  const opcao = (q: QuadroInfo) => (
    <option key={q.id} value={q.id}>
      {q.titulo}{q.periodo ? ` · ${q.periodo}` : ''}
    </option>
  );

  // L9 (P2/P3): cabeçalho padrão; o seletor compacto (nome do quadro ▾) é o título e a lousa ganha a
  // altura que os cartões dos quadros ocupavam. Duplicar, caminho do arquivo e o texto do estado vão
  // para "Mais opções"; à vista fica só um ponto ao lado do nome.
  const titulo = aberto ? (
    <span className="plan-titulo">
      <span className="plan-seletor">
        <select
          aria-label="Quadro aberto"
          value={aberto.id}
          onChange={(e) => onIr(e.target.value)}
        >
          {emUso.length > 0 && <optgroup label="Em uso">{emUso.map(opcao)}</optgroup>}
          {anteriores.length > 0 && <optgroup label="Anteriores">{anteriores.map(opcao)}</optgroup>}
        </select>
        <span className="plan-seletor-nome" aria-hidden="true">{aberto.titulo}</span>
        <span className="plan-seletor-seta" aria-hidden="true">▾</span>
      </span>
      <span className={'plan-ponto plan-ponto-' + estado} role="status" aria-label={rotulo} title={rotulo} />
    </span>
  ) : (
    'Planejamento'
  );

  return (
    <div className="planejamento">
      <CabecalhoPagina
        eyebrow="Planejamento"
        titulo={titulo}
        acao={<button className="btn primary plan-novo" onClick={() => criar()}>+ Quadro novo</button>}
        maisOpcoes={
          <>
            <p>Quadros livres: arraste, escreva, ligue com setas. Tudo grava sozinho no vault.</p>
            {aberto && (
              <>
                <p>
                  Estado: <b className={'plan-estado-txt plan-' + estado}>{rotulo}</b>
                  {aberto.status !== 'ativo' && ' · quadro anterior'}
                </p>
                <p className="plan-arquivo">{aberto.rel.replace(/\.md$/, '.excalidraw')}</p>
              </>
            )}
            {aberto?.temCena && (
              <button className="btn" onClick={() => criar(aberto.id)}>Duplicar este quadro</button>
            )}
          </>
        }
      />

      {erroLista && <div className="plan-erro">Não consegui ler os quadros ({erroLista}). O app precisa estar rodando pelo `npm run dev`.</div>}
      {lista && !lista.length && <div className="muted">Nenhum quadro ainda. Crie o primeiro.</div>}
      {aberto && estado === 'erro' && (
        <div className="plan-status">
          <span className="plan-erro-msg">Não salvou{msg ? `: ${msg}` : ''}</span>
          {/mudou fora/.test(msg) && (
            <button className="btn" onClick={() => { setEstado('salvo'); setMsg(''); setRecarga((n) => n + 1); }}>Recarregar</button>
          )}
        </div>
      )}
      {aberto && !aberto.temCena && <div className="plan-erro">Este quadro não tem desenho ({aberto.rel}).</div>}
      {aberto?.temCena && (
        <Lousa
          key={aberto.id + ':' + recarga}
          q={aberto}
          onEstado={(e, m) => { setEstado(e); setMsg(m || ''); }}
        />
      )}
      {!lista && !erroLista && <div className="plan-tela plan-tela-vazia"><p className="plan-abrindo">Abrindo o quadro…</p></div>}
    </div>
  );
}
