import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import type { PalyazatokSettings } from '../../services/content/types';
import { createEventId, trackEvent } from '../../utils/tracking';
import { palyazatokForm } from './palyazatokContent';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type FormValues = {
  name: string;
  email: string;
  phone: string;
  company: string;
  message: string;
  website: string;
};

type FormErrors = Partial<Record<keyof FormValues, string>>;

type SubmitState = 'idle' | 'submitting' | 'success' | 'error';

const emptyValues: FormValues = {
  name: '',
  email: '',
  phone: '',
  company: '',
  message: '',
  website: '',
};

function validate(values: FormValues): FormErrors {
  const errors: FormErrors = {};
  const { messages } = palyazatokForm;

  if (!values.name.trim()) errors.name = messages.required;
  if (!values.email.trim()) {
    errors.email = messages.required;
  } else if (!EMAIL_RE.test(values.email.trim())) {
    errors.email = messages.invalidEmail;
  }
  if (!values.phone.trim()) errors.phone = messages.required;
  if (!values.company.trim()) errors.company = messages.required;

  return errors;
}

type PalyazatokFormProps = {
  content: Pick<
    PalyazatokSettings,
    'formSubmit' | 'formPrivacyText' | 'formPrivacyLink' | 'formPrivacyLinkLabel'
  >;
};

export default function PalyazatokForm({ content }: PalyazatokFormProps) {
  const [values, setValues] = useState<FormValues>(emptyValues);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitState, setSubmitState] = useState<SubmitState>('idle');
  const [statusMessage, setStatusMessage] = useState('');

  const endpoint = palyazatokForm.submitEndpoint.trim();

  function updateField(field: keyof FormValues, value: string) {
    setValues((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const nextErrors = validate(values);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    if (!endpoint) {
      setSubmitState('error');
      setStatusMessage(palyazatokForm.messages.notConfigured);
      return;
    }

    setSubmitState('submitting');
    setStatusMessage('');

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          form: 'palyazat',
          name: values.name.trim(),
          email: values.email.trim(),
          phone: values.phone.trim(),
          company: values.company.trim(),
          message: values.message.trim(),
          website: values.website,
        }),
      });

      const payload = await response.json().catch(() => ({} as Record<string, unknown>));
      // Confirmed success only: HTTP 2xx and the API's explicit { ok: true }.
      if (!response.ok || payload.ok !== true) throw new Error('submit failed');

      trackEvent('generate_lead', {
        form_id: 'palyazat',
        form_name: 'palyazat',
        page_location: window.location.href,
        page_title: document.title,
        event_id: createEventId(),
      });

      setSubmitState('success');
      setStatusMessage(palyazatokForm.messages.success);
      setValues(emptyValues);
      setErrors({});
    } catch {
      setSubmitState('error');
      setStatusMessage(palyazatokForm.messages.error);
    }
  }

  return (
      <form onSubmit={handleSubmit} noValidate>
        <div className="field">
          <label htmlFor="palyazat-nev">Kapcsolattartó neve *</label>
          <input
            type="text"
            id="palyazat-nev"
            name="nev"
            value={values.name}
            onChange={(event) => updateField('name', event.target.value)}
            required
          />
          {errors.name && <span className="field-error">{errors.name}</span>}
        </div>
        <div className="field">
          <label htmlFor="palyazat-email">Email cím *</label>
          <input
            type="email"
            id="palyazat-email"
            name="email"
            value={values.email}
            onChange={(event) => updateField('email', event.target.value)}
            required
          />
          {errors.email && <span className="field-error">{errors.email}</span>}
        </div>
        <div className="field">
          <label htmlFor="palyazat-telefon">Telefonszám *</label>
          <input
            type="tel"
            id="palyazat-telefon"
            name="telefon"
            value={values.phone}
            onChange={(event) => updateField('phone', event.target.value)}
            required
          />
          {errors.phone && <span className="field-error">{errors.phone}</span>}
        </div>
        <div className="field">
          <label htmlFor="palyazat-ceg">Cég neve *</label>
          <input
            type="text"
            id="palyazat-ceg"
            name="ceg"
            value={values.company}
            onChange={(event) => updateField('company', event.target.value)}
            required
          />
          {errors.company && <span className="field-error">{errors.company}</span>}
        </div>
        <div className="field">
          <label htmlFor="palyazat-uzenet">További információt szeretnék</label>
          <textarea
            id="palyazat-uzenet"
            name="uzenet"
            rows={4}
            value={values.message}
            onChange={(event) => updateField('message', event.target.value)}
          />
        </div>
        <input
          type="text"
          name="website"
          value={values.website}
          onChange={(event) => updateField('website', event.target.value)}
          tabIndex={-1}
          autoComplete="off"
          className="kapcsolat-form__honeypot"
          aria-hidden="true"
        />
        <button className="btn" type="submit" disabled={submitState === 'submitting'}>
          {content.formSubmit}
        </button>
        {statusMessage && (
          <p
            className={`form-status form-status--${submitState === 'success' ? 'success' : 'error'}`}
            role="status"
          >
            {statusMessage}
          </p>
        )}
        <p className="privacy">
          {content.formPrivacyText}{' '}
          <Link to={content.formPrivacyLink}>{content.formPrivacyLinkLabel}</Link>
        </p>
      </form>
  );
}
