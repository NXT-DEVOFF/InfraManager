import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  ShieldCheck,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  ConfigBag,
  IntegrationKind,
  IntegrationPublic,
  SaveIntegrationInput,
  TestIntegrationResult,
} from '../../shared/types';
import { KIND_LIST, KIND_META, kindStyle, type CategoryId, type FieldDef, type KindMeta } from '../catalog';
import { formatLatency } from '../lib/format';
import { Modal, ModalCloseButton } from './Modal';
import { Spinner } from './ui';

type FormConfig = Record<string, string | boolean>;

interface IntegrationModalProps {
  editIntegration?: IntegrationPublic;
  initialKind?: IntegrationKind;
  categoryFilter?: CategoryId;
  cipherLabel?: string;
  onClose: () => void;
  onSaved: (saved: IntegrationPublic, created: boolean) => void;
}

const DEFAULT_NAMES: Record<IntegrationKind, string> = {
  proxmox: 'Mon cluster Proxmox',
  pterodactyl: 'Mon panneau Pterodactyl',
  calagopus: 'Mon panneau Calagopus',
  feather: 'Mon panneau FeatherPanel',
  ssh: 'Mon serveur',
  docker: 'Mon hôte Docker',
  discord_bot: 'Mon bot Discord',
  discord_webhook: 'Notifications Discord',
  http_monitor: 'Mon service HTTP',
};

function fieldDefaults(meta: KindMeta): FormConfig {
  const config: FormConfig = {};
  for (const field of meta.fields) {
    if (field.defaultValue !== undefined) config[field.key] = String(field.defaultValue);
  }
  return config;
}

function fieldConfigFromIntegration(meta: KindMeta, integration: IntegrationPublic): FormConfig {
  const config = fieldDefaults(meta);
  for (const field of meta.fields) {
    const value = integration.config[field.key];
    if (value === undefined || value === null) continue;
    config[field.key] = field.type === 'toggle' ? value === true || value === 'true' : String(value);
  }
  return config;
}

function isFieldVisible(field: FieldDef, config: FormConfig): boolean {
  if (!field.showIf) return true;
  return String(config[field.showIf.key] ?? '') === String(field.showIf.equals);
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function validateUrl(value: string): boolean {
  try {
    const normalized = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
    const url = new URL(normalized);
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname) && !/\s/.test(value);
  } catch {
    return false;
  }
}

export function IntegrationModal({ editIntegration, initialKind, categoryFilter, cipherLabel, onClose, onSaved }: IntegrationModalProps) {
  const startKind: IntegrationKind | null = editIntegration?.kind ?? initialKind ?? null;
  const startMeta = startKind ? KIND_META[startKind] : null;

  const [step, setStep] = useState<'pick' | 'form'>(startKind ? 'form' : 'pick');
  const [kind, setKind] = useState<IntegrationKind | null>(startKind);
  const [name, setName] = useState(editIntegration?.name ?? (startKind ? DEFAULT_NAMES[startKind] : ''));
  const [description, setDescription] = useState(editIntegration?.description ?? '');
  const [tags, setTags] = useState((editIntegration?.tags ?? []).join(', '));
  const [config, setConfig] = useState<FormConfig>(() =>
    startKind && startMeta
      ? editIntegration
        ? fieldConfigFromIntegration(startMeta, editIntegration)
        : fieldDefaults(startMeta)
      : {},
  );
  const [secrets, setSecrets] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [testResult, setTestResult] = useState<TestIntegrationResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const meta = kind ? KIND_META[kind] : null;
  const pickerKinds = useMemo(
    () => KIND_LIST.filter((item) => !categoryFilter || item.categoryId === categoryFilter),
    [categoryFilter],
  );

  const clearFeedback = (key?: string) => {
    setFormError('');
    setTestResult(null);
    if (key) {
      setErrors((current) => {
        if (!(key in current)) return current;
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  };

  const setConfigField = (key: string, value: string | boolean) => {
    setConfig((current) => ({ ...current, [key]: value }));
    clearFeedback(key);
  };

  const setSecret = (key: string, value: string) => {
    setSecrets((current) => ({ ...current, [key]: value }));
    clearFeedback(key);
  };

  const chooseKind = (nextKind: IntegrationKind) => {
    const nextMeta = KIND_META[nextKind];
    setKind(nextKind);
    setStep('form');
    if (!editIntegration) {
      setName(DEFAULT_NAMES[nextKind]);
      setDescription('');
      setTags('');
    }
    setConfig(fieldDefaults(nextMeta));
    setSecrets({});
    setRevealed({});
    setErrors({});
    setFormError('');
    setTestResult(null);
  };

  const backToPicker = () => {
    setStep('pick');
    setKind(null);
    setErrors({});
    setFormError('');
    setTestResult(null);
  };

  const validate = (): Record<string, string> => {
    const nextErrors: Record<string, string> = {};
    if (!meta) return nextErrors;
    if (!name.trim()) nextErrors.name = 'Donnez un nom à cette intégration.';
    else if (name.trim().length > 80) nextErrors.name = '80 caractères maximum.';
    if (description.trim().length > 240) nextErrors.description = '240 caractères maximum.';

    for (const field of meta.fields) {
      if (!isFieldVisible(field, config)) continue;
      if (field.type === 'toggle') continue;
      const raw = String((field.secret ? secrets[field.key] : config[field.key]) ?? '');
      const value = raw.trim();

      if (field.required) {
        if (field.secret) {
          const hasExisting = Boolean(editIntegration?.secretFields.includes(field.key));
          if (value.length === 0 && !hasExisting) nextErrors[field.key] = 'Ce champ est requis.';
        } else if (value.length === 0) {
          nextErrors[field.key] = 'Ce champ est requis.';
        }
      }

      if (field.type === 'number' && value !== '') {
        const parsed = Number(value);
        if (!Number.isFinite(parsed)) nextErrors[field.key] = 'Saisissez un nombre valide.';
        else if (field.min !== undefined && parsed < field.min) nextErrors[field.key] = `La valeur minimale est ${field.min}.`;
        else if (field.max !== undefined && parsed > field.max) nextErrors[field.key] = `La valeur maximale est ${field.max}.`;
      }

      if (field.type === 'url' && value !== '' && !nextErrors[field.key]) {
        if (!validateUrl(value)) nextErrors[field.key] = 'Adresse invalide. Exemple : https://exemple.com:8006';
      }

      if (field.key === 'host' && (kind === 'ssh') && value !== '' && /\s/.test(value)) {
        nextErrors[field.key] = 'L’hôte ne doit pas contenir d’espace.';
      }
      if (field.key === 'tokenId' && value !== '' && !/^[^@\s]+@[^!\s]+![^\s]+$/.test(value)) {
        nextErrors[field.key] = 'Format attendu : utilisateur@royaume!nom_du_jeton.';
      }
      if (field.key === 'webhookUrl' && value !== '' && !nextErrors[field.key] && !validateUrl(value)) {
        nextErrors[field.key] = 'URL de webhook invalide.';
      }
    }

    if (kind === 'pterodactyl') {
      const hasClient = Boolean((secrets.clientKey ?? '').trim()) || Boolean(editIntegration?.secretFields.includes('clientKey'));
      const hasApp = Boolean((secrets.appKey ?? '').trim()) || Boolean(editIntegration?.secretFields.includes('appKey'));
      if (!hasClient && !hasApp && !nextErrors.clientKey) {
        nextErrors.clientKey = 'Renseignez au moins la clé API client ou la clé API application.';
      }
    }
    return nextErrors;
  };

  const buildPayload = (): SaveIntegrationInput | null => {
    if (!meta || !kind) return null;
    const visibleFields = meta.fields.filter((field) => isFieldVisible(field, config));
    const cleanConfig: ConfigBag = {};
    for (const field of visibleFields) {
      if (field.type === 'toggle') {
        cleanConfig[field.key] = config[field.key] === true;
        continue;
      }
      const raw = String(config[field.key] ?? '').trim();
      if (!raw) continue;
      cleanConfig[field.key] = field.type === 'number' ? Number(raw) : raw;
    }
    const secretPayload: Record<string, string | null> = {};
    for (const field of meta.fields) {
      if (!field.secret) continue;
      if (!visibleFields.includes(field)) {
        if (editIntegration) secretPayload[field.key] = null;
        continue;
      }
      const raw = secrets[field.key] ?? '';
      if (raw.trim().length === 0) continue;
      secretPayload[field.key] = field.type === 'textarea' ? raw : raw.trim();
    }
    const parsedTags = tags
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean)
      .slice(0, 8);
    return {
      id: editIntegration?.id,
      kind,
      name: name.trim(),
      description: description.trim(),
      tags: parsedTags,
      config: cleanConfig,
      secrets: secretPayload,
    };
  };

  const runTest = async () => {
    if (!meta || testing || submitting) return;
    const validationErrors = validate();
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      setTestResult(null);
      setFormError('Corrigez les champs signalés avant de tester la connexion.');
      return;
    }
    const payload = buildPayload();
    if (!payload) return;
    setTesting(true);
    setFormError('');
    setTestResult(null);
    try {
      const result = await window.infra.testIntegration({
        id: payload.id,
        kind: payload.kind,
        name: payload.name,
        config: payload.config,
        secrets: payload.secrets,
      });
      setTestResult(result);
    } catch (error) {
      setTestResult({ ok: false, message: errorText(error, 'Le test a échoué.'), latencyMs: 0 });
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!meta || submitting || testing) return;
    const validationErrors = validate();
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      setFormError('Corrigez les champs signalés avant d’enregistrer.');
      setTestResult(null);
      return;
    }
    const payload = buildPayload();
    if (!payload) return;
    setSubmitting(true);
    setFormError('');
    try {
      const saved = await window.infra.saveIntegration(payload);
      onSaved(saved, !editIntegration);
    } catch (error) {
      setFormError(errorText(error, 'Enregistrement impossible.'));
      setSubmitting(false);
    }
  };

  const renderField = (field: FieldDef) => {
    if (!meta) return null;
    const id = `field-${meta.kind}-${field.key}`;
    const value = config[field.key];
    const error = errors[field.key];
    const describedBy = `${id}-help${error ? ` ${id}-error` : ''}`;
    const hasSavedSecret = Boolean(field.secret && editIntegration?.secretFields.includes(field.key));
    const help = hasSavedSecret
      ? 'Une valeur est déjà enregistrée. Laissez ce champ vide pour la conserver.'
      : field.help;
    const requiredMark = field.required ? <span className="field-required" aria-hidden="true">*</span> : null;

    if (field.type === 'toggle') {
      const checked = value === true;
      return (
        <div className="form-field form-field-toggle" key={field.key}>
          <div className="toggle-text">
            <div className="field-label" id={`${id}-label`}>{field.label}</div>
            {field.help ? <div className="field-help">{field.help}</div> : null}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-labelledby={`${id}-label`}
            className={`switch ${checked ? 'switch-on' : ''}`}
            onClick={() => setConfigField(field.key, !checked)}
          >
            <span className="switch-thumb" />
          </button>
        </div>
      );
    }

    return (
      <div className={`form-field ${error ? 'has-error' : ''}`} key={field.key}>
        <label className="field-label" htmlFor={id}>
          {field.label} {requiredMark}
        </label>
        {field.type === 'select' ? (
          <select
            id={id}
            className="input select"
            value={String(value ?? field.defaultValue ?? '')}
            onChange={(event) => setConfigField(field.key, event.target.value)}
            aria-describedby={help ? describedBy : undefined}
            aria-invalid={Boolean(error)}
          >
            {(field.options ?? []).map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ) : field.type === 'textarea' ? (
          <textarea
            id={id}
            className="input textarea mono-input"
            rows={field.rows ?? 5}
            value={String((field.secret ? secrets[field.key] : value) ?? '')}
            placeholder={hasSavedSecret ? 'Valeur déjà enregistrée — collez une nouvelle valeur pour la remplacer.' : field.placeholder}
            onChange={(event) => {
              if (field.secret) setSecret(field.key, event.target.value);
              else setConfigField(field.key, event.target.value);
            }}
            aria-describedby={describedBy}
            aria-invalid={Boolean(error)}
            spellCheck={false}
            autoComplete="off"
          />
        ) : field.secret ? (
          <div className="input-with-icon">
            <span className="input-leading-icon"><KeyRound size={15} /></span>
            <input
              id={id}
              className="input input-has-leading input-has-trailing"
              type={revealed[field.key] ? 'text' : 'password'}
              value={secrets[field.key] ?? ''}
              placeholder={hasSavedSecret ? '••••••••••••••••' : field.placeholder}
              onChange={(event) => setSecret(field.key, event.target.value)}
              aria-describedby={describedBy}
              aria-invalid={Boolean(error)}
              spellCheck={false}
              autoComplete="new-password"
            />
            <button
              type="button"
              className="input-trailing-btn"
              onClick={() => setRevealed((current) => ({ ...current, [field.key]: !current[field.key] }))}
              aria-label={revealed[field.key] ? 'Masquer la valeur' : 'Afficher la valeur'}
              title={revealed[field.key] ? 'Masquer' : 'Afficher'}
            >
              {revealed[field.key] ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        ) : (
          <input
            id={id}
            className={`input ${field.type === 'url' || field.type === 'number' ? 'mono-input' : ''}`}
            type={field.type === 'number' ? 'number' : 'text'}
            inputMode={field.type === 'number' ? 'numeric' : undefined}
            min={field.min}
            max={field.max}
            value={String(value ?? '')}
            placeholder={field.placeholder}
            onChange={(event) => setConfigField(field.key, event.target.value)}
            aria-describedby={describedBy}
            aria-invalid={Boolean(error)}
            spellCheck={false}
            autoComplete="off"
          />
        )}
        {help ? <div className="field-help" id={`${id}-help`}>{help}</div> : null}
        {error ? <div className="field-error" id={`${id}-error`}>{error}</div> : null}
      </div>
    );
  };

  if (step === 'pick' || !meta) {
    return (
      <Modal onClose={onClose} size="xl" labelledBy="picker-title">
        <div className="modal-header">
          <div>
            <div className="modal-eyebrow">Nouvelle intégration</div>
            <h2 id="picker-title" className="modal-title">Que voulez-vous connecter ?</h2>
            <p className="modal-subtitle">Choisissez un type de service. Vous pourrez en ajouter autant que nécessaire.</p>
          </div>
          <ModalCloseButton onClose={onClose} />
        </div>
        <div className="modal-scroll picker-scroll">
          <div className="kind-picker-grid">
            {pickerKinds.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.kind}
                  type="button"
                  className="kind-pick-card"
                  style={kindStyle(item.color)}
                  onClick={() => chooseKind(item.kind)}
                >
                  <span className="kind-icon kind-icon-lg" style={kindStyle(item.color)}>
                    <Icon size={22} strokeWidth={1.9} />
                  </span>
                  <span className="kind-pick-text">
                    <span className="kind-pick-title">{item.label}</span>
                    <span className="kind-pick-desc">{item.description}</span>
                  </span>
                  <ArrowRight size={17} className="kind-pick-arrow" />
                </button>
              );
            })}
          </div>
        </div>
        <div className="modal-footer">
          <span className="footer-note"><ShieldCheck size={14} /> Identifiants chiffrés localement{cipherLabel ? ` (${cipherLabel})` : ''}</span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
        </div>
      </Modal>
    );
  }

  const feedbackVisible = Boolean(testResult) || Boolean(formError);
  const saveLabel = editIntegration ? 'Enregistrer les modifications' : 'Enregistrer l’intégration';

  return (
    <Modal onClose={onClose} size="xl" labelledBy="form-title" dismissible={!submitting}>
      <div className="modal-header modal-header-kind" style={kindStyle(meta.color)}>
        <span className="kind-icon kind-icon-lg" style={kindStyle(meta.color)}>
          <meta.icon size={22} strokeWidth={1.9} />
        </span>
        <div className="grow">
          <div className="modal-eyebrow">{editIntegration ? 'Modifier l’intégration' : 'Nouvelle intégration'} · {meta.label}</div>
          <h2 id="form-title" className="modal-title">
            {editIntegration ? editIntegration.name : `Connecter ${meta.label}`}
          </h2>
        </div>
        {!editIntegration ? (
          <button type="button" className="btn btn-ghost btn-sm change-kind-btn" onClick={backToPicker} disabled={submitting}>
            <ArrowLeft size={14} /> Changer de type
          </button>
        ) : null}
        <ModalCloseButton onClose={onClose} />
      </div>

      <form className="integration-form" onSubmit={handleSubmit} noValidate>
        <div className="modal-scroll form-scroll">
          <div className="form-layout">
            <div className="form-main">
              <div className="form-grid-2">
                <div className={`form-field ${errors.name ? 'has-error' : ''}`}>
                  <label className="field-label" htmlFor="integration-name">
                    Nom de l’intégration <span className="field-required" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="integration-name"
                    className="input"
                    type="text"
                    value={name}
                    placeholder="Ex. : Datacenter de Paris"
                    onChange={(event) => {
                      setName(event.target.value);
                      clearFeedback('name');
                    }}
                    aria-invalid={Boolean(errors.name)}
                    maxLength={80}
                    autoFocus={!editIntegration}
                    autoComplete="off"
                  />
                  {errors.name ? <div className="field-error">{errors.name}</div> : <div className="field-help">Ce nom apparaît dans le tableau de bord.</div>}
                </div>
                <div className={`form-field ${errors.description ? 'has-error' : ''}`}>
                  <label className="field-label" htmlFor="integration-description">Description <span className="field-optional">(optionnel)</span></label>
                  <input
                    id="integration-description"
                    className="input"
                    type="text"
                    value={description}
                    placeholder="Ex. : Production, clients européens…"
                    onChange={(event) => {
                      setDescription(event.target.value);
                      clearFeedback('description');
                    }}
                    maxLength={240}
                    autoComplete="off"
                  />
                  {errors.description ? <div className="field-error">{errors.description}</div> : null}
                </div>
              </div>

              <div className="form-divider">
                <span>Paramètres de connexion</span>
              </div>

              <div className="form-fields-stack">
                {meta.fields.map((field) => (isFieldVisible(field, config) ? renderField(field) : null))}
              </div>

              <div className="form-divider">
                <span>Organisation</span>
              </div>
              <div className="form-field">
                <label className="field-label" htmlFor="integration-tags">Étiquettes <span className="field-optional">(optionnel)</span></label>
                <input
                  id="integration-tags"
                  className="input"
                  type="text"
                  value={tags}
                  placeholder="production, client-a, europe"
                  onChange={(event) => setTags(event.target.value)}
                  autoComplete="off"
                />
                <div className="field-help">Séparez les étiquettes par des virgules (8 au maximum).</div>
              </div>

              <div className="form-local-note">
                <ShieldCheck size={16} />
                <span>
                  Les clés et mots de passe sont chiffrés sur ce PC{cipherLabel ? ` avec ${cipherLabel}` : ''} et ne sont jamais affichés à nouveau en clair.
                </span>
              </div>
            </div>

            <aside className="guide-panel" style={kindStyle(meta.color)}>
              <div className="guide-kicker"><span className="guide-kicker-dot" /> Guide de connexion</div>
              <h3>{meta.guideTitle}</h3>
              <ol className="guide-steps">
                {meta.guideSteps.map((entry, index) => (
                  <li key={index}>
                    <span className="guide-step-number">{index + 1}</span>
                    <p>{entry}</p>
                  </li>
                ))}
              </ol>
              {meta.testNote ? (
                <div className="guide-note"><Info size={14} /><span>{meta.testNote}</span></div>
              ) : null}
              {meta.docUrl ? (
                <button
                  type="button"
                  className="guide-doc-link"
                  onClick={() => { void window.infra.openExternal(meta.docUrl ?? '').catch(() => undefined); }}
                >
                  {meta.docLabel ?? 'Documentation'} <ExternalLink size={14} />
                </button>
              ) : null}
              <div className="guide-security">
                <ShieldCheck size={15} />
                <span>InfraManager se connecte directement à votre service. Aucun serveur intermédiaire n’est utilisé.</span>
              </div>
            </aside>
          </div>
        </div>

        {feedbackVisible ? (
          <div className={`feedback-bar ${testResult ? (testResult.ok ? 'feedback-ok' : 'feedback-error') : 'feedback-error'}`} role="status">
            <span className="feedback-icon">
              {testResult ? (testResult.ok ? <CheckCircle2 size={18} /> : <XCircle size={18} />) : <XCircle size={18} />}
            </span>
            <div className="grow">
              <div className="feedback-title">
                {testResult ? (testResult.ok ? 'Connexion réussie' : 'Échec du test de connexion') : 'Formulaire incomplet'}
              </div>
              <div className="feedback-message">{testResult ? testResult.message : formError}</div>
              {testResult?.ok && testResult.details && testResult.details.length > 0 ? (
                <div className="feedback-details">{testResult.details.join(' · ')}</div>
              ) : null}
            </div>
            {testResult && testResult.latencyMs > 0 ? <span className="feedback-latency">{formatLatency(testResult.latencyMs)}</span> : null}
          </div>
        ) : null}

        <div className="modal-footer form-footer">
          <button type="button" className="btn btn-secondary" onClick={() => void runTest()} disabled={testing || submitting}>
            {testing ? <Spinner size={15} /> : <Zap size={15} />}
            {testing ? 'Test en cours…' : 'Tester la connexion'}
          </button>
          <div className="form-footer-right">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={submitting}>
              Annuler
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting || testing}>
              {submitting ? <Spinner size={15} /> : null}
              {submitting ? 'Enregistrement…' : saveLabel}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
