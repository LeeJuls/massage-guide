/** The same mark in the list and on the body: a circle for the sore area, a square for a connected muscle. */
export function StepMark({ number, role }: { number: number; role: 'local' | 'connected' }) {
  return <span className={`mark mark-${role}`} aria-hidden="true">{number}</span>;
}
