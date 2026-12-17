// Excalidraw 0.17 parado não pode gastar CPU (o Sinapse roda junto com o Ágora gravando ao vivo).
//
// O defeito (medido em 16/12/2026 com a lousa parada: 60,2 requestAnimationFrame por segundo, para
// sempre): `LaserPathManager.loop()` pede o próximo quadro ANTES de ver se há traço de laser para
// desenhar, e a camada do laser liga o laço assim que a lousa monta. Sem laser na tela, o laço só
// marca `isRunning = false` e segue pedindo quadro.
//
// O calço: o pedido de quadro do laço do laser (função `bound loop`, com a camada do laser na
// página) é decidido depois que o `loop()` termina (microtarefa). Se não há traço de laser na tela
// nem botão apertado, o pedido é largado: o próprio `loop()` já marcou `isRunning = false`, então o
// Excalidraw liga o laço de novo sozinho quando o laser for usado (`updatePath` → `start`). O
// `cancelAnimationFrame` acompanha os pedidos adiados. Fica instalado de vez (desinstalar com um
// quadro do laser ainda agendado deixaria o laço correndo de novo); nenhum outro pedido é tocado.

let instalado = false;

export function calcarLacoDoLaser() {
  if (instalado || typeof window === 'undefined') return;
  instalado = true;
  const raf = window.requestAnimationFrame.bind(window);
  const cancelar = window.cancelAnimationFrame.bind(window);
  // id falso (negativo) → id real (0 = ainda decidindo)
  const adiados = new Map<number, number>();
  let proximo = -1;
  let apertado = 0;
  window.addEventListener('pointerdown', () => (apertado = Date.now()), true);
  window.addEventListener('pointerup', () => (apertado = 0), true);
  window.addEventListener('pointercancel', () => (apertado = 0), true);

  const camada = () => document.querySelector('.LaserToolOverlayCanvas');
  const laserNaTela = (c: Element) => {
    for (const p of c.querySelectorAll('path')) if ((p.getAttribute('d') || '').trim()) return true;
    return false;
  };

  window.requestAnimationFrame = (f: FrameRequestCallback) => {
    if (f.name !== 'bound loop') return raf(f);
    const c = camada();
    if (!c) return raf(f);
    const id = proximo--;
    adiados.set(id, 0);
    queueMicrotask(() => {
      if (!adiados.has(id)) return; // cancelado nesse meio-tempo
      if (!apertado && !laserNaTela(c)) {
        adiados.delete(id);
        return;
      }
      adiados.set(
        id,
        raf((t) => {
          adiados.delete(id);
          f(t);
        }),
      );
    });
    return id;
  };
  window.cancelAnimationFrame = (id: number) => {
    if (adiados.has(id)) {
      const real = adiados.get(id)!;
      adiados.delete(id);
      if (real) cancelar(real);
      return;
    }
    cancelar(id);
  };
}
