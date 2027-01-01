import { cn, Switch } from '@cbrl/design'
import type { ReactNode } from 'react'

/**
 * One line of a grouped list in the transaction dialog, as in Apple's
 * Calendar: an icon, the label, and the control (or the value) on the right.
 * Goes inside a `GroupedList`.
 */
export function FormRow({
  icon,
  label,
  htmlFor,
  control,
  children,
}: {
  /** An icon or a small mark (a color, a bank); decorative. */
  icon?: ReactNode
  label: ReactNode
  /** Id of the control the label names. */
  htmlFor?: string
  control?: ReactNode
  /** Under the line: a hint, a rarer option. */
  children?: ReactNode
}) {
  return (
    <li className="group/row flex min-w-0 gap-3 pl-4 text-sm">
      {icon !== undefined && (
        <span
          aria-hidden
          className="text-muted-foreground grid h-12 w-5 shrink-0 place-items-center [&_svg]:size-5"
        >
          {icon}
        </span>
      )}
      <div className="border-border-subtle min-w-0 flex-1 border-b pr-4 group-last/row:border-b-0">
        <div className="flex min-h-12 min-w-0 items-center justify-between gap-3">
          {htmlFor === undefined ? (
            <span className="min-w-0 truncate">{label}</span>
          ) : (
            <label htmlFor={htmlFor} className="shrink-0">
              {label}
            </label>
          )}
          {control}
        </div>
        {children !== undefined && (
          <div className="text-muted-foreground -mt-1.5 grid justify-items-start gap-1.5 pb-3">
            {children}
          </div>
        )}
      </div>
    </li>
  )
}

/** A switch row that says under it what being on means. */
export function SwitchRow({
  id,
  icon,
  label,
  description,
  checked,
  disabled,
  onChange,
  children,
}: {
  id: string
  icon?: ReactNode
  label: string
  description?: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
  children?: ReactNode
}) {
  const extra = description !== undefined || children !== undefined
  return (
    <FormRow
      icon={icon}
      label={label}
      htmlFor={id}
      control={
        <Switch
          id={id}
          checked={checked}
          disabled={disabled}
          aria-describedby={description === undefined ? undefined : `${id}-hint`}
          onCheckedChange={onChange}
        />
      }
    >
      {extra ? (
        <>
          {description !== undefined && (
            <p id={`${id}-hint`} className="text-xs">
              {description}
            </p>
          )}
          {children}
        </>
      ) : undefined}
    </FormRow>
  )
}

/** What reading and editing show differently: one fades in where the other was, in the same sheet. */
export function ModeFade({ animated, children }: { animated: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        'grid grid-cols-[minmax(0,1fr)] gap-4 max-md:gap-5',
        animated && 'animate-in fade-in-0 duration-300 motion-reduce:animate-none',
      )}
    >
      {children}
    </div>
  )
}
