// C1 (fase linguaggio): Text — il testo del catalogo. Le taglie sono QUELLE
// dei token (page, title, body, small, caption, reading), ognuna con la sua
// interlinea; il tono decide il COLORE (normale, grigio, errore). Fuori da
// components/ui/ non si sceglie più la taglia di un testo col className: si
// chiede il pezzo. Il peso resta al chiamante SOLO come variante chiusa
// (normal, medium, semibold — i tre del tema).
//
// Fase migrazione-catalogo (M1): il testo non è sempre un paragrafo. Per
// spostare sulle pagine il testo scritto a mano SENZA cambiare un pixel
// (codemod «testo», M2; applicazione, M3) Text rende anche il tag che quel
// testo ha già (`as`) e sa non mettere la taglia (`size="inherit"`) né il
// min-w-0 (`shrink={false}`). Con le prop di prima le classi sono quelle di
// prima, byte per byte.
import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'

export type TextSize = 'page' | 'title' | 'body' | 'small' | 'caption' | 'reading' | 'inherit'
export type TextTone = 'normal' | 'muted' | 'destructive' | 'ok' | 'waiting' | 'primary'
export type TextWeight = 'normal' | 'medium' | 'semibold'
/** Il tag che il testo è davvero: un paragrafo (il default), un pezzo di riga, un'etichetta, un titolo, una voce… */
export type TextTag = 'p' | 'span' | 'div' | 'label' | 'h2' | 'h3' | 'strong' | 'li' | 'figcaption' | 'legend'

/** Le taglie con una classe loro: `inherit` non ce l'ha (la taglia viene dal padre). */
const SIZE: Record<Exclude<TextSize, 'inherit'>, string> = {
  page: 'text-page',
  title: 'text-title',
  body: 'text-body',
  small: 'text-small',
  caption: 'text-caption',
  reading: 'text-reading'
}

const TONE: Record<TextTone, string> = {
  normal: '',
  muted: 'text-muted-foreground',
  destructive: 'text-destructive',
  // K2 (fase conversione-chat): l'esito in cima alle card in chat — riuscito
  // (il verde dei grafici) e l'attesa (l'ambra: l'avviso dei terzi)
  ok: 'text-chart-2',
  waiting: 'text-waiting',
  // K4a (fase conversione-chat): l'inchiostro dell'app (primary) — lo stato
  // che LAVORA («al lavoro»): lo stesso colore dei link e dell'anello del fuoco
  primary: 'text-primary'
}

const WEIGHT: Record<TextWeight, string> = {
  normal: '',
  medium: 'font-medium',
  semibold: 'font-semibold'
}

/** Gli attributi del tag che Text rende — quelli del PADRE no: `ref` non si passa (le voci con ref restano a mano). */
type AttributiDi<TAG extends TextTag> = TAG extends keyof React.JSX.IntrinsicElements ? Omit<React.JSX.IntrinsicElements[TAG], 'ref'> : never

export type TextProps<TAG extends TextTag = 'p'> = {
  /** il tag: p (default) · span · div · label (con `htmlFor`) · h2 · h3 · strong · li · figcaption · legend */
  as?: TAG
  /** la taglia: page 28 · title 20 · body 14 (default) · small 13 · caption 12 · reading 16 · inherit (nessuna classe: viene dal padre) */
  size?: TextSize
  /** il tono: normale · grigio (le seconde righe) · errore · riuscito · attesa · l'inchiostro dell'app (chi lavora) */
  tone?: TextTone
  /** il peso: 400 (default) · 500 (etichette e titoli di riga) · 600 (titoli) */
  weight?: TextWeight
  /** su una riga sola, col ellissi */
  truncate?: boolean
  /** può stringersi sotto il suo contenuto in una riga flessibile (default): porta min-w-0; `false` quando il testo deve tenere la sua larghezza */
  shrink?: boolean
  children: ReactNode
  className?: string
  testId?: string
} & AttributiDi<TAG>

/**
 * Il testo: taglia dei token (con la sua interlinea), tono e peso come
 * varianti chiuse, nel tag che è davvero (`as`). `truncate` decide se la riga
 * si taglia; `shrink` se può stringersi (min-w-0). Gli altri attributi —
 * quelli del tag scelto — passano al tag (di una label anche `htmlFor`).
 */
export function Text<TAG extends TextTag = 'p'>({ as, size = 'body', tone = 'normal', weight = 'normal', truncate, shrink = true, className, children, testId, ...rest }: TextProps<TAG>): ReactNode {
  const Tag = as ?? 'p'
  return (
    <Tag
      className={cn(shrink && 'min-w-0', size === 'inherit' ? null : SIZE[size], TONE[tone], WEIGHT[weight], truncate && 'truncate', className)}
      {...(testId ? { 'data-testid': testId } : {})}
      // gli attributi passano al tag qualunque sia: il tipo giusto per quel tag lo controlla chi chiama (AttributiDi<TAG>)
      {...(rest as React.HTMLAttributes<HTMLElement>)}
    >
      {children}
    </Tag>
  )
}
