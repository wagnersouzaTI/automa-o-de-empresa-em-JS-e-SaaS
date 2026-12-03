// Avisa o painel em tempo real quando algo muda.
import { EventEmitter } from 'node:events';

export const eventos = new EventEmitter();
eventos.setMaxListeners(100);

export const log = (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), ...a);
