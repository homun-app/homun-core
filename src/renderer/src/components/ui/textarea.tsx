// C1 (fase linguaggio): Textarea — l'area di testo del catalogo, gemella
// dell'Input (stesse classi del campo: FIELD_CLASS), che cresce col testo:
// l'altezza minima è una variante chiusa, il resto lo decide il contenuto.
// K4a (fase conversione-chat): `surface` dice DOVE sta — sulla pagina (il
// default) · dentro una card in chat (la bozza in modifica): lì è l'incavo
// del catalogo (CardBlock: fondo card, nessun bordo visibile) che si fa
// modificabile, con l'anello del fuoco del sistema.
import * as React from 'react'
import { cn } from '../../lib/utils'
import { FIELD_CLASS } from './input'

export type TextareaMin = 'sm' | 'md' | 'lg'
/** dove sta l'area: sulla pagina (il default) · dentro una card in chat */
export type TextareaSurface = 'page' | 'card'

const MIN: Record<TextareaMin, string> = {
  sm: 'min-h-16', // quattro righe corte (la descrizione di una skill)
  md: 'min-h-24', // il corpo di un messaggio (la bozza da confermare)
  lg: 'min-h-40' // le istruzioni lunghe (il codice in markdown)
}

/** Il fondo e il bordo, per dove sta: il campo di fabbrica (bordo input, fondo trasparente) · l'incavo sulla card. */
const SURFACE: Record<TextareaSurface, string> = {
  page: '',
  card: 'border-transparent bg-card'
}

function Textarea({ min = 'sm', surface = 'page', className, ...props }: React.ComponentProps<'textarea'> & {
  /** l'altezza minima: sm 64 (default) · md 96 · lg 160 — poi cresce col testo */
  min?: TextareaMin
  /** dove sta: `page` (il default) · `card`, dentro una card in chat — l'incavo (fondo card, nessun bordo) che si fa modificabile */
  surface?: TextareaSurface
}) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        'w-full resize-y py-2 placeholder:text-muted-foreground',
        MIN[min],
        FIELD_CLASS,
        SURFACE[surface],
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
