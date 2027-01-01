import { Button, InputGroup, InputGroupAddon, InputGroupInput } from '@cbrl/design'
import { X } from 'lucide-react'
import { useRef } from 'react'

/**
 * The description, with a shortcut to clear it. A bank entry shows its bank
 * name as the placeholder: cleared, the entry goes back to it on save.
 */
export function DescriptionField({
  value,
  onChange,
  bankName,
}: {
  value: string
  onChange: (value: string) => void
  bankName: string | null
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <InputGroup>
      <InputGroupInput
        ref={input}
        id="entry-description"
        aria-label="Descrição"
        autoComplete="off"
        placeholder={bankName ?? 'Mercado, aluguel, salário…'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value !== '' && (
        <InputGroupAddon>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Limpar"
            className="text-muted-foreground -mr-1.5"
            onClick={() => {
              onChange('')
              input.current?.focus()
            }}
          >
            <X />
          </Button>
        </InputGroupAddon>
      )}
    </InputGroup>
  )
}
