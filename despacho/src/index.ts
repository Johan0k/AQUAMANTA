import path from "node:path";
import { randomUUID } from "node:crypto";
import { Worker } from "node:worker_threads";
import express, { Request, Response } from "express";
import { status } from "@grpc/grpc-js";
import { consultarCupo, despachar, codigo } from "./grpc-cliente";
import { ESTADO } from "./control-calidad";

const PORT = Number(process.env.PORT ?? 3000);
const SISTEMA = "AQUAMANTA";
const REV = "TGA-7";
const MAX_VIAJES_POR_BARRIO = 2;
const N_POR_DEFECTO = 25_000_000;

// recursos de la tarjeta, en su orden: solo estos entran al reporte
const RECURSOS_TARJETA = [
    { id: "LUNES", cupo: 30 },
    { id: "MARTES", cupo: 4 },
    { id: "MIERCOLES", cupo: 0 },
];

interface Registro {
    estado: "procesando" | "listo";
    recurso: string;
    cantidad: number;
    barrio: string;
    respuesta?: unknown;
}

const claves = new Map<string, Registro>();
const viajesPorBarrio = new Map<string, number>();
let contador = 0;

const app = express();
app.use(express.json());

function responderError(res: Response, codigoHttp: number, error: string, motivo: string) {
    res.status(codigoHttp).json({ error, motivo });
}

function responderGrpc(res: Response, err: any) {
    const detalle = err?.details ?? "error del servicio interno";
    switch (err?.code) {
        case status.INVALID_ARGUMENT:
            return responderError(res, 400, "DATOS_INVALIDOS", detalle);
        case status.NOT_FOUND:
            return responderError(res, 404, "NOT_FOUND", detalle);
        case status.FAILED_PRECONDITION:
            return responderError(res, 409, "FAILED_PRECONDITION", detalle);
        case status.ALREADY_EXISTS:
            return responderError(res, 422, "ALREADY_EXISTS", detalle);
        case status.UNAVAILABLE:
            return responderError(res, 503, "UNAVAILABLE", detalle);
        case status.DEADLINE_EXCEEDED:
            return responderError(res, 504, "DEADLINE_EXCEEDED", detalle);
        default:
            return responderError(res, 500, "ERROR_INTERNO", detalle);
    }
}

app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", servicio: "despacho", sistema: SISTEMA, rev: REV });
});

// GET /recurso/:id
app.get("/recurso/:id", async (req: Request, res: Response) => {
    try {
        const cupo = await consultarCupo(String(req.params.id));
        res.json({ recurso: cupo.recurso, disponible: cupo.disponible });
    } catch (e) {
        responderGrpc(res, e);
    }
});

// POST /despachos
app.post("/despachos", async (req: Request, res: Response) => {
    const { recurso, cantidad, barrio } = req.body ?? {};

    if (typeof recurso !== "string" || recurso.trim() === "") {
        return responderError(res, 400, "DATOS_INVALIDOS", "recurso es obligatorio");
    }
    if (typeof barrio !== "string" || barrio.trim() === "") {
        return responderError(res, 400, "DATOS_INVALIDOS", "barrio es obligatorio");
    }
    if (typeof cantidad !== "number" || !Number.isInteger(cantidad) || cantidad <= 0) {
        return responderError(res, 400, "DATOS_INVALIDOS", "cantidad debe ser un entero mayor que 0");
    }

    const encabezado = req.header("Idempotency-Key");
    const clave = encabezado && encabezado.trim() !== "" ? encabezado.trim() : "auto-" + randomUUID();

    // idempotencia antes de la regla propia
    const previo = claves.get(clave);
    if (previo) {
        if (previo.recurso !== recurso || previo.cantidad !== cantidad || previo.barrio !== barrio) {
            return responderError(res, 422, "CLAVE_REUTILIZADA", "la clave " + clave + " ya se uso con otros datos");
        }
        if (previo.estado === "procesando") {
            return responderError(res, 409, "CLAVE_EN_CURSO", "la clave " + clave + " sigue en proceso");
        }
        res.setHeader("Idempotent-Replayed", "true");
        return res.status(201).json(previo.respuesta);
    }

    const viajes = viajesPorBarrio.get(barrio) ?? 0;
    if (viajes + cantidad > MAX_VIAJES_POR_BARRIO) {
        return responderError(
            res,
            422,
            "REGLA_NEGOCIO",
            "el barrio " + barrio + " ya recibio " + viajes + " viajes y el maximo es 2"
        );
    }

    claves.set(clave, { estado: "procesando", recurso, cantidad, barrio });

    try {
        const despacho = await despachar(recurso, barrio, cantidad, clave);
        const registro = {
            id: "DSP-" + String(++contador).padStart(6, "0"),
            recurso: despacho.recurso,
            barrio: despacho.barrio,
            cantidad: despacho.cantidad,
            restante: despacho.restante,
            clave: despacho.clave,
            fecha: new Date().toISOString(),
        };
        viajesPorBarrio.set(barrio, viajes + cantidad);
        claves.set(clave, { estado: "listo", recurso, cantidad, barrio, respuesta: registro });
        res.status(201).json(registro);
    } catch (e) {
        claves.delete(clave);
        responderGrpc(res, e);
    }
});

// GET /reporte
app.get("/reporte", (req: Request, res: Response) => {
    let n = N_POR_DEFECTO;
    const crudo = req.query.n;
    if (crudo !== undefined) {
        const valor = Number(crudo);
        if (!Number.isInteger(valor) || valor <= 0) {
            return responderError(res, 400, "DATOS_INVALIDOS", "n debe ser un entero mayor que 0");
        }
        n = valor;
    }

    const inicio = Date.now();
    const worker = new Worker(path.join(__dirname, "worker-reporte.js"), {
        workerData: { nombreSistema: SISTEMA, n, recursos: RECURSOS_TARJETA },
    });
    worker.on("message", (resultado) => {
        res.json({ ...resultado, duracionMs: Date.now() - inicio });
    });
    worker.on("error", (err: Error) => {
        responderError(res, 500, "ERROR_INTERNO", err.message);
    });
});

app.listen(PORT, () => {
    console.log("servicio de despachos escuchando en el puerto: " + PORT + " (" + ESTADO + ")");
});
