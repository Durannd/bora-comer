// Função que o servidor disse estar fora do ar: por uma hora, nesta aba, a tela avisa em vez de convidar a tentar.
const CHAVE = "ravi:fora-do-ar:";
const VALE_MS = 60 * 60 * 1000;

export function marcarForaDoAr(funcao: string, agora = Date.now()): void {
  try {
    window.sessionStorage.setItem(CHAVE + funcao, String(agora));
  } catch {
    // Aba privada: só não lembra.
  }
}

export function estaForaDoAr(funcao: string, agora = Date.now()): boolean {
  try {
    const em = Number(window.sessionStorage.getItem(CHAVE + funcao));
    return em > 0 && agora - em < VALE_MS;
  } catch {
    return false;
  }
}
