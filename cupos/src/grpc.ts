import path from "node:path";
import * as grpc from "@grpc/grpc-js";
import * as protoLoader from "@grpc/proto-loader";

const GRPC_PORT = Number(process.env.GRPC_PORT ?? 50051);

const definicion = protoLoader.loadSync(path.join(__dirname, "../proto/cupos.proto"), {
    keepCase: true,
    defaults: true,
});

const paquete = grpc.loadPackageDefinition(definicion) as any;

interface SolicitudCupo {
    recurso: string;
}
interface Cupo {
    recurso: string;
    disponible: number;
}
interface SolicitudDespacho {
    recurso: string;
    barrio: string;
    cantidad: number;
    clave: string;
}
interface Despacho {
    recurso: string;
    barrio: string;
    cantidad: number;
    restante: number;
    clave: string;
}
interface DespachoHecho {
    recurso: string;
    barrio: string;
    cantidad: number;
    despacho: Despacho;
}

const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// un despacho por clave: si la clave vuelve con los mismos datos no se descuenta otra vez
const despachosHechos = new Map<string, DespachoHecho>();

export function iniciarGrpc(cupos: Map<string, number>, retardoMs: number) {
    async function consultarCupo(
        call: grpc.ServerUnaryCall<SolicitudCupo, Cupo>,
        callback: grpc.sendUnaryData<Cupo>
    ) {
        if (retardoMs > 0) await esperar(retardoMs);

        const recurso = call.request.recurso;
        const disponible = cupos.get(recurso);
        if (disponible === undefined) {
            callback({ code: grpc.status.NOT_FOUND, details: "recurso no encontrado: " + recurso }, null);
            return;
        }
        callback(null, { recurso, disponible });
    }

    async function despachar(
        call: grpc.ServerUnaryCall<SolicitudDespacho, Despacho>,
        callback: grpc.sendUnaryData<Despacho>
    ) {
        if (retardoMs > 0) await esperar(retardoMs);

        const { recurso, barrio, cantidad, clave } = call.request;

        const previo = clave ? despachosHechos.get(clave) : undefined;
        if (previo) {
            if (previo.recurso === recurso && previo.barrio === barrio && previo.cantidad === cantidad) {
                console.log("[idempotencia] clave " + clave + " repetida: se devuelve el despacho original");
                callback(null, previo.despacho);
                return;
            }
            console.log("[idempotencia] clave " + clave + " ya usada con otros datos");
            callback({ code: grpc.status.ALREADY_EXISTS, details: "clave ya usada con otros datos: " + clave }, null);
            return;
        }

        if (!Number.isInteger(cantidad) || cantidad <= 0) {
            callback({ code: grpc.status.INVALID_ARGUMENT, details: "cantidad invalida" }, null);
            return;
        }

        const disponible = cupos.get(recurso);
        if (disponible === undefined) {
            callback({ code: grpc.status.NOT_FOUND, details: "recurso no encontrado: " + recurso }, null);
            return;
        }
        if (disponible < cantidad) {
            callback({ code: grpc.status.FAILED_PRECONDITION, details: "cupo insuficiente para " + recurso }, null);
            return;
        }

        const restante = disponible - cantidad;
        cupos.set(recurso, restante);
        const despacho: Despacho = { recurso, barrio, cantidad, restante, clave };
        if (clave) despachosHechos.set(clave, { recurso, barrio, cantidad, despacho });
        console.log("[cupos] despachados " + cantidad + " viajes en " + recurso + " a " + barrio + ", quedan " + restante);
        callback(null, despacho);
    }

    const servidor = new grpc.Server();
    servidor.addService(paquete.acueducto.Cupos.service, {
        ConsultarCupo: consultarCupo,
        Despachar: despachar,
    });
    servidor.bindAsync(`0.0.0.0:${GRPC_PORT}`, grpc.ServerCredentials.createInsecure(), (err) => {
        if (err) throw err;
        console.log("GRPC de cupos escuchando en el puerto: " + GRPC_PORT);
    });
}
