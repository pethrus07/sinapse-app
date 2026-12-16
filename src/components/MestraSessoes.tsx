import { useCallback, useEffect, useState } from 'react';
import {
  ROTULO_ESTADO,
  abrirSessao,
  resolverPedido,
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

// Aba "Sessões" de #/frentes: todas as sessões do Claude de uma olhada (scripts/mestra/painel.mjs).
// Regra de UI do Pedro: essencial à vista, o resto em "Mais"; um sinal por informação; nada de texto
// longo à vista (linhas de até 120 caracteres; o texto inteiro só no "Mais" do cartão).
// Topo: o que espera o Pedro. Depois um cartão por sessão viva ou com atividade hoje; parada há mais
// de 30 min sem pedido fica discreta, no fim. As frentes inteiras (o retrato antigo) ficam no "Mais".

const ATUALIZA_MS = 15_000;

export function MestraSessoes() {
  const [dados, setDados] = useState<Mestra | null>(null);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState(false);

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
    window.addEventListener('focus', foco);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', foco);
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

  if (!dados) {
    return <p className="fr-leitura">{erro || 'Lendo as sessões…'}</p>;
  }

  const { esperando, sessoes } = dados.painel;
  const aVista = sessoes.filter((s) => !s.discreta);
  const discretas = sessoes.filter((s) => s.discreta);
  const conta = (e: string) => sessoes.filter((s) => s.estado === e).length;

  const titulo =
    esperando.length === 0 ? 'Nada espera você' : esperando.length === 1 ? '1 coisa espera você' : `${esperando.length} coisas esperam você`;
  const resumo = [
    conta('esperando') ? `${conta('esperando')} ${conta('esperando') === 1 ? 'sessão esperando' : 'sessões esperando'}` : '',
    conta('trabalhando') ? `${conta('trabalhando')} trabalhando` : '',
    conta('parada') ? `${conta('parada')} ${conta('parada') === 1 ? 'parada' : 'paradas'}` : '',
  ].filter(Boolean);

  return (
    <div className="ms" data-testid="mestra">
      <header className="fr-head">
        <h1 className="rm-title">{titulo}</h1>
        <p className="fr-leitura">{resumo.length ? resumo.join(' · ') : 'Nenhuma sessão hoje'}</p>
        {erro && <p className="fr-erro">{erro}</p>}
        {aviso && (
          <p className="fr-erro" data-testid="mestra-aviso">
            {aviso}
          </p>
        )}
      </header>

      {esperando.length > 0 && (
        <section className="ms-espera" aria-label="Esperando você">
          <h2 className="fr-titulo">Esperando você</h2>
          <ul>
            {esperando.map((p) => (
              <li key={p.id} className="ms-pedido" data-testid="espera-ok">
                <span className="ms-pedido-frente">{p.frenteNome}</span>
                <span className="ms-pedido-texto" title={p.inteiro || undefined}>
                  {p.texto}
                </span>
                <span className="ms-pedido-acoes">
                  <span className="fr-linha-meta">{fmtQuando(p.ts)}</span>
                  {p.frente !== 'sem-frente' && (
                    <button className="ms-botao" disabled={ocupado} onClick={() => abrirPor(p.frente, p.frenteNome, p.sessao, p.conta)}>
                      Abrir sessão
                    </button>
                  )}
                  {(p.origem === 'relato' || p.origem === 'relato-antigo') && (
                    <button className="fr-acao" disabled={ocupado} onClick={() => resolver(p)}>
                      Já resolvi
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {aVista.length > 0 && (
        <section className="ms-cartoes" aria-label="Sessões">
          <div className="fr-grid">
            {aVista.map((s) => (
              <Cartao key={s.sessao} s={s} ocupado={ocupado} onAbrir={() => abrirPor(s.frente, s.frenteNome, s.sessao, s.conta)} />
            ))}
          </div>
        </section>
      )}

      {discretas.length > 0 && (
        <section className="fr-lista ms-discretas" aria-label="Paradas há mais de meia hora">
          <h2 className="fr-titulo">
            Paradas há mais de 30 min <span className="fr-conta">{discretas.length}</span>
          </h2>
          <ul>
            {discretas.map((s) => (
              <li key={s.sessao} className="ms-discreta" data-testid="mestra-discreta">
                <span className="ms-discreta-nome">{s.nome}</span>
                <span className="fr-linha-meta">
                  {s.frenteNome} · {fmtQuando(s.ultimoTs)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <details className="fr-mais">
        <summary>Mais · todas as frentes ({dados.frentes.length})</summary>
        <section className="fr-lista" aria-label="Frentes">
          <ul>
            {dados.frentes.map((f) => (
              <LinhaFrente key={f.id} f={f} ocupado={ocupado} onAbrir={abrir} />
            ))}
          </ul>
        </section>
      </details>
    </div>
  );
}

const ehId = (s: string) => /^[0-9a-f]{8}/i.test(s);

function Cartao({ s, ocupado, onAbrir }: { s: CartaoSessao; ocupado: boolean; onAbrir: () => void }) {
  return (
    <article className={`ms-card ms-${s.estado}`} data-testid="mestra-sessao">
      <p className="ms-estado">
        <span className="ms-ponto" aria-hidden="true" />
        {ROTULO_ESTADO[s.estado]}
        <span className="ms-quando"> · {fmtQuando(s.ultimoTs)}</span>
      </p>
      <h3 className="ms-card-nome" title={s.titulo || undefined}>
        {s.nome}
      </h3>
      <p className="fr-meta ms-card-frente">{s.frenteNome}</p>
      {s.agora ? <p className="ms-agora">{s.agora}</p> : <p className="ms-agora ms-vazio">sem relato ainda</p>}
      <div className="ms-rodape">
        {s.feitoHoje.length > 0 ? (
          <details className="ms-det">
            <summary>feito hoje: {s.feitoHoje.length}</summary>
            <ul>
              {s.feitoHoje.map((f, i) => (
                <li key={i}>{f.texto}</li>
              ))}
            </ul>
          </details>
        ) : (
          <span className="ms-det-vazio">feito hoje: 0</span>
        )}
        <details className="ms-det">
          <summary>Mais</summary>
          <div className="ms-mais">
            {s.titulo && s.titulo !== s.nome && <p className="ms-mais-titulo">{s.titulo}</p>}
            {(s.agoraInteiro || s.agora) && <p>{s.agoraInteiro || s.agora}</p>}
            {s.feitoHoje.some((f) => f.inteiro) && (
              <ul>
                {s.feitoHoje.map((f, i) => (
                  <li key={i}>{f.inteiro || f.texto}</li>
                ))}
              </ul>
            )}
            <p className="fr-meta">
              {[s.viva ? 'aberta' : 'fechada no VS Code', s.conta === 'conta2' ? 'conta 2' : s.conta ? 'conta principal' : '', ehId(s.sessao) ? s.sessao.slice(0, 8) : '']
                .filter(Boolean)
                .join(' · ')}
            </p>
            {s.frente !== 'sem-frente' && (
              <button className="ms-botao" disabled={ocupado} onClick={onAbrir}>
                Abrir sessão
              </button>
            )}
          </div>
        </details>
      </div>
    </article>
  );
}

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
