// Os quatro estilos da direção de arte. Cada um é um sistema: a grade, a letra, o ritmo e a forma de usar a
// foto mudam juntos. Cada estilo entrega Abertura (gancho), Cena e Fecho (chamada final), mais o Titulo
// que o personagem usa quando apresenta.
import type { Estilo } from "../../../../convex/lib/direcao";
import { Bastidor, CRU } from "./bastidor";
import { Cartaz, SECO } from "./cartaz";
import { Cinema, NOITE } from "./cinema";
import type { Sistema } from "./comum";
import { Revista } from "./revista";

export type { AberturaProps, FechoProps, TituloProps } from "./comum";
export { Letreiro } from "./letreiro";

export const SISTEMAS: Record<Estilo, Sistema> = { revista: Revista, cartaz: Cartaz, bastidor: Bastidor, cinema: Cinema, colagem: Revista, vitrine: Revista, retro: Cartaz };
export { CRU, NOITE, SECO };
