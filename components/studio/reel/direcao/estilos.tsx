// Os estilos da direção de arte. Cada um é um sistema: a grade, a letra, o ritmo e a forma de usar a
// foto mudam juntos. Cada estilo entrega Abertura (gancho), Cena e Fecho (chamada final), mais o Titulo
// que o personagem usa quando apresenta.
import type { Estilo } from "../../../../convex/lib/direcao";
import { Bastidor, CRU } from "./bastidor";
import { Cartaz, SECO } from "./cartaz";
import { Cinema, NOITE } from "./cinema";
import { Colagem } from "./colagem";
import type { Sistema } from "./comum";
import { QUENTE, Retro } from "./retro";
import { Revista } from "./revista";
import { Vitrine } from "./vitrine";

export type { AberturaProps, FechoProps, TituloProps } from "./comum";
export { Letreiro } from "./letreiro";

export const SISTEMAS: Record<Estilo, Sistema> = { revista: Revista, cartaz: Cartaz, bastidor: Bastidor, cinema: Cinema, colagem: Colagem, vitrine: Vitrine, retro: Retro };
export { CRU, NOITE, QUENTE, SECO };

/** Post gravado antes do motor de movimento: colagem, vitrine e retrô ainda usavam a casa emprestada, e saem como saíam. */
export const SISTEMAS_ANTIGOS: Record<Estilo, Sistema> = { ...SISTEMAS, colagem: Revista, vitrine: Revista, retro: Cartaz };
