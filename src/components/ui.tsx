import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function Button({ children, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className={`button ${className}`} {...props}>{children}</button>;
}
export function ChoiceGroup({ name, label, hint, options, value, onChange }: {
  name: string; label: string; hint?: string; options: readonly { value: string; label: string }[];
  value: string; onChange: (value: string) => void;
}) {
  return <fieldset className="field"><legend>{label} <span className="required">*</span></legend>
    {hint && <p className="field-hint">{hint}</p>}
    <div className="choices">{options.map(option => <label className={`choice ${value === option.value ? 'selected' : ''}`} key={option.value}>
      <input required type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} />
      <span>{option.label}</span>
    </label>)}</div>
  </fieldset>;
}
export function SectionHeading({ eyebrow, children, description }: { eyebrow: string; children: ReactNode; description: string }) {
  return <div className="section-heading"><p className="eyebrow">{eyebrow}</p><h1 tabIndex={-1} id="page-title">{children}</h1><p className="description">{description}</p></div>;
}
