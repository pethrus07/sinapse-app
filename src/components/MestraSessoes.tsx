import { useCallback, useEffect, useState } from 'react';
import {
  abrirSessao,
  fmtQuando,
  lerMestra,
  nomeDaSessao,
  pedidoDe,
  rotuloTipo,
  temId,
  type FrenteMestra,
  type Mestra,
  type SessaoMestra,
} from '../lib/mestra';

// Aba "Sessões" de #/frentes: o retrato que a sessão mestra monta (scripts/mestra/).
// Regra de UI do Pedro: essencial à vista, o resto em "Mais"; um sinal por informação.
// O único destaque é o que espera o OK dele.

const ATUALIZA_MS = 20_000;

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
    const t = setInterval(carregar, ATUALIZA_MS);
    const foco = () => carregar();
    window.addEventListener('focus', foco);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', foco);
    };
  }, [carregar]);

  async function abrir(f: FrenteMestra, s?: SessaoMestra) {
    setOcupado(true);
    setAviso('');
    try {
      const r = await abrirSessao(f.id, s && temId(s) ? s.sessao : undefined, s?.conta || undefined);
      const oque = r.nova ? 'uma sessão nova' : 'a sessão';
      setAviso(
        `${r.simulado ? 'Simulado: abriria' : 'Abri'} ${oque} de ${f.nome} no VS Code (${r.conta === 'conta2' ? 'conta 2' : 'conta principal'}).` +
          (r.avisos.length ? ' ' + r.avisos.join(' ') : ''),
      );
    } catch (e) {
      setAviso('Não deu para abrir: ' + (e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  if (!dados) {
    return <p className="fr-leitura">{erro || 'Lendo as sessões…'}</p>;
  }

  const esperando = dados.frentes.flatMap((f) => f.esperaOk.map((s) => ({ f, s })));
  const comMovimento = dados.frentes.filter((f) => f.ultimo || f.vivas);
  const paradas = dados.frentes.filter((f) => !f.ultimo && !f.vivas);
  const vivas = dados.frentes.reduce((n, f) => n + f.vivas, 0);

  const titulo =
    esperando.length === 0
      ? 'Nenhuma sessão espera você'
      : esperando.length === 1
        ? '1 sessão espera seu OK'
        : `${esperando.length} sessões esperam seu OK`;

  return (
    <div className="ms" data-testid="mestra">
      <header className="fr-head">
        <h1 className="rm-title">{titulo}</h1>
        <p className="fr-leitura">
          {vivas === 0 ? 'Nenhuma sessão aberta agora' : vivas === 1 ? '1 sessão aberta agora' : `${vivas} sessões abertas agora`}
          {' · '}
          {dados.eventos.length} {dados.eventos.length === 1 ? 'evento' : 'eventos'} em {dados.dias} dias
        </p>
        {erro && <p className="fr-erro">{erro}</p>}
        {aviso && (
          <p className="fr-erro" data-testid="mestra-aviso">
            {aviso}
          </p>
        )}
      </header>

      {esperando.length > 0 && (
        <section className="fr-vagas" aria-label="Esperam seu OK">
          <div className="fr-grid">
            {esperando.map(({ f, s }) => (
              <article key={f.id + s.sessao} className="fr-card alerta" data-testid="espera-ok">
                <span className="fr-nome">{f.nome}</span>
                <p className="fr-meta">
                  {nomeDaSessao(s)} · {fmtQuando(s.ultimo?.ts)}
                </p>
                <p className="fr-pergunta-card">{pedidoDe(s)}</p>
                <button className="fr-acao" disabled={ocupado} onClick={() => abrir(f, s)}>
                  Abrir no VS Code
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {comMovimento.length > 0 && (
        <section className="fr-lista" aria-label="Frentes com movimento">
          <h2 className="fr-titulo">
            Com movimento <span className="fr-conta">{comMovimento.length}</span>
          </h2>
          <ul>
            {comMovimento.map((f) => (
              <LinhaFrente key={f.id} f={f} ocupado={ocupado} onAbrir={abrir} />
            ))}
          </ul>
        </section>
      )}

      {paradas.length > 0 && (
        <details className="fr-mais">
          <summary>
            Mais · {paradas.length} {paradas.length === 1 ? 'frente' : 'frentes'} sem movimento em {dados.dias} dias
          </summary>
          <section className="fr-lista" aria-label="Sem movimento">
            <ul>
              {paradas.map((f) => (
                <LinhaFrente key={f.id} f={f} ocupado={ocupado} onAbrir={abrir} />
              ))}
            </ul>
          </section>
        </details>
      )}
    </div>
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
