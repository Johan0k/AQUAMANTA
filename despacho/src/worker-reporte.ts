import { parentPort, workerData } from "node:worker_threads";
import { crearAleatorio } from "./aleatorio";

interface Recurso {
  id: string;
  cupo: number;
}
interface Fila {
  id: string;
  solicitadas: number;
  atendidas: number;
  rechazadas: number;
  diasSobredemanda: number;
}

const { nombreSistema, n, recursos } = workerData as {
  nombreSistema: string;
  n: number;
  recursos: Recurso[];
};

// una sola secuencia para esta solicitud
const r = crearAleatorio(nombreSistema);

const filas: Fila[] = recursos.map((recurso) => ({
  id: recurso.id,
  solicitadas: 0,
  atendidas: 0,
  rechazadas: 0,
  diasSobredemanda: 0,
}));

for (let dia = 0; dia < n; dia++) {
  for (let i = 0; i < recursos.length; i++) {
    const cupo = recursos[i].cupo;
    const k = Math.floor(r() * 8);
    let demanda = 0;
    for (let s = 0; s < k; s++) {
      demanda += 1 + Math.floor(r() * 6);
    }
    const atendidas = Math.min(demanda, cupo);
    const rechazadas = demanda - atendidas;
    const fila = filas[i];
    fila.solicitadas += demanda;
    fila.atendidas += atendidas;
    fila.rechazadas += rechazadas;
    if (demanda > cupo) fila.diasSobredemanda++;
  }
}

parentPort!.postMessage({ registros: n, recursos: filas });
