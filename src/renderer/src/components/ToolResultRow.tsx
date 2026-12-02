// B3 (fase box-motore-auto): la riga di un RISULTATO di strumento. Quella di
// sempre non cambia (la riga «risultato», il segno e «errore», il testo nel
// dettaglio che si apre). L'errore del MOTORE del box parla in PAROLE e
// resta VISIBILE senza aprirla: la frase del catalogo con l'azione («Il
// computer dei bot è spento: lo sto riaccendendo», «… non parte: apri
// Impostazioni → Computer dei bot», «… non è disponibile») e il motivo
// tecnico, l'inglese del daemon, chiuso nei «Dettagli tecnici» — la card in
// errore divisa in due di K3. Mai la parola Docker: con il motore Apple non
// la scrive nemmeno il daemon (sandbox/index.ts).
import { useLingui } from '@lingui/react/macro'
import { SquareTerminal, TriangleAlert } from 'lucide-react'
import type { TranscriptEntry } from '../../../shared/types'
import { erroreMotoreBoxDi } from '../lib/ui-text'
import { SystemRow, SystemText } from './DecidedRow'
import { TechDetails } from './ui/tech-details'
import { Text } from './ui/text'

export function ToolResultRow({ entry }: { entry: TranscriptEntry }) {
  // K2: useLingui, così la frase del catalogo cambia lingua col resto
  const { t } = useLingui()
  const motore = erroreMotoreBoxDi(entry.meta)
  if (motore) {
    return (
      <div data-testid="tool-result-engine-error">
        <Text size="small" tone="destructive" shrink={false}>
          <TriangleAlert className="inline-block size-4 align-text-bottom" aria-hidden="true" /> {motore.frase}
        </Text>
        {motore.tecnico !== null && <TechDetails testo={motore.tecnico} testId="tool-result-engine-details" />}
      </div>
    )
  }
  return (
    <details>
      <SystemRow icon={SquareTerminal} tone={entry.meta?.error ? 'destructive' : 'neutral'}>
        {t`risultato`}
        {/* l'errore lo dice l'icona lucide (DS4: prima il glifo ⚠), nello stesso tono rosso della riga */}
        {entry.meta?.error ? (
          <>
            {' '}<TriangleAlert className="inline-block size-4 align-text-bottom" aria-hidden="true" />{' '}{t`errore`}
          </>
        ) : null}
      </SystemRow>
      <SystemText text={entry.content} className="max-h-64" />
    </details>
  )
}
