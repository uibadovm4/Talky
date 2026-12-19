import { Eye, EyeOff } from 'lucide-react'
import { useState, type InputHTMLAttributes } from 'react'

interface PasswordFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string
  error?: string
}

export function PasswordField({ label, error, id, ...inputProps }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false)
  const inputId = id ?? label.toLowerCase().replaceAll(' ', '-')
  return (
    <div className={`form-field${error ? ' has-error' : ''}`}>
      <label htmlFor={inputId}>{label}</label>
      <div className="password-input-wrap">
        <input id={inputId} type={visible ? 'text' : 'password'} aria-invalid={Boolean(error)} {...inputProps} />
        <button
          type="button"
          className="icon-button password-toggle"
          aria-label={visible ? 'Şifreyi gizle' : 'Şifreyi göster'}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOff size={19} /> : <Eye size={19} />}
        </button>
      </div>
      {error && <span className="field-error">{error}</span>}
    </div>
  )
}
