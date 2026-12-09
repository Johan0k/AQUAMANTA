import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";

const DIRECCION = process.env.CUPOS_GRPC ?? "localhost:50051";
const PLAZO_MS = 2000;
const INTENTOS = 3;

const definicion = protoLoader.loadSync(path.join(__dirname, "../proto/cupos.proto"), {
    keepCase: true,
    defaults: true,
});

const paquete = grpc.loadPackageDefinition(definicion) as any;
const cliente = new paquete.acueducto.Cupos(DIRECCION, grpc.credentials.createInsecure());

export interface Cupo {
    recurso: string;
    disponible: number;
}

export interface Despacho {
    recurso: string;
    barrio: string;
    cantidad: number;
    restante: number;
    clave: string;
}

const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function unaVez(metodo: string, peticion: unknown): Promise<any> {
    return new Promise((resolver, rechazar) => {
        const plazo = new Date(Date.now() + PLAZO_MS);
        cliente[metodo](peticion, { deadline: plazo }, (err: grpc.ServiceError | null, respuesta: unknown) => {
            if (err) rechazar(err);
            else resolver(respuesta);
        });
    });
}

// reintentos con retroceso exponencial solo ante UNAVAILABLE y DEADLINE_EXCEEDED
async function conReintentos(metodo: string, peticion: unknown): Promise<any> {
    let ultimo: grpc.ServiceError | undefined;
    for (let intento = 1; intento <= INTENTOS; intento++) {
        try {
            return await unaVez(metodo, peticion);
        } catch (e) {
            const err = e as grpc.ServiceError;
            ultimo = err;
            const reintentable = err.code === grpc.status.UNAVAILABLE || err.code === grpc.status.DEADLINE_EXCEEDED;
            if (!reintentable || intento === INTENTOS) break;
            console.log("[reintento] " + metodo + " intento " + intento + " fallo con " + codigo(err.code));
            await esperar(200 * 2 ** (intento - 1));
        }
    }
    throw ultimo;
}

export function consultarCupo(recurso: string): Promise<Cupo> {
    return conReintentos("ConsultarCupo", { recurso });
}

export function despachar(recurso: string, barrio: string, cantidad: number, clave: string): Promise<Despacho> {
    return conReintentos("Despachar", { recurso, barrio, cantidad, clave });
}

export function codigo(estado: number): string {
    return grpc.status[estado] ?? String(estado);
}
