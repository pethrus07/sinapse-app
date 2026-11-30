import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { QuadroInfo } from '../types';
import { lerCenaQuadro, lerQuadros, novoQuadro, salvarCenaQuadro } from '../lib/api';
import { carregarFonteDoTexto } from './DesenhoView';
import './planejamento.css';

// Planejamento: os quadros da parede como LOUSA LIVRE (Excalidraw), no estilo Miro. Cada quadro é
// um par no vault (99-MOCS/quadros/<id>.md + .excalidraw). A lousa abre já editável: arrastar,
// redimensionar, escrever, ligar com seta, agrupar. Grava sozinha 1,2 s depois da última mudança
// feita pelo Pedro (o Excalidraw "assentando" ao abrir não conta). Se o arquivo mudou fora do app,
// o servidor responde 409 e a tela pede para recarregar em vez de gravar por cima.

(window as any).EXCALIDRAW_ASSET_PATH = '/excalidraw-ryze/';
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
  if (!cena) return <p className="muted pad">Abrindo o quadro…</p>;
  return (
    <div
      className="plan-tela"
      onPointerDownCapture={() => (mexeu.current = true)}
      onKeyDownCapture={() => (mexeu.current = true)}
    >
      <Suspense fallback={<p className="muted pad">Carregando a lousa…</p>}>
        <Excalidraw
          excalidrawAPI={(a: any) => {
            if (!a || api.current === a) return;
            api.current = a;
            setTimeout(() => a.scrollToContent(undefined, { fitToViewport: true, viewportZoomFactor: 0.8 }), 150);
          }}
          initialData={{ elements: cena.elements, appState: { ...cena.appState, theme: 'light' }, files: cena.files }}
          theme="light"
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

export function PlanejamentoView({ id, onIr }: { id?: string; onIr: (id: string) => void }) {
  const [lista, setLista] = useState<QuadroInfo[] | null>(null);
  const [erroLista, setErroLista] = useState('');
  const [estado, setEstado] = useState<Estado>('salvo');
  const [msg, setMsg] = useState('');
  const [recarga, setRecarga] = useState(0);
  const aberto = lista?.find((q) => q.id === id) || lista?.[0];

  const carregar = useCallback(() => {
    lerQuadros()
      .then((r) => { setLista(r.quadros); setErroLista(''); })
      .catch((e) => setErroLista(String(e.message || e)));
  }, []);
  useEffect(carregar, [carregar]);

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
  return (
    <div className="planejamento">
      <div className="plan-topo">
        <div>
          <h1 className="page-title">🧩 Planejamento</h1>
          <p className="muted small">Quadros livres: arraste, escreva, ligue com setas. Tudo grava sozinho no vault.</p>
        </div>
        <div className="plan-acoes">
          <button className="plan-btn" onClick={() => criar()}>＋ Quadro novo</button>
          {aberto?.temCena && <button className="plan-btn" onClick={() => criar(aberto.id)}>Duplicar este</button>}
        </div>
      </div>

      {erroLista && <div className="plan-erro">Não consegui ler os quadros ({erroLista}). O app precisa estar rodando pelo `npm run dev`.</div>}
      {lista && (
        <div className="plan-abas" role="tablist" aria-label="Quadros">
          {lista.map((q) => (
            <button
              key={q.id}
              role="tab"
              aria-selected={q.id === aberto?.id}
              className={'plan-aba' + (q.id === aberto?.id ? ' ativa' : '') + (q.status !== 'ativo' ? ' antigo' : '')}
              onClick={() => onIr(q.id)}
            >
              <b>{q.titulo}</b>
              <span>{q.status === 'ativo' ? 'em uso' : 'anterior'}{q.periodo ? ` · ${q.periodo}` : ''}</span>
            </button>
          ))}
          {!lista.length && <div className="muted">Nenhum quadro ainda. Crie o primeiro.</div>}
        </div>
      )}

      {aberto && (
        <div className="plan-status">
          <span className={'plan-estado plan-' + estado}>{rotulo}</span>
          {msg && estado === 'erro' && <span className="plan-erro-msg">{msg}</span>}
          {estado === 'erro' && /mudou fora/.test(msg) && (
            <button className="plan-btn" onClick={() => { setEstado('salvo'); setMsg(''); setRecarga((n) => n + 1); }}>Recarregar</button>
          )}
          <span className="muted small plan-arquivo">{aberto.rel.replace(/\.md$/, '.excalidraw')}</span>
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
    </div>
  );
}
