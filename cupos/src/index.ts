import express, { Request, Response } from "express";
import { iniciarGrpc } from "./grpc";

const PORT = Number(process.env.PORT ?? 3001);
const RETARDO_MS = Number(process.env.RETARDO_MS ?? 0);

// los tres dias de la tarjeta y cinco recursos propios del tema
export const cupos = new Map<string, number>([
    ["LUNES", 30],
    ["MARTES", 4],
    ["MIERCOLES", 0],
    ["JUEVES", 20],
    ["VIERNES", 15],
    ["SABADO", 8],
    ["DOMINGO", 6],
    ["FERIADO", 3],
]);

const app = express();
app.use(express.json());

app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", servicio: "cupos", sistema: "AQUAMANTA", rev: "TGA-7" });
});

app.listen(PORT, () => {
    console.log("servicio de cupos escuchando en el puerto: " + PORT + " retardo: " + RETARDO_MS + "ms");
});

iniciarGrpc(cupos, RETARDO_MS);
