import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { scaleTime } from 'd3';
import {
  ATALHOS_RESPOSTA,
  RESPOSTA_MAX,
  abrirSessao,
  resolverPedido,
  responderPedido,
  type CartaoSessao,
  type PedidoMestra,
  fmtQuando,
  lerMestra,
  nomeDaSessao,
  rotuloTipo,
  temId,
  type FrenteMestra,
  type Mestra,
  type SessaoMestra,
} from '../lib/mestra';
import {
  CHAVE_CONCLUIDO_ABERTO,
  COLUNAS,
  CONCLUIDOS_A_VISTA,
  COR_ESTADO,
  blocoDoPedido,
  COR_RESPONDIDO,
  COR_VENCIDO,
  ROTULO_COLUNA,
  ROTULO_SELO,
  VISTAS,
  DICA_PERMISSAO,
  ROTULO_PERMISSAO,
  colunaDoEstado,
  colunasDoQuadro,
  concluidosDoQuadro,
  corDaFrente,
  frentesDoMapa,
  hashDaVista,
  layoutMapa,
  linhaDoDia,
  orbita,
  rotuloAguarda,
  rotuloCurto,
  seloDePermissao,
  vistaDoHash,
  type BlocoQuadro,
  type Coluna,
  type ItemConcluido,
  type Vista,
} from '../lib/mestraVistas';
import { EVENTO_ABRIR_PEDIDOS, ROTULO_PEDIDO, horaDoPedido, mensagemEditada, pedidosDoQuadro, textoCurto } from '../lib/mestraPedidos';
import type { PedidoPedro } from '../lib/mestra';
import { CaixaPedidos, MensagemDoPedido } from './MestraPedidos';
import { RolaX } from './RolaX';

// Aba "Sessões" de #/frentes: todas as sessões do Claude de uma olhada, em três vistas no mesmo lugar
// (pedido do Pedro em 16/12/2026: "uma forma visual mesmo", Kanban e Mapa primeiro):
//   Quadro (padrão, #/frentes/sessoes)        5 colunas: Sua ação · Andando · Aguardando terceiros · Parado ·
//                                             Concluído hoje (recolhida até o Pedro abrir; escolha no localStorage)
//   Mapa (#/frentes/sessoes/mapa)             o Pedro no centro, as frentes em volta (posição fixa)
//   Linha do dia (#/frentes/sessoes/linha)    quando cada sessão trabalhou e quando passou a esperar
// Clique num bloco ou nó abre a gaveta lateral: os pedidos ("Abrir sessão", "Já resolvi") e o "agora".
// Cada pedido se responde ali mesmo (Sim, Não, atalhos ou texto curto): a resposta vai para
// ~/.sinapse/mestra/respostas.jsonl, a sessão mestra entrega à sessão dona e o pedido fica
// Pedido respondido deixa de esperar o Pedro: o bloco vai para Andando ("fazendo o que você pediu") até a
// sessão fechar com --resolvido (aí entra no "feito hoje"); 30 min sem fechar, volta para Esperando você
// em âmbar mais fraco ("sua resposta ainda não foi executada").
// "Pedir à mestra" no topo das três vistas (MestraPedidos.tsx): um botão compacto com o contador dos pedidos em aberto;
// abre uma gaveta com o campo e a lista dos pedidos do Pedro. A mestra recebe pelo vigia (respostas.mjs --vigiar).
// Pedido de ENVIO ("Mando ...?") mostra na gaveta o destino e o texto COMPLETO da mensagem (rolagem), com Sim, Não e
// Editar: o texto editado volta junto da resposta (`texto_editado`). Sem texto anexado, a gaveta marca "texto não anexado".
// Pedido de PERMISSÃO do Claude Code ("Permissão pedida na aba") não tem resposta aqui: só "Abrir sessão" e a dica.
// Regra de UI do Pedro: essencial à vista, o resto na gaveta; um sinal por informação; sem texto longo.
// Cada pedido é da SUA frente (a frente da sessão vem do mapa e não muda): o bloco mostra só pedidos da frente dele.
// Pedido que a mestra abre em nome de outra frente aparece no bloco DA FRENTE, com o selo "pela mestra"; a gaveta diz
// a frente, a sessão que pediu e de onde veio.

const ATUALIZA_MS = 15_000;

type Gaveta = { tipo: 'sessao'; id: string } | { tipo: 'frente'; id: string } | null;

export function MestraSessoes() {
  const [dados, setDados] = useState<Mestra | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [vista, setVista] = useState<Vista>(() => vistaDoHash(window.location.hash));
  const [gaveta, setGaveta] = useState<Gaveta>(null);

  const carregar = useCallback(async () => {
    try {
      setDados(await lerMestra());
      setErro('');
    } catch (e) {
      setErro('Não deu para ler as sessões: ' + (e as Error).message);
    }
  }, []);

  useEffect(() => {
    carregar();
    const t = setInterval(() => {
      if (!document.hidden) carregar();
    }, ATUALIZA_MS);
    const foco = () => carregar();
    const hash = () => setVista(vistaDoHash(window.location.hash));
    window.addEventListener('focus', foco);
    window.addEventListener('hashchange', hash);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', foco);
      window.removeEventListener('hashchange', hash);
    };
  }, [carregar]);

  async function abrirPor(frente: string, frenteNome: string, sessao?: string, conta?: string) {
    setOcupado(true);
    setAviso('');
    try {
      const r = await abrirSessao(frente, sessao && ehId(sessao) ? sessao : undefined, conta || undefined);
      const oque = r.nova ? 'uma sessão nova' : 'a sessão';
      setAviso(
        `${r.simulado ? 'Simulado: abriria' : 'Abri'} ${oque} de ${frenteNome} no VS Code (${r.conta === 'conta2' ? 'conta 2' : 'conta principal'}).` +
          (r.avisos.length ? ' ' + r.avisos.join(' ') : ''),
      );
    } catch (e) {
      setAviso('Não deu para abrir: ' + (e as Error).message);
    } finally {
      setOcupado(false);
    }
  }
  const abrir = (f: FrenteMestra, s?: SessaoMestra) => abrirPor(f.id, f.nome, s && temId(s) ? s.sessao : undefined, s?.conta);

  async function resolver(p: PedidoMestra) {
    setOcupado(true);
    try {
      await resolverPedido(p.id);
      await carregar();
    } catch (e) {
      setAviso('Não deu para marcar: ' + (e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  async function responder(p: PedidoMestra, resposta: string, textoEditado?: string): Promise<boolean> {
    setOcupado(true);
    setAviso('');
    try {
      await responderPedido(p.id, resposta, textoEditado);
      await carregar();
      return true;
    } catch (e) {
      setAviso('Não deu para responder: ' + (e as Error).message);
      return false;
    } finally {
      setOcupado(false);
    }
  }

  if (!dados) {
    return <p className="fr-leitura">{erro || 'Lendo as sessões…'}</p>;
  }

  const { esperando } = dados.painel;
  const cor = (frente: string) => corDaFrente(frente, dados.frentes);
  const quadro = colunasDoQuadro(dados.painel);

  // L12 (S1): uma unidade só. O título conta pedidos; o resumo diz em quantas frentes e não repete "esperando"
  const titulo =
    esperando.length === 0 ? 'Nada espera você' : esperando.length === 1 ? '1 pedido espera você' : `${esperando.length} pedidos esperam você`;
  const concluidos = concluidosDoQuadro(dados.painel, dados.pedidos);
  const meus = pedidosDoQuadro(dados.pedidos);
  // "2 esperando você · 3 andando · 1 aguardando terceiros · 1 parada · 9 concluídos hoje"
  const conta: Record<Coluna, number> = {
    esperando: quadro.esperando.length,
    andando: quadro.andando.length + meus.andando.length,
    aguardando: quadro.aguardando.length,
    parado: quadro.parado.length,
    concluido: concluidos.length,
  };
  const frase: Record<Coluna, (n: number) => string> = {
    esperando: () => {
      const f = new Set(quadro.esperando.map((b) => b.sessao.frente)).size;
      return `em ${f} ${f === 1 ? 'frente' : 'frentes'}`;
    },
    andando: (n) => `${n} andando`,
    aguardando: (n) => `${n} aguardando terceiros`,
    parado: (n) => `${n} ${n === 1 ? 'parada' : 'paradas'}`,
    concluido: (n) => `${n} ${n === 1 ? 'concluído' : 'concluídos'} hoje`,
  };
  const resumo = COLUNAS.filter((c) => conta[c]).map((c) => frase[c](conta[c]));

  return (
    <div className="ms mv" data-testid="mestra">
      <div className="mv-topo">
        <header className="fr-head mv-head">
          <h1 className="rm-title">{titulo}</h1>
          <p className="fr-leitura">{resumo.length ? resumo.join(' · ') : 'Nenhuma sessão hoje'}</p>
          {erro && <p className="fr-erro">{erro}</p>}
          {aviso && (
            <p className="fr-erro" data-testid="mestra-aviso">
              {aviso}
            </p>
          )}
        </header>
        <CaixaPedidos
          frentes={dados.frentes.filter((f) => f.id !== 'sem-frente').map((f) => ({ id: f.id, nome: f.nome }))}
          pedidos={dados.pedidos}
          aoMudar={carregar}
        />
      </div>

      <div className="mv-barra">
        <nav className="mv-vistas" role="tablist" aria-label="Vista">
          {VISTAS.map((v) => (
            <button
              key={v.id}
              role="tab"
              aria-selected={vista === v.id}
              className={'mv-vista' + (vista === v.id ? ' ativa' : '')}
              onClick={() => {
                window.location.hash = hashDaVista(v.id);
              }}
            >
              {v.rotulo}
            </button>
          ))}
        </nav>
        {/* L12 (S5): a legenda se aprende uma vez: fica atrás do "?" */}
        {vista !== 'quadro' && (
          <details className="mv-legenda-dica">
            <summary aria-label="Legenda" title="Legenda">?</summary>
            <Legenda linha={vista === 'linha'} />
          </details>
        )}
      </div>

      {vista === 'quadro' && (
        <Quadro
          colunas={quadro}
          meus={meus}
          concluidos={concluidos}
          cor={cor}
          nomeDaFrente={(id) => dados.frentes.find((f) => f.id === id)?.nome || id}
          onAbrir={(s) => setGaveta({ tipo: 'sessao', id: s })}
        />
      )}
      {vista === 'mapa' && <Mapa dados={dados} onAbrir={(f) => setGaveta({ tipo: 'frente', id: f })} />}
      {vista === 'linha' && <Linha dados={dados} cor={cor} onAbrir={(s) => setGaveta({ tipo: 'sessao', id: s })} />}

      <details className="fr-mais mv-mais">
        <summary>Mais · todas as frentes ({dados.frentes.length})</summary>
        <section className="fr-lista" aria-label="Frentes">
          <ul>
            {dados.frentes.map((f) => (
              <LinhaFrente key={f.id} f={f} ocupado={ocupado} onAbrir={abrir} />
            ))}
          </ul>
        </section>
      </details>

      {gaveta && (
        <GavetaLateral
          gaveta={gaveta}
          dados={dados}
          cor={cor}
          ocupado={ocupado}
          onFechar={() => setGaveta(null)}
          onAbrir={abrirPor}
          onResolver={resolver}
          onResponder={responder}
        />
      )}
    </div>
  );
}

const ehId = (s: string) => /^[0-9a-f]{8}/i.test(s);

function Legenda({ linha }: { linha?: boolean }) {
  return (
    <ul className="mv-legenda" aria-label="Legenda">
      {linha ? (
        <>
          <li>
            <span className="mv-leg-bloco" aria-hidden="true" /> trabalhando
          </li>
          <li>
            <span className="mv-leg-ponto mv-leg-toque" aria-hidden="true" /> parou
          </li>
          <li>
            <span className="mv-leg-losango" aria-hidden="true" /> passou a esperar você
          </li>
          <li>
            <span className="mv-leg-ponto mv-leg-respondido" aria-hidden="true" /> você respondeu
          </li>
          <li>
            <span className="mv-leg-aguarda" aria-hidden="true" /> passou a aguardar terceiros
          </li>
        </>
      ) : (
        COLUNAS.map((c) => (
          <li key={c}>
            <span className="mv-leg-ponto" style={{ background: COR_ESTADO[c] }} aria-hidden="true" />
            {c === 'esperando' ? 'sua ação' : c === 'concluido' ? 'concluído' : ROTULO_COLUNA[c].toLowerCase()}
          </li>
        ))
      )}
    </ul>
  );
}

/** Ícone de estado: andando = triângulo, parada = pausa, fechada = quadrado, aguardando = ampulheta, concluída = visto.
    Esperando é o número. */
function IconeEstado({ estado }: { estado: CartaoSessao['estado'] }) {
  const c = COR_ESTADO[colunaDoEstado(estado)];
  const rotulo =
    estado === 'trabalhando'
      ? 'andando'
      : estado === 'fechada'
        ? 'fechada'
        : estado === 'esperando'
          ? 'esperando você'
          : estado === 'aguardando'
            ? 'aguardando terceiros'
            : estado === 'concluida'
              ? 'concluída'
              : 'parada';
  return (
    <svg className="mv-icone" width="14" height="14" viewBox="0 0 14 14" role="img" aria-label={rotulo}>
      {estado === 'trabalhando' && <path d="M3 1.5 L12.5 7 L3 12.5 Z" fill={c} />}
      {estado === 'parada' && (
        <>
          <rect x="2.5" y="2" width="3" height="10" rx="1" fill={c} />
          <rect x="8.5" y="2" width="3" height="10" rx="1" fill={c} />
        </>
      )}
      {estado === 'fechada' && <rect x="2.5" y="2.5" width="9" height="9" rx="1.5" fill={c} />}
      {estado === 'esperando' && <circle cx="7" cy="7" r="5" fill={c} />}
      {estado === 'aguardando' && <path d="M3 1.5 H11 L7 7 L11 12.5 H3 L7 7 Z" fill={c} />}
      {estado === 'concluida' && <path d="M2 7.5 L5.5 11 L12 3.5" fill="none" stroke={c} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

/* ---------- Quadro ---------- */

function Quadro({
  colunas,
  meus,
  concluidos,
  cor,
  nomeDaFrente,
  onAbrir,
}: {
  colunas: Record<Coluna, BlocoQuadro[]>;
  meus: { andando: PedidoPedro[] };
  concluidos: ItemConcluido[];
  cor: (f: string) => string;
  nomeDaFrente: (id: string) => string;
  onAbrir: (sessao: string) => void;
}) {
  // "Concluído hoje" fica recolhida por padrão (pedido do Pedro, 16/12/2026); a escolha fica no localStorage
  const [aberto, setAberto] = useState<boolean>(() => {
    try {
      return localStorage.getItem(CHAVE_CONCLUIDO_ABERTO) === '1';
    } catch {
      return false;
    }
  });
  const alternar = () => {
    const novo = !aberto;
    setAberto(novo);
    try {
      localStorage.setItem(CHAVE_CONCLUIDO_ABERTO, novo ? '1' : '0');
    } catch {
      /* sem localStorage: vale só nesta tela */
    }
  };
  return (
    <RolaX className={'mv-quadro' + (aberto ? ' concluido-aberto' : '')} testid="mv-quadro" setas="colunas" deps={[aberto]}>
      {COLUNAS.map((c) => {
        if (c === 'concluido')
          return <ColunaConcluido key={c} itens={concluidos} aberto={aberto} onAlternar={alternar} cor={cor} nomeDaFrente={nomeDaFrente} onAbrir={onAbrir} />;
        // os pedidos do Pedro à mestra em aberto entram como cartões em Andando (os feitos hoje, em Concluído hoje)
        const pedidos = c === 'andando' ? meus.andando : [];
        const total = colunas[c].length + pedidos.length;
        return (
          <section key={c} className={`mv-coluna mv-col-${c}`} aria-label={ROTULO_COLUNA[c]} data-testid={`mv-coluna-${c}`}>
            <h2 className="mv-col-titulo">
              <span className="mv-leg-ponto" style={{ background: COR_ESTADO[c] }} aria-hidden="true" />
              {ROTULO_COLUNA[c]}
              <span className="mv-col-conta">{total}</span>
            </h2>
            {total === 0 ? (
              <p className="mv-vazio">{c === 'esperando' ? 'Nada espera você' : c === 'aguardando' ? 'Ninguém de fora' : 'Nenhuma'}</p>
            ) : (
              <ul className="mv-blocos">
                {pedidos.map((p) => (
                  <li key={'pedido-' + p.id}>
                    <CartaoPedido p={p} frente={p.frente ? nomeDaFrente(p.frente) : ''} cor={p.frente ? cor(p.frente) : 'var(--accent)'} />
                  </li>
                ))}
                {colunas[c].map((b) => (
                  <li key={b.sessao.sessao}>
                    <Bloco b={b} coluna={c} cor={cor(b.sessao.frente)} onAbrir={() => onAbrir(b.sessao.sessao)} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </RolaX>
  );
}

/** Coluna "Concluído hoje": recolhida = só o título com a contagem (faixa estreita); aberta = cartões compactos, o mais
    recente primeiro, 8 à vista e "mais N" para o resto. */
function ColunaConcluido({
  itens,
  aberto,
  onAlternar,
  cor,
  nomeDaFrente,
  onAbrir,
}: {
  itens: ItemConcluido[];
  aberto: boolean;
  onAlternar: () => void;
  cor: (f: string) => string;
  nomeDaFrente: (id: string) => string;
  onAbrir: (sessao: string) => void;
}) {
  const [todos, setTodos] = useState(false);
  const rotulo = ROTULO_COLUNA.concluido;
  if (!aberto)
    return (
      <section className="mv-coluna mv-col-concluido recolhida" aria-label={rotulo} data-testid="mv-coluna-concluido" data-aberta="nao">
        <button className="mv-recolhida" onClick={onAlternar} aria-expanded={false} data-testid="mv-concluido-alternar" title={`Abrir ${rotulo.toLowerCase()}`}>
          <span className="mv-leg-ponto" style={{ background: COR_ESTADO.concluido }} aria-hidden="true" />
          <span className="mv-recolhida-texto">
            {rotulo} · {itens.length}
          </span>
        </button>
      </section>
    );
  const vistos = todos ? itens : itens.slice(0, CONCLUIDOS_A_VISTA);
  return (
    <section className="mv-coluna mv-col-concluido" aria-label={rotulo} data-testid="mv-coluna-concluido" data-aberta="sim">
      <h2 className="mv-col-titulo">
        <button className="mv-col-alternar" onClick={onAlternar} aria-expanded={true} data-testid="mv-concluido-alternar" title="Recolher">
          <span className="mv-leg-ponto" style={{ background: COR_ESTADO.concluido }} aria-hidden="true" />
          {rotulo}
          <span className="mv-col-conta">{itens.length}</span>
          <span className="mv-col-recolher" aria-hidden="true">
            ‹
          </span>
        </button>
      </h2>
      {itens.length === 0 ? (
        <p className="mv-vazio">Nada concluído ainda</p>
      ) : (
        <>
          <ul className="mv-blocos mv-concluidos">
            {vistos.map((it) => {
              const frente = it.frenteNome || (it.frente ? nomeDaFrente(it.frente) : '');
              const origem = it.tipo === 'meu' ? 'Seu pedido' + (frente ? ' · ' + rotuloCurto(frente, 16) : '') : rotuloCurto(frente, 18) + (it.sessaoNome ? ' · ' + it.sessaoNome : '');
              const abre = () => (it.tipo === 'meu' ? window.dispatchEvent(new Event(EVENTO_ABRIR_PEDIDOS)) : onAbrir(it.sessao));
              return (
                <li key={it.chave}>
                  <button
                    className="mv-concluido"
                    style={{ ['--mv-frente' as string]: it.frente ? cor(it.frente) : 'var(--accent)' }}
                    onClick={abre}
                    data-testid="mv-concluido"
                    data-tipo={it.tipo}
                    title={it.inteiro || it.texto}
                    aria-label={`${origem}, ${it.tipo === 'resolvido' ? 'pedido resolvido' : it.tipo === 'sessao' ? 'sessão concluída' : 'feito'} às ${horaDoPedido(it.ts)}: ${textoCurto(it.texto, 120)}`}
                  >
                    <span className="mv-concluido-topo">
                      <span className="mv-concluido-origem">{origem}</span>
                      <span className="mv-concluido-hora">{horaDoPedido(it.ts)}</span>
                    </span>
                    <span className="mv-concluido-texto">
                      {it.tipo === 'resolvido' ? 'resolvido: ' : ''}
                      {textoCurto(it.texto, 110)}
                    </span>
                    {it.resposta && <span className="mv-concluido-resposta">você: {textoCurto(it.resposta, 60)}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          {itens.length > CONCLUIDOS_A_VISTA && (
            <button className="mv-mais-itens" onClick={() => setTodos(!todos)} aria-expanded={todos} data-testid="mv-concluido-mais">
              {todos ? 'mostrar menos' : `mais ${itens.length - CONCLUIDOS_A_VISTA}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** Um pedido do Pedro à mestra como cartão do Quadro. Clique abre a gaveta "Pedir à mestra". */
function CartaoPedido({ p, frente, cor }: { p: PedidoPedro; frente: string; cor: string }) {
  const estado = ROTULO_PEDIDO[p.estado];
  return (
    <button
      className="mv-bloco mv-bloco-pedido com-selo"
      style={{ ['--mv-frente' as string]: cor }}
      onClick={() => window.dispatchEvent(new Event(EVENTO_ABRIR_PEDIDOS))}
      data-testid="mv-pedido-pedro"
      data-estado={p.estado}
      aria-label={`Seu pedido à mestra, ${estado}${frente ? ', ' + frente : ''}: ${textoCurto(p.texto, 120)}`}
      title={p.texto}
    >
      <span className="mv-bloco-frente">Seu pedido{frente ? ' · ' + rotuloCurto(frente, 18) : ''}</span>
      <span className="mv-bloco-nome">{textoCurto(p.texto, 140)}</span>
      <span className="mv-selos">
        <span className={'mv-selo mv-selo-pedido-' + p.estado}>
          {estado} · {horaDoPedido(p.estadoTs || p.ts)}
        </span>
      </span>
      {p.resposta && <span className="mv-bloco-resposta">{textoCurto(p.resposta, 120)}</span>}
    </button>
  );
}

function Bloco({ b, coluna, cor, onAbrir }: { b: BlocoQuadro; coluna: Coluna; cor: string; onAbrir: () => void }) {
  const s = b.sessao;
  const n = b.pedidos.length;
  // o selo vem do servidor; o quadro deduz o mesmo dos pedidos (vale também para dado de antes do selo)
  const selo = coluna === 'esperando' ? (b.vencido ? 'nao-executada' : '') : coluna === 'andando' && b.respondidos.length ? 'fazendo' : '';
  const permissao = coluna === 'esperando' ? seloDePermissao(b) : '';
  return (
    <button
      className={'mv-bloco' + (selo || b.pelaMestra > 0 || permissao || (coluna === 'aguardando' && (s.aguarda || []).length) ? ' com-selo' : '')}
      style={{ ['--mv-frente' as string]: cor }}
      onClick={onAbrir}
      data-testid="mv-bloco"
      data-selo={selo || undefined}
      aria-label={`${s.nome}, ${s.frenteNome}${n ? `, ${n} ${n === 1 ? 'pedido' : 'pedidos'}` : ''}${coluna === 'aguardando' ? (s.aguarda || []).map((x) => ', ' + rotuloAguarda(x.texto) + ' desde ' + horaDoPedido(x.desde)).join('') : ''}${selo ? ', ' + ROTULO_SELO[selo] : ''}${b.pelaMestra ? ', pela mestra' : ''}${permissao ? ', ' + permissao.toLowerCase() : ''}`}
      title={s.titulo || s.nome}
    >
      <span className="mv-bloco-frente">{rotuloCurto(s.frenteNome, 22)}</span>
      <span className="mv-bloco-nome">{s.nome}</span>
      {coluna === 'aguardando' && (s.aguarda || []).length > 0 && (
        <span className="mv-aguarda" data-testid="mv-aguarda">
          {(s.aguarda || []).map((x, i) => (
            <span key={i} className="mv-aguarda-linha" title={x.inteiro || undefined}>
              {rotuloAguarda(x.texto)}
              <span className="mv-aguarda-desde"> · desde {horaDoPedido(x.desde)}</span>
            </span>
          ))}
        </span>
      )}
      {(selo || b.pelaMestra > 0 || permissao) && (
        <span className="mv-selos">
          {permissao && (
            <span className="mv-selo mv-selo-permissao" data-testid="mv-permissao">
              {permissao}
            </span>
          )}
          {selo && (
            <span className={'mv-selo mv-selo-' + selo} data-testid="mv-selo">
              {ROTULO_SELO[selo]}
            </span>
          )}
          {b.pelaMestra > 0 && (
            <span className="mv-selo mv-selo-mestra" data-testid="mv-pela-mestra">
              {b.pelaMestra === n + b.respondidos.length ? 'pela mestra' : `${b.pelaMestra} pela mestra`}
            </span>
          )}
        </span>
      )}
      <span className="mv-bloco-estado">
        {coluna === 'esperando' ? (
          <span className="mv-numero" aria-hidden="true" style={b.vencido ? { background: COR_VENCIDO } : undefined}>
            {n}
          </span>
        ) : (
          <IconeEstado estado={s.estado} />
        )}
      </span>
    </button>
  );
}

/* ---------- Mapa ---------- */

function useLargura(ref: React.RefObject<HTMLElement>) {
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setW(Math.round(el.clientWidth));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

function Mapa({ dados, onAbrir }: { dados: Mestra; onAbrir: (frente: string) => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const W = useLargura(caixa);
  const nos = useMemo(() => frentesDoMapa(dados.frentes, dados.painel), [dados]);
  const estreito = W > 0 && W < 560;
  const H = estreito ? Math.max(440, Math.round(W * 1.2)) : Math.min(600, Math.max(440, Math.round(W * 0.6)));
  const R = estreito ? 19 : 24;
  // L12 (S3): no celular, mais folga embaixo/em cima para o rótulo do nó não sair do quadro
  const pos = layoutMapa(nos.length, W || 800, H, estreito ? { x: 58, y: 92 } : { x: 96, y: 70 });
  const total = dados.painel.esperando.length;

  return (
    <div className="mv-mapa" ref={caixa} data-testid="mv-mapa">
      {W > 0 && (
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Mapa das frentes">
          {nos.map((n, i) => (
            <line
              key={'l' + n.id}
              x1={pos.centro.x}
              y1={pos.centro.y}
              x2={pos.nos[i].x}
              y2={pos.nos[i].y}
              stroke={n.estado === 'esperando' ? (n.vencido ? COR_VENCIDO : COR_ESTADO.esperando) : 'var(--line)'}
              strokeOpacity={n.estado === 'esperando' ? 0.55 : 1}
              strokeWidth={n.estado === 'esperando' ? 2 : 1.25}
            />
          ))}
          <g className="mv-centro" data-testid="mv-centro">
            <circle cx={pos.centro.x} cy={pos.centro.y} r={estreito ? 36 : 44} fill={total ? COR_ESTADO.esperando : 'var(--panel2)'} />
            <text x={pos.centro.x} y={pos.centro.y + 2} textAnchor="middle" className="mv-centro-num" fill={total ? '#0C0E14' : 'var(--ink)'}>
              {total}
            </text>
            <text x={pos.centro.x} y={pos.centro.y + (estreito ? 18 : 22)} textAnchor="middle" className="mv-centro-rot" fill={total ? '#0C0E14' : 'var(--soft)'}>
              você
            </text>
          </g>
          {nos.map((n, i) => {
            const p = pos.nos[i];
            const corNo = n.apagada ? 'var(--panel2)' : n.vencido ? COR_VENCIDO : COR_ESTADO[n.estado];
            const pontos = orbita(n.sessoes.length, R + 9);
            const rotulo = rotuloCurto(n.nome, estreito ? 12 : 18);
            const abre = () => onAbrir(n.id);
            return (
              <g
                key={n.id}
                className={'mv-no' + (n.apagada ? ' apagada' : '')}
                role="button"
                tabIndex={0}
                data-testid="mv-no"
                data-estado={n.apagada ? 'apagada' : n.estado}
                data-vencido={n.vencido ? 'sim' : undefined}
                aria-label={`${n.nome}: ${n.apagada ? 'sem sessão hoje' : n.estado === 'esperando' ? 'espera você' : ROTULO_COLUNA[n.estado].toLowerCase()}${n.pedidos ? `, ${n.pedidos} ${n.pedidos === 1 ? 'pedido' : 'pedidos'}` : ''}`}
                onClick={abre}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    abre();
                  }
                }}
              >
                <circle cx={p.x} cy={p.y} r={R + 16} fill="transparent" />
                <circle cx={p.x} cy={p.y} r={R} fill={corNo} stroke={n.apagada ? 'var(--line)' : 'none'} strokeWidth={1.5} className="mv-no-circ" />
                {n.pedidos > 0 && (
                  <text x={p.x} y={p.y + 5} textAnchor="middle" className="mv-no-num" fill="#0C0E14">
                    {n.pedidos}
                  </text>
                )}
                {pontos.map((o, k) => (
                  <circle key={k} cx={p.x + o.x} cy={p.y + o.y} r={4} fill={n.sessoes[k].vencido ? COR_VENCIDO : COR_ESTADO[n.sessoes[k].coluna]} stroke="var(--bg)" strokeWidth={1.5} />
                ))}
                <text x={p.x} y={p.y < pos.centro.y ? p.y - R - (estreito ? 18 : 20) : p.y + R + (estreito ? 24 : 27)} textAnchor="middle" className="mv-no-rot">
                  {rotulo}
                  {n.sessoes.length > 8 ? ` +${n.sessoes.length - 8}` : ''}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

/* ---------- Linha do dia ---------- */

const hh = (t: number) => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

function Linha({ dados, cor, onAbrir }: { dados: Mestra; cor: (f: string) => string; onAbrir: (sessao: string) => void }) {
  const caixa = useRef<HTMLDivElement>(null);
  const W = useLargura(caixa);
  const l = useMemo(
    () => linhaDoDia(dados.eventos, dados.painel.sessoes, Date.now(), [...dados.painel.esperando, ...(dados.painel.respondidos || [])]),
    [dados],
  );
  const estreito = W > 0 && W < 560;
  // L12 (S4): no celular, 6 h em volta do agora (4 antes, 2 depois), andando de 3 em 3 h com ‹ ›
  const [desloc, setDesloc] = useState(0);
  const janela = estreito
    ? (() => {
        const ini = Math.max(l.de, Math.min(l.ate - 6 * 3600_000, l.agora - 4 * 3600_000 + desloc * 3 * 3600_000));
        return { de: ini, ate: Math.min(l.ate, ini + 6 * 3600_000) };
      })()
    : { de: l.de, ate: l.ate };
  const rotW = estreito ? 0 : 200;
  const linhaH = estreito ? 52 : 40;
  const topo = 30;
  const x = scaleTime()
    .domain([new Date(janela.de), new Date(janela.ate)])
    .range([rotW + 8, Math.max(rotW + 60, (W || 800) - 14)]);
  const horas = (janela.ate - janela.de) / 3600_000;
  const passo = estreito ? (horas > 8 ? 4 : 2) : horas > 14 ? 2 : 1;
  const marcas: number[] = [];
  for (let t = janela.de; t <= janela.ate; t += passo * 3600_000) marcas.push(t);
  const H = topo + l.faixas.length * linhaH + 10;
  const agoraDentro = l.agora >= janela.de && l.agora <= janela.ate;
  const podeVoltar = estreito && janela.de > l.de;
  const podeIr = estreito && janela.ate < l.ate;

  return (
    <div className="mv-linha" ref={caixa} data-testid="mv-linha">
      {(podeVoltar || podeIr) && (
        <div className="rola-setas">
          <button type="button" className="rola-seta" disabled={!podeVoltar} onClick={() => setDesloc((d) => d - 1)} aria-label="Horas antes">‹</button>
          <button type="button" className="rola-seta" disabled={!podeIr} onClick={() => setDesloc((d) => d + 1)} aria-label="Horas depois">›</button>
        </div>
      )}
      {l.faixas.length === 0 ? (
        <p className="mv-vazio">Nenhuma sessão hoje</p>
      ) : (
        W > 0 && (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Linha do dia">
            {marcas.map((t) => (
              <g key={t}>
                <line x1={x(new Date(t))} x2={x(new Date(t))} y1={topo - 6} y2={H - 6} stroke="var(--line-soft)" />
                <text x={x(new Date(t))} y={topo - 12} textAnchor="middle" className="mv-hora">
                  {new Date(t).getHours()}h
                </text>
              </g>
            ))}
            {l.faixas.map((f, i) => {
              const y0 = topo + i * linhaH;
              const yb = estreito ? y0 + 30 : y0 + linhaH / 2;
              const c = cor(f.frente);
              return (
                <g
                  key={f.sessao}
                  className="mv-faixa"
                  data-testid="mv-faixa"
                  role="button"
                  tabIndex={0}
                  aria-label={`${f.nome}, ${f.frenteNome}`}
                  onClick={() => onAbrir(f.sessao)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onAbrir(f.sessao);
                    }
                  }}
                >
                  <rect x={0} y={y0 + 2} width={W} height={linhaH - 4} rx={8} className="mv-faixa-fundo" />
                  <line x1={x(new Date(l.de))} x2={x(new Date(l.ate))} y1={yb} y2={yb} stroke="var(--line)" strokeWidth={2} strokeLinecap="round" />
                  <circle cx={estreito ? 10 : 12} cy={estreito ? y0 + 13 : yb} r={4} fill={c} />
                  <text x={estreito ? 20 : 22} y={(estreito ? y0 + 13 : yb) + 4.5} className="mv-faixa-rot">
                    <title>{`${f.nome} · ${f.frenteNome}`}</title>
                    {rotuloCurto(f.nome, estreito ? 44 : 24)}
                  </text>
                  {f.blocos.map((b, k) => {
                    const a = x(new Date(b.de));
                    const w = Math.max(5, x(new Date(b.ate)) - a);
                    return (
                      <rect key={k} x={a} y={yb - 7} width={w} height={14} rx={4} fill={c}>
                        <title>{`${hh(b.de)} às ${hh(b.ate)}`}</title>
                      </rect>
                    );
                  })}
                  {f.toques.map((t, k) => (
                    <circle key={'t' + k} cx={x(new Date(t))} cy={yb} r={4.5} fill={c} stroke="var(--bg)" strokeWidth={1.5} data-testid="mv-toque">
                      <title>{`parou às ${hh(t)}`}</title>
                    </circle>
                  ))}
                  {f.esperas.map((t, k) => (
                    <rect
                      key={'e' + k}
                      x={x(new Date(t)) - 5.5}
                      y={yb - 5.5}
                      width={11}
                      height={11}
                      transform={`rotate(45 ${x(new Date(t))} ${yb})`}
                      fill={COR_ESTADO.esperando}
                      stroke="var(--bg)"
                      strokeWidth={1.5}
                      data-testid="mv-losango"
                    >
                      <title>{`passou a esperar você às ${hh(t)}`}</title>
                    </rect>
                  ))}
                  {f.aguardas.map((t, k) => (
                    <rect
                      key={'a' + k}
                      x={x(new Date(t)) - 5}
                      y={yb - 5}
                      width={10}
                      height={10}
                      rx={2}
                      fill={COR_ESTADO.aguardando}
                      stroke="var(--bg)"
                      strokeWidth={1.5}
                      data-testid="mv-aguardou"
                    >
                      <title>{`passou a aguardar terceiros às ${hh(t)}`}</title>
                    </rect>
                  ))}
                  {f.respostas.map((t, k) => (
                    <circle
                      key={'r' + k}
                      cx={x(new Date(t))}
                      cy={yb}
                      r={5}
                      fill="var(--bg)"
                      stroke={COR_RESPONDIDO}
                      strokeWidth={2.5}
                      data-testid="mv-respondido"
                    >
                      <title>{`você respondeu às ${hh(t)}`}</title>
                    </circle>
                  ))}
                </g>
              );
            })}
            {agoraDentro && (
              <g className="mv-agora" data-testid="mv-agora" pointerEvents="none">
                {estreito ? (
                  // no celular o rótulo fica em cima da barra: a marca do agora só cruza as barras
                  l.faixas.map((_, i) => {
                    const yb = topo + i * linhaH + 30;
                    return <line key={i} x1={x(new Date(l.agora))} x2={x(new Date(l.agora))} y1={yb - 11} y2={yb + 11} stroke="var(--ink)" strokeWidth={1.5} strokeDasharray="3 3" />;
                  })
                ) : (
                  <line x1={x(new Date(l.agora))} x2={x(new Date(l.agora))} y1={topo - 4} y2={H - 4} stroke="var(--ink)" strokeWidth={1.5} strokeDasharray="3 3" />
                )}
                <circle cx={x(new Date(l.agora))} cy={topo - 4} r={3.5} fill="var(--ink)" />
              </g>
            )}
          </svg>
        )
      )}
    </div>
  );
}

/* ---------- Gaveta lateral ---------- */

function GavetaLateral({
  gaveta,
  dados,
  cor,
  ocupado,
  onFechar,
  onAbrir,
  onResolver,
  onResponder,
}: {
  gaveta: NonNullable<Gaveta>;
  dados: Mestra;
  cor: (f: string) => string;
  ocupado: boolean;
  onFechar: () => void;
  onAbrir: (frente: string, frenteNome: string, sessao?: string, conta?: string) => void;
  onResolver: (p: PedidoMestra) => void;
  onResponder: (p: PedidoMestra, resposta: string, textoEditado?: string) => Promise<boolean>;
}) {
  const fechar = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    fechar.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onFechar();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onFechar]);

  const { esperando, sessoes } = dados.painel;
  const respondidosTodos = dados.painel.respondidos || [];
  let frenteId: string;
  let frenteNome: string;
  let titulo: string;
  let lista: CartaoSessao[];
  let pedidos: PedidoMestra[];
  let respondidos: PedidoMestra[];
  if (gaveta.tipo === 'sessao') {
    const s = sessoes.find((x) => x.sessao === gaveta.id);
    frenteId = s?.frente || 'sem-frente';
    frenteNome = s?.frenteNome || '';
    titulo = s?.nome || 'Sessão';
    lista = s ? [s] : [];
    pedidos = esperando.filter((p) => blocoDoPedido(p) === gaveta.id);
    respondidos = respondidosTodos.filter((p) => blocoDoPedido(p) === gaveta.id);
  } else {
    const f = dados.frentes.find((x) => x.id === gaveta.id);
    frenteId = gaveta.id;
    frenteNome = f?.nome || sessoes.find((s) => s.frente === gaveta.id)?.frenteNome || gaveta.id;
    titulo = rotuloCurto(frenteNome, 40);
    lista = sessoes.filter((s) => s.frente === gaveta.id);
    pedidos = esperando.filter((p) => p.frente === gaveta.id);
    respondidos = respondidosTodos.filter((p) => p.frente === gaveta.id);
  }
  const podeAbrir = frenteId !== 'sem-frente';
  const comPedido = new Set([...pedidos, ...respondidos].map((p) => blocoDoPedido(p)));
  const feitos = lista
    .flatMap((s) => s.feitoHoje.map((f) => ({ ...f, sessaoNome: s.nome })))
    .sort((a, b) => (Date.parse(b.ts) || 0) - (Date.parse(a.ts) || 0));
  const FEITOS_A_VISTA = 4;

  return (
    <div className="mv-gaveta-fundo" onClick={onFechar}>
      <aside
        className="mv-gaveta"
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        data-testid="mestra-gaveta"
        style={{ ['--mv-frente' as string]: cor(frenteId) }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="mv-gav-topo">
          <div className="mv-gav-nomes">
            {gaveta.tipo === 'sessao' && <p className="mv-gav-frente">{rotuloCurto(frenteNome, 40)}</p>}
            <h2 className="mv-gav-titulo" title={frenteNome}>
              {titulo}
            </h2>
          </div>
          <button ref={fechar} className="mv-fechar" onClick={onFechar} aria-label="Fechar">
            ×
          </button>
        </header>

        {pedidos.length > 0 && (
          <section className="mv-gav-sec" aria-label="Esperando você">
            <h3 className="mv-gav-sub">Esperando você</h3>
            <ul className="mv-pedidos">
              {pedidos.map((p) => (
                <Pedido key={p.id} p={p} ocupado={ocupado} onAbrir={onAbrir} onResolver={onResolver} onResponder={onResponder} />
              ))}
            </ul>
          </section>
        )}

        {respondidos.length > 0 && (
          <section className="mv-gav-sec" aria-label="Fazendo o que você pediu">
            <h3 className="mv-gav-sub">Fazendo o que você pediu</h3>
            <ul className="mv-pedidos">
              {respondidos.map((p) => (
                <Pedido key={p.id} p={p} ocupado={ocupado} onAbrir={onAbrir} onResolver={onResolver} onResponder={onResponder} />
              ))}
            </ul>
          </section>
        )}

        {lista.some((s) => s.estado === 'aguardando' && (s.aguarda || []).length) && (
          <section className="mv-gav-sec" aria-label="Aguardando terceiros" data-testid="mv-gav-aguarda">
            <h3 className="mv-gav-sub">Aguardando terceiros</h3>
            <ul className="mv-feitos">
              {lista
                .filter((s) => s.estado === 'aguardando')
                .flatMap((s) => (s.aguarda || []).map((x, i) => ({ ...x, chave: s.sessao + i, sessaoNome: s.nome })))
                .map((x) => (
                  <li key={x.chave} className="mv-feito">
                    <p className="mv-feito-texto" title={x.inteiro || undefined}>
                      {rotuloAguarda(x.inteiro || x.texto)}
                    </p>
                    <p className="fr-linha-meta mv-feito-meta">
                      desde {horaDoPedido(x.desde)}
                      {x.fonte ? ' · de onde veio: ' + x.fonte : ''}
                      {gaveta.tipo === 'frente' ? ' · ' + x.sessaoNome : ''}
                    </p>
                  </li>
                ))}
            </ul>
          </section>
        )}

        <section className="mv-gav-sec" aria-label="Agora">
          <h3 className="mv-gav-sub">Agora</h3>
          {lista.length === 0 ? (
            <p className="mv-vazio">Nenhuma sessão hoje</p>
          ) : (
            <ul className="mv-agoras">
              {lista.map((s) => (
                <li key={s.sessao} className="mv-agora-item">
                  {gaveta.tipo === 'frente' && (
                    <p className="mv-agora-nome">
                      <IconeEstado estado={pedidos.some((p) => p.sessao === s.sessao) ? 'esperando' : s.estado} />
                      <span>{s.nome}</span>
                    </p>
                  )}
                  <p className="mv-agora-linha" title={s.agoraInteiro || undefined} data-testid="mv-agora-linha">
                    {s.agora || 'sem relato ainda'}
                  </p>
                  <p className="fr-linha-meta">{fmtQuando(s.ultimoTs)}</p>
                  {podeAbrir && !comPedido.has(s.sessao) && (
                    <button className="ms-botao" disabled={ocupado} onClick={() => onAbrir(s.frente, s.frenteNome, s.sessao, s.conta)}>
                      Abrir sessão
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {gaveta.tipo === 'frente' && lista.length === 0 && podeAbrir && (
            <button className="ms-botao" disabled={ocupado} onClick={() => onAbrir(frenteId, frenteNome)}>
              Abrir no VS Code
            </button>
          )}
        </section>

        {feitos.length > 0 && (
          <section className="mv-gav-sec" aria-label="Feito hoje" data-testid="mv-feitos">
            <h3 className="mv-gav-sub">Feito hoje · {feitos.length}</h3>
            <ul className="mv-feitos">
              {feitos.slice(0, FEITOS_A_VISTA).map((f, i) => (
                <Feito key={i} f={f} mostrarSessao={gaveta.tipo === 'frente'} />
              ))}
            </ul>
            {feitos.length > FEITOS_A_VISTA && (
              <details className="fr-mais">
                <summary>Mais · {feitos.length - FEITOS_A_VISTA}</summary>
                <ul className="mv-feitos">
                  {feitos.slice(FEITOS_A_VISTA).map((f, i) => (
                    <Feito key={i} f={f} mostrarSessao={gaveta.tipo === 'frente'} />
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}
      </aside>
    </div>
  );
}

/* ---------- um pedido: ações e resposta ---------- */

function Pedido({
  p,
  ocupado,
  onAbrir,
  onResolver,
  onResponder,
}: {
  p: PedidoMestra;
  ocupado: boolean;
  onAbrir: (frente: string, frenteNome: string, sessao?: string, conta?: string) => void;
  onResolver: (p: PedidoMestra) => void;
  onResponder: (p: PedidoMestra, resposta: string, textoEditado?: string) => Promise<boolean>;
}) {
  const [texto, setTexto] = useState('');
  const [corrigir, setCorrigir] = useState(false);
  const [editando, setEditando] = useState(false);
  const [msg, setMsg] = useState(p.mensagem || '');
  const respondido = !!p.resposta && !corrigir;
  const vencido = p.situacao === 'vencido';
  // o texto que o Pedro mexeu só vai junto da resposta quando mudou de verdade
  const editado = editando && !!p.mensagem && msg.trim() !== '' && mensagemEditada(p.mensagem, msg);
  const enviar = async (r: string) => {
    const t = r.trim();
    if (!t || ocupado) return;
    if (await onResponder(p, t, editado ? msg.trim() : undefined)) {
      setTexto('');
      setCorrigir(false);
      setEditando(false);
    }
  };
  const origem = (
    <dl className="mv-origem" data-testid="mv-origem">
      <div>
        <dt>Frente</dt>
        <dd data-testid="mv-origem-frente">{p.frenteNome}</dd>
      </div>
      <div>
        <dt>Pedido por</dt>
        <dd data-testid="mv-origem-sessao">
          {p.sessaoNome || 'sessão sem nome'}
          {p.pelaMestra && (
            <span className="mv-pela-mestra" data-testid="mv-origem-mestra">
              pela mestra
            </span>
          )}
        </dd>
      </div>
      <div>
        <dt>De onde veio</dt>
        <dd data-testid="mv-origem-fonte">{p.fonte || (p.origem === 'hook' || p.origem === 'viva' ? 'pedido de permissão do Claude Code' : 'não informada')}</dd>
      </div>
    </dl>
  );
  const acoes = (
    <div className="mv-pedido-acoes">
      <span className="fr-linha-meta">{fmtQuando(p.ts)}</span>
      {p.frente !== 'sem-frente' && (
        <button className="ms-botao" disabled={ocupado} onClick={() => onAbrir(p.frente, p.frenteNome, blocoDoPedido(p), p.blocoConta || p.conta)}>
          Abrir sessão
        </button>
      )}
      {!p.permissao && (p.origem === 'relato' || p.origem === 'relato-antigo') && (
        <button className="fr-acao mv-resolvi" disabled={ocupado} onClick={() => onResolver(p)}>
          Já resolvi
        </button>
      )}
    </div>
  );

  // Permissão do Claude Code: só se aprova na aba da sessão. Nada de Sim, Não, Editar nem campo de resposta aqui.
  if (p.permissao) {
    return (
      <li className="mv-pedido permissao" data-testid="espera-ok" data-permissao="sim" data-situacao={p.situacao || undefined}>
        <p className="mv-pedido-texto" data-testid="mv-permissao-titulo">
          {ROTULO_PERMISSAO}
        </p>
        {p.ferramenta && (
          <p className="mv-perm-ferramenta" data-testid="mv-permissao-ferramenta">
            <span className="mv-msg-rot">Ferramenta </span>
            <code>{p.ferramenta}</code>
          </p>
        )}
        <p className="mv-perm-dica" data-testid="mv-permissao-dica">
          {DICA_PERMISSAO[0].toUpperCase() + DICA_PERMISSAO.slice(1)}.
        </p>
        {origem}
        {acoes}
      </li>
    );
  }

  return (
    <li
      className={'mv-pedido' + (respondido ? (vencido ? ' vencido' : ' respondido') : '')}
      data-testid="espera-ok"
      data-respondido={respondido ? 'sim' : undefined}
      data-situacao={p.situacao || undefined}
    >
      <p className="mv-pedido-texto" title={p.inteiro || undefined}>
        {p.texto}
      </p>
      {origem}
      {p.mensagem ? (
        respondido ? (
          <MensagemDoPedido
            para={p.para}
            texto={p.resposta?.textoEditado || p.mensagem}
            editando={false}
            onChange={() => {}}
            rotulo={p.resposta?.textoEditado ? 'Mensagem editada por você' : 'Mensagem'}
          />
        ) : (
          <MensagemDoPedido para={p.para} texto={editando ? msg : p.mensagem} editando={editando} onChange={setMsg} disabled={ocupado} />
        )
      ) : (
        p.semTexto &&
        !respondido && (
          <p className="mv-sem-texto" data-testid="mv-sem-texto">
            texto não anexado{p.para ? ` · para ${p.para}` : ''}
          </p>
        )
      )}
      {respondido ? (
        <div className="mv-resposta" data-testid="mv-resposta">
          <p className="mv-resposta-estado">{vencido ? ROTULO_SELO['nao-executada'] : ROTULO_SELO.fazendo}</p>
          <p className="mv-resposta-texto">
            <span className="mv-resposta-rot">Você: </span>
            {p.resposta!.texto}
            {p.resposta!.textoEditado && <span className="mv-editado-marca"> · com o texto editado</span>}
          </p>
          <p className="fr-linha-meta mv-resposta-meta" data-testid="mv-resposta-meta">
            respondido às {hh(Date.parse(p.resposta!.ts))} · {fmtQuando(p.resposta!.ts)}
            {' · '}
            {p.resposta!.entregue
              ? `entregue à sessão${p.resposta!.entregueTs ? ' às ' + hh(Date.parse(p.resposta!.entregueTs)) : ''}`
              : 'ainda não entregue à sessão'}
          </p>
          <button
            className="fr-link mv-corrigir"
            disabled={ocupado}
            onClick={() => {
              setMsg(p.resposta?.textoEditado || p.mensagem || '');
              setEditando(false);
              setCorrigir(true);
            }}
          >
            Corrigir
          </button>
        </div>
      ) : (
        <form
          className="mv-responder"
          aria-label="Responder"
          onSubmit={(e) => {
            e.preventDefault();
            enviar(texto);
          }}
        >
          <div className="mv-chips">
            {['Sim', 'Não', ...(p.mensagem ? ['Editar'] : []), ...ATALHOS_RESPOSTA].map((r) =>
              r === 'Editar' ? (
                <button
                  key={r}
                  type="button"
                  className={'mv-chip' + (editando ? ' ativo' : '')}
                  disabled={ocupado}
                  aria-pressed={editando}
                  data-testid="mv-editar"
                  onClick={() => {
                    // fechar o editor descarta o que foi mexido: volta ao texto da sessão
                    if (editando) setMsg(p.mensagem || '');
                    setEditando(!editando);
                  }}
                >
                  {editando ? 'Voltar ao original' : 'Editar'}
                </button>
              ) : (
                <button key={r} type="button" className={'mv-chip' + (r === 'Sim' || r === 'Não' ? ' forte' : '')} disabled={ocupado} onClick={() => enviar(r)}>
                  {r === 'Sim' && editado ? 'Sim, com o texto editado' : r}
                </button>
              ),
            )}
          </div>
          <div className="mv-campo">
            <input
              type="text"
              value={texto}
              maxLength={RESPOSTA_MAX}
              placeholder="O que fazer…"
              aria-label="Sua resposta"
              onChange={(e) => setTexto(e.target.value)}
              disabled={ocupado}
            />
            <button type="submit" className="ms-botao" disabled={ocupado || !texto.trim()}>
              Enviar
            </button>
          </div>
        </form>
      )}
      {acoes}
    </li>
  );
}

/* ---------- um item do "feito hoje" ---------- */

function Feito({ f, mostrarSessao }: { f: CartaoSessao['feitoHoje'][number] & { sessaoNome: string }; mostrarSessao: boolean }) {
  return (
    <li className="mv-feito" data-testid="mv-feito">
      <p className="mv-feito-texto" title={f.inteiro || undefined}>
        <span className="mv-feito-hora">{hh(Date.parse(f.ts))}</span>
        {f.texto}
      </p>
      {(f.resposta || mostrarSessao) && (
        <p className="fr-linha-meta mv-feito-meta">
          {f.resposta ? `você respondeu "${f.resposta}"${f.respostaTs ? ' às ' + hh(Date.parse(f.respostaTs)) : ''}` : ''}
          {f.resposta && mostrarSessao ? ' · ' : ''}
          {mostrarSessao ? f.sessaoNome : ''}
        </p>
      )}
    </li>
  );
}

/* ---------- retrato antigo por frente (no "Mais") ---------- */

function LinhaFrente({ f, ocupado, onAbrir }: {
  f: FrenteMestra;
  ocupado: boolean;
  onAbrir: (f: FrenteMestra, s?: SessaoMestra) => void;
}) {
  const u = f.ultimo;
  const travada = f.travadas[0];
  const semFrente = f.id === 'sem-frente';
  const meta = [fmtQuando(u?.ts), f.vivas ? (f.vivas === 1 ? '1 aberta' : `${f.vivas} abertas`) : ''].filter(Boolean).join(' · ');
  return (
    <li className="fr-linha ms-linha" data-testid="mestra-frente">
      <span className="fr-linha-nome ms-nome">{f.nome}</span>
      <span className="fr-linha-meta">{meta}</span>
      {!semFrente ? (
        <button className="fr-acao" disabled={ocupado} onClick={() => onAbrir(f)} title={f.dona ? 'Abre a sessão dona da frente' : 'Abre uma sessão nova da frente'}>
          Abrir no VS Code
        </button>
      ) : (
        <span />
      )}
      {(u || travada || f.sessoes.length > 0) && (
        <div className="fr-linha-extra">
          {travada ? (
            <p className="ms-ultimo">
              <span className="fr-parada">Travou:</span> {travada.ultimoRelato?.texto}
            </p>
          ) : (
            u && (
              <p className="ms-ultimo">
                <span className="fr-prom-rotulo">{rotuloTipo(u.tipo)}:</span> {u.texto || u.titulo || '—'}
              </p>
            )
          )}
          {f.sessoes.length > 0 && (
            <details className="ms-sessoes">
              <summary>Mais · {f.sessoes.length === 1 ? '1 sessão' : `${f.sessoes.length} sessões`}</summary>
              <ul>
                {f.sessoes.map((s) => (
                  <li key={s.sessao} className="ms-sessao">
                    <span>{nomeDaSessao(s)}</span>
                    <span className="fr-linha-meta">
                      {[s.viva ? 'aberta' : '', s.conta === 'conta2' ? 'conta 2' : s.conta ? 'principal' : '', s.ultimo ? `${rotuloTipo(s.ultimo.tipo)} ${fmtQuando(s.ultimo.ts)}` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                    {!semFrente && temId(s) && (
                      <button className="fr-link" disabled={ocupado} onClick={() => onAbrir(f, s)}>
                        Abrir
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </li>
  );
}
