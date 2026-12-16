import { useEffect, useRef, useState } from 'react';
import { pedirAMestra, type PedidoPedro } from '../lib/mestra';
import {
  EVENTO_ABRIR_PEDIDOS,
  LINK_MAX,
  MENSAGEM_LIMITE,
  PEDIDO_MAX,
  ROTULO_PEDIDO,
  etapaDoPedido,
  horaDoPedido,
  linkCurto,
  linkSeguro,
  pedidosVisiveis,
  textoCurto,
  validarPedido,
} from '../lib/mestraPedidos';

// "Pedir à mestra" (16/12/2026, pedido do Pedro: "eu devo conseguir fazer pedidos para a mestra direto pelo Sinapse,
// naquela mesma tela"; depois: "ficou muito grande, ocupa muita tela; ponha um botão ... e depois abre"). No topo das três
// vistas fica só um botão compacto, com um contador discreto dos pedidos em aberto. Clicar abre uma gaveta (a mesma
// família da gaveta dos pedidos): campo de texto (Enter envia, Shift+Enter quebra a linha), frente opcional ("a mestra
// decide") e link opcional, e a lista "Seus pedidos à mestra": texto curto, hora, estado (enviado · a mestra recebeu ·
// em andamento · feito, quem muda é a mestra por scripts/mestra/pedido.mjs) e a linha que a mestra escreveu.
// Fecha com Esc, clique fora ou ×; o que foi digitado fica guardado. Também aqui: o texto da mensagem de um pedido de
// envio (MensagemDoPedido), que a gaveta dos pedidos mostra inteiro para o Pedro ler, editar e aprovar.

const A_VISTA = 6;

export function CaixaPedidos({
  frentes,
  pedidos,
  aoMudar,
}: {
  frentes: { id: string; nome: string }[];
  pedidos: PedidoPedro[] | undefined;
  aoMudar: () => Promise<void>;
}) {
  const [aberta, setAberta] = useState(false);
  const [texto, setTexto] = useState('');
  const [frente, setFrente] = useState('');
  const [link, setLink] = useState('');
  const [comLink, setComLink] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');
  const campo = useRef<HTMLTextAreaElement>(null);
  const botao = useRef<HTMLButtonElement>(null);

  const visiveis = pedidosVisiveis(pedidos);
  const emAberto = visiveis.filter((p) => p.estado !== 'feito').length;
  const nomeDa = (id: string) => frentes.find((f) => f.id === id)?.nome || id;

  // o cartão de um pedido no Quadro abre esta gaveta
  useEffect(() => {
    const abrir = () => setAberta(true);
    window.addEventListener(EVENTO_ABRIR_PEDIDOS, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR_PEDIDOS, abrir);
  }, []);

  // Esc fecha; ao abrir o cursor já está no campo; ao fechar o foco volta para o botão
  useEffect(() => {
    if (!aberta) return;
    campo.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAberta(false);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('keydown', esc);
      botao.current?.focus({ preventScroll: true });
    };
  }, [aberta]);

  async function enviar() {
    if (enviando || !texto.trim()) return;
    const problema = validarPedido(texto, link);
    if (problema) {
      setErro(problema);
      return;
    }
    setEnviando(true);
    setErro('');
    try {
      await pedirAMestra({ texto: texto.trim(), ...(frente ? { frente } : {}), ...(link.trim() ? { link: link.trim() } : {}) });
      setTexto('');
      setFrente('');
      setLink('');
      setComLink(false);
      await aoMudar();
      campo.current?.focus();
    } catch (e) {
      setErro('Não deu para enviar: ' + (e as Error).message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <button
        ref={botao}
        type="button"
        className="pp-botao"
        data-testid="pedir-mestra-botao"
        aria-haspopup="dialog"
        aria-expanded={aberta}
        aria-label={`Pedir à mestra${emAberto ? `, ${emAberto} ${emAberto === 1 ? 'pedido em aberto' : 'pedidos em aberto'}` : ''}`}
        onClick={() => setAberta(true)}
      >
        <span aria-hidden="true">Pedir à mestra</span>
        {emAberto > 0 && (
          <span className="pp-conta" data-testid="pedir-mestra-conta" aria-hidden="true">
            {emAberto}
          </span>
        )}
      </button>

      {aberta && (
        <div className="mv-gaveta-fundo" onClick={() => setAberta(false)}>
          <aside
            className="mv-gaveta pp-gaveta"
            role="dialog"
            aria-modal="true"
            aria-label="Pedir à mestra"
            data-testid="pedir-mestra"
            style={{ ['--mv-frente' as string]: 'var(--accent)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <header className="mv-gav-topo">
              <div className="mv-gav-nomes">
                <h2 className="mv-gav-titulo">Pedir à mestra</h2>
              </div>
              <button type="button" className="mv-fechar" onClick={() => setAberta(false)} aria-label="Fechar" data-testid="pedir-mestra-fechar">
                ×
              </button>
            </header>

            <form
              className="pp-form"
              onSubmit={(e) => {
                e.preventDefault();
                enviar();
              }}
            >
              <textarea
                ref={campo}
                className="pp-campo"
                rows={4}
                value={texto}
                maxLength={PEDIDO_MAX}
                placeholder="O que você quer da mestra…"
                aria-label="Pedir à mestra"
                readOnly={enviando}
                onChange={(e) => {
                  setTexto(e.target.value);
                  setErro('');
                }}
                onKeyDown={(e) => {
                  // Enter envia; Shift+Enter quebra a linha; Enter de quem está compondo (acento, IME) não conta
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    enviar();
                  }
                }}
              />
              <div className="pp-opcoes">
                <label className="pp-frente">
                  <span>Frente</span>
                  <select value={frente} onChange={(e) => setFrente(e.target.value)} disabled={enviando} aria-label="Frente do pedido">
                    <option value="">a mestra decide</option>
                    {frentes.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nome}
                      </option>
                    ))}
                  </select>
                </label>
                {comLink ? (
                  <input
                    className="pp-link"
                    type="text"
                    inputMode="url"
                    value={link}
                    maxLength={LINK_MAX}
                    placeholder="https://…"
                    aria-label="Link do pedido"
                    readOnly={enviando}
                    onChange={(e) => {
                      setLink(e.target.value);
                      setErro('');
                    }}
                  />
                ) : (
                  <button type="button" className="fr-link pp-mais-link" onClick={() => setComLink(true)}>
                    + link
                  </button>
                )}
              </div>
              <div className="pp-rodape">
                <span className="pp-dica">Enter envia · Shift+Enter quebra a linha</span>
                <button type="submit" className="ms-botao pp-enviar" disabled={enviando || !texto.trim()}>
                  Pedir
                </button>
              </div>
            </form>
            {erro && (
              <p className="fr-erro pp-erro" role="alert" data-testid="pedir-erro">
                {erro}
              </p>
            )}

            {visiveis.length > 0 && (
              <section className="pp-lista" aria-label="Seus pedidos à mestra" data-testid="pedidos-pedro">
                <h3 className="mv-gav-sub">Seus pedidos à mestra</h3>
                <ul className="pp-itens">
                  {visiveis.slice(0, A_VISTA).map((p) => (
                    <ItemPedido key={p.id} p={p} nomeDaFrente={nomeDa} />
                  ))}
                </ul>
                {visiveis.length > A_VISTA && (
                  <details className="fr-mais">
                    <summary>Mais · {visiveis.length - A_VISTA}</summary>
                    <ul className="pp-itens">
                      {visiveis.slice(A_VISTA).map((p) => (
                        <ItemPedido key={p.id} p={p} nomeDaFrente={nomeDa} />
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            )}
          </aside>
        </div>
      )}
    </>
  );
}

/** Quatro traços: quantos acendem é a etapa (enviado 1 … feito 4). */
function Etapas({ n }: { n: number }) {
  return (
    <span className="pp-etapas" aria-hidden="true">
      {[1, 2, 3, 4].map((k) => (
        <i key={k} className={k <= n ? 'on' : ''} />
      ))}
    </span>
  );
}

function ItemPedido({ p, nomeDaFrente }: { p: PedidoPedro; nomeDaFrente: (id: string) => string }) {
  return (
    <li className="pp-item" data-testid="pedido-pedro" data-estado={p.estado} data-id={p.id}>
      <div className="pp-linha">
        <p className="pp-texto" title={p.texto} data-testid="pedido-pedro-texto">
          {textoCurto(p.texto, 180)}
        </p>
        <span className="pp-estado" data-testid="pedido-pedro-estado">
          <Etapas n={etapaDoPedido(p.estado)} />
          {ROTULO_PEDIDO[p.estado]}
        </span>
      </div>
      <p className="pp-meta">
        <span data-testid="pedido-pedro-hora">{horaDoPedido(p.ts)}</span>
        {' · '}
        {p.frente ? nomeDaFrente(p.frente) : 'a mestra decide'}
        {linkSeguro(p.link) && (
          <>
            {' · '}
            <a href={p.link} target="_blank" rel="noopener noreferrer" title={p.link}>
              {linkCurto(p.link)}
            </a>
          </>
        )}
      </p>
      {p.resposta && (
        <p className="pp-resposta" data-testid="pedido-pedro-resposta">
          <span className="pp-resposta-rot">Mestra: </span>
          {p.resposta}
        </p>
      )}
    </li>
  );
}

/* ---------- o texto de um pedido de envio, na gaveta ---------- */

/**
 * O texto COMPLETO que a sessão vai mandar, com o destino em cima, em bloco que rola. `editando` troca o bloco por um
 * campo com o mesmo texto para o Pedro ajustar. Regra do Pedro: "traga aqui a mensagem para eu aprovar, sempre".
 */
export function MensagemDoPedido({
  para,
  texto,
  editando,
  onChange,
  disabled,
  rotulo = 'Mensagem',
}: {
  para?: string;
  texto: string;
  editando: boolean;
  onChange: (t: string) => void;
  disabled?: boolean;
  rotulo?: string;
}) {
  const linhas = Math.min(14, Math.max(5, texto.split('\n').length + 1));
  return (
    <div className="mv-msg" data-testid="mv-msg">
      <p className="mv-msg-cab">
        <span className="mv-msg-rot">{rotulo}</span>
        <span className="mv-msg-para" data-testid="mv-msg-para">
          <span className="mv-msg-rot">Para </span>
          {para || 'destino não informado'}
        </span>
      </p>
      {editando ? (
        <textarea
          className="mv-msg-edit"
          data-testid="mv-msg-edit"
          aria-label="Texto da mensagem"
          value={texto}
          rows={linhas}
          maxLength={MENSAGEM_LIMITE}
          readOnly={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <div className="mv-msg-corpo" data-testid="mv-msg-corpo" role="region" aria-label="Texto da mensagem" tabIndex={0}>
          {texto}
        </div>
      )}
    </div>
  );
}
