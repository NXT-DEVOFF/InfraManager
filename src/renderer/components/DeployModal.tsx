import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cpu,
  HardDrive,
  Info,
  MemoryStick,
  Network,
  Rocket,
  Server,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  DeployKind,
  DeployOptions,
  DeployRequest,
  DeployResult,
  DeploySelection,
  IntegrationKind,
  IntegrationPublic,
} from '../../shared/types';
import { DEPLOY_TARGETS, DEPLOY_TARGET_MAP } from '../lib/deploy';
import { kindStyle } from '../catalog';
import { Modal, ModalCloseButton } from './Modal';
import { InlineNotice, KindIcon, Spinner } from './ui';

interface DeployModalProps {
  preset?: { kind: DeployKind; integrationId: string };
  integrations: IntegrationPublic[];
  onClose: () => void;
  onCreated: (integrationId: string) => void;
  onConnect: (kind: IntegrationKind) => void;
  onOpenIntegration: (id: string) => void;
}

interface FormState {
  name: string;
  node: string;
  vmid: string;
  cores: string;
  memoryMb: string;
  diskGb: string;
  storage: string;
  iso: string;
  template: string;
  bridge: string;
  vlan: string;
  ostype: string;
  password: string;
  start: boolean;
  userId: string;
  eggId: string;
  allocationId: string;
  cpuPercent: string;
  databases: string;
  backups: string;
  dockerImage: string;
  startup: string;
}

const INITIAL_FORM: FormState = {
  name: '',
  node: '',
  vmid: '',
  cores: '',
  memoryMb: '',
  diskGb: '',
  storage: '',
  iso: '',
  template: '',
  bridge: 'vmbr0',
  vlan: '',
  ostype: 'l26',
  password: '',
  start: true,
  userId: '',
  eggId: '',
  allocationId: '',
  cpuPercent: '100',
  databases: '0',
  backups: '0',
  dockerImage: '',
  startup: '',
};

function Field({ label, help, required, children }: { label: string; help?: string; required?: boolean; children: ReactNode }) {
  return (
    <div className="form-field">
      <div className="field-label">
        {label} {required ? <span className="field-required" aria-hidden="true">*</span> : null}
      </div>
      {children}
      {help ? <div className="field-help">{help}</div> : null}
    </div>
  );
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function DeployModal({ preset, integrations, onClose, onCreated, onConnect, onOpenIntegration }: DeployModalProps) {
  const [step, setStep] = useState<'target' | 'form' | 'done'>(preset ? 'form' : 'target');
  const [kind, setKind] = useState<DeployKind | null>(preset?.kind ?? null);
  const [integrationId, setIntegrationId] = useState(preset?.integrationId ?? '');
  const [options, setOptions] = useState<DeployOptions | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<DeployResult | null>(null);
  const loadSeq = useRef(0);

  const target = kind ? DEPLOY_TARGET_MAP[kind] : null;
  const integration = integrations.find((entry) => entry.id === integrationId);
  const available = useMemo(
    () => (target ? integrations.filter((entry) => entry.kind === target.integrationKind) : []),
    [integrations, target],
  );

  const setField = <K extends keyof FormState,>(key: K, value: FormState[K]) => {
    setForm((previous) => ({ ...previous, [key]: value }));
    setError('');
  };

  const load = useCallback(
    async (selection: DeploySelection) => {
      if (!kind || !integrationId) return;
      const seq = ++loadSeq.current;
      setLoading(true);
      setLoadError('');
      try {
        const next = await window.infra.deployOptions(integrationId, kind, selection);
        if (seq !== loadSeq.current) return;
        setOptions(next);
        setForm((previous) => {
          const patch: Partial<FormState> = {};
          if (!previous.node || !next.nodes.some((entry) => entry.value === previous.node)) patch.node = next.nodes[0]?.value ?? '';
          if (!previous.vmid && next.defaults.vmid) patch.vmid = String(next.defaults.vmid);
          if (!previous.cores && next.defaults.cores) patch.cores = String(next.defaults.cores);
          if (!previous.memoryMb && next.defaults.memoryMb) patch.memoryMb = String(next.defaults.memoryMb);
          if (!previous.diskGb && next.defaults.diskGb) patch.diskGb = String(next.defaults.diskGb);
          if (!previous.storage || !next.storages.some((entry) => entry.value === previous.storage)) patch.storage = next.storages[0]?.value ?? '';
          if (!previous.iso || !next.isos.some((entry) => entry.value === previous.iso)) patch.iso = next.isos[0]?.value ?? '';
          if (!previous.template || !next.templates.some((entry) => entry.value === previous.template)) patch.template = next.templates[0]?.value ?? '';
          if (!previous.bridge || !next.bridges.some((entry) => entry.value === previous.bridge)) patch.bridge = next.defaults.bridge ?? next.bridges[0]?.value ?? 'vmbr0';
          if (!previous.userId || !next.users.some((entry) => entry.value === previous.userId)) patch.userId = next.users[0]?.value ?? '';
          if (!previous.allocationId || !next.allocations.some((entry) => entry.value === previous.allocationId)) patch.allocationId = next.allocations[0]?.value ?? '';
          if (!previous.eggId || !next.eggs.some((entry) => entry.id === previous.eggId)) patch.eggId = next.eggs[0]?.id ?? '';
          return { ...previous, ...patch };
        });
      } catch (caught) {
        if (seq !== loadSeq.current) return;
        setOptions(null);
        setLoadError(errorText(caught, 'Impossible de lire les options de ce service.'));
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [integrationId, kind],
  );

  useEffect(() => {
    if (step !== 'form' || !kind || !integrationId) return;
    void load({});
  }, [step, kind, integrationId, load]);

  useEffect(() => {
    if (!options || !form.eggId) return;
    const egg = options.eggs.find((entry) => entry.id === form.eggId);
    if (!egg) return;
    setForm((previous) => {
      if (previous.dockerImage && previous.startup) return previous;
      return { ...previous, dockerImage: previous.dockerImage || egg.image, startup: previous.startup || egg.startup };
    });
    setVariables((previous) => {
      let changed = false;
      const next = { ...previous };
      for (const variable of egg.variables) {
        if (!(variable.env in next)) {
          next[variable.env] = variable.defaultValue;
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [options, form.eggId]);

  const selectTarget = (nextKind: DeployKind) => {
    setKind(nextKind);
    const compatible = integrations.filter((entry) => entry.kind === DEPLOY_TARGET_MAP[nextKind].integrationKind);
    setIntegrationId(compatible[0]?.id ?? '');
    setOptions(null);
    setLoadError('');
    setError('');
    setForm(INITIAL_FORM);
    setVariables({});
  };

  const handleNodeChange = (value: string) => {
    setForm((previous) => ({ ...previous, node: value, allocationId: '', storage: '', iso: '', template: '' }));
    setError('');
    void load({ node: value, eggId: form.eggId || undefined });
  };

  const handleEggChange = (value: string) => {
    const egg = options?.eggs.find((entry) => entry.id === value);
    setForm((previous) => ({ ...previous, eggId: value, dockerImage: egg?.image ?? '', startup: egg?.startup ?? '' }));
    setVariables(Object.fromEntries((egg?.variables ?? []).map((variable) => [variable.env, variable.defaultValue])));
    setError('');
    if (kind === 'feather_server') void load({ node: form.node, eggId: value });
  };

  const selectedEgg = options?.eggs.find((entry) => entry.id === form.eggId);

  const validate = (): string => {
    if (!form.name.trim()) return 'Donnez un nom à la ressource.';
    if (form.name.trim().length > 80) return 'Le nom ne doit pas dépasser 80 caractères.';
    if (!form.node) return 'Choisissez un nœud.';
    const memory = Number(form.memoryMb);
    if (!Number.isInteger(memory) || memory < 128) return 'La mémoire doit être un entier supérieur ou égal à 128 Mo.';
    const disk = Number(form.diskGb);
    if (!Number.isInteger(disk) || disk < 1) return 'Le disque doit être un entier supérieur ou égal à 1 Go.';

    if (kind === 'proxmox_vm' || kind === 'proxmox_lxc') {
      const vmid = Number(form.vmid);
      if (!Number.isInteger(vmid) || vmid < 100) return 'Le VMID doit être un entier supérieur ou égal à 100.';
      const cores = Number(form.cores);
      if (!Number.isInteger(cores) || cores < 1 || cores > 128) return 'Le nombre de cœurs doit être compris entre 1 et 128.';
      if (!form.storage) return 'Choisissez un stockage pour le disque.';
      if (kind === 'proxmox_lxc' && !form.template) return 'Choisissez un modèle de conteneur.';
      if (!form.bridge) return 'Choisissez un pont réseau.';
      if (form.vlan.trim()) {
        const vlan = Number(form.vlan);
        if (!Number.isInteger(vlan) || vlan < 1 || vlan > 4094) return 'Le VLAN doit être compris entre 1 et 4094.';
      }
      return '';
    }

    if (!form.userId) return 'Choisissez le propriétaire du serveur.';
    if (!form.eggId) return 'Choisissez un œuf (egg) ou un sort (spell).';
    if (!form.allocationId) return 'Choisissez une allocation libre.';
    if (!form.dockerImage.trim()) return 'L’image Docker est requise.';
    if (!form.startup.trim()) return 'La commande de démarrage est requise.';
    const cpu = Number(form.cpuPercent);
    if (!Number.isInteger(cpu) || cpu < 0 || cpu > 6400) return 'La limite CPU doit être comprise entre 0 et 6400 %.';
    return '';
  };

  const buildRequest = (): DeployRequest => {
    const base: DeployRequest = {
      integrationId,
      kind: kind as DeployKind,
      name: form.name.trim(),
      node: form.node,
      memoryMb: Number(form.memoryMb),
      diskGb: Number(form.diskGb),
      start: form.start,
    };
    if (kind === 'proxmox_vm' || kind === 'proxmox_lxc') {
      return {
        ...base,
        vmid: Number(form.vmid),
        cores: Number(form.cores),
        storage: form.storage,
        bridge: form.bridge,
        vlan: form.vlan.trim() ? Number(form.vlan) : undefined,
        iso: kind === 'proxmox_vm' ? form.iso || undefined : undefined,
        template: kind === 'proxmox_lxc' ? form.template || undefined : undefined,
        ostype: kind === 'proxmox_vm' ? form.ostype : undefined,
        password: kind === 'proxmox_lxc' && form.password ? form.password : undefined,
      };
    }
    return {
      ...base,
      userId: form.userId,
      eggId: form.eggId,
      realmId: selectedEgg?.realmId,
      allocationId: form.allocationId,
      cpuPercent: Number(form.cpuPercent),
      databases: Number(form.databases),
      backups: Number(form.backups),
      dockerImage: form.dockerImage.trim(),
      startup: form.startup.trim(),
      environment: variables,
    };
  };

  const submit = async () => {
    if (submitting) return;
    const message = validate();
    if (message) {
      setError(message);
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const created = await window.infra.deployCreate(buildRequest());
      setResult(created);
      setStep('done');
      onCreated(integrationId);
    } catch (caught) {
      setError(errorText(caught, 'Le déploiement a échoué.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (step === 'target' || !target) {
    return (
      <Modal onClose={onClose} size="xl" labelledBy="deploy-target-title">
        <div className="modal-header">
          <div>
            <div className="modal-eyebrow">Déploiement</div>
            <h2 id="deploy-target-title" className="modal-title">Que voulez-vous créer ?</h2>
            <p className="modal-subtitle">Choisissez le type de ressource, puis l’intégration qui la créera.</p>
          </div>
          <ModalCloseButton onClose={onClose} />
        </div>

        <div className="modal-scroll">
          <div className="deploy-picker-grid">
            {DEPLOY_TARGETS.map((entry) => {
              const Icon = entry.icon;
              const count = integrations.filter((item) => item.kind === entry.integrationKind).length;
              const active = kind === entry.kind;
              return (
                <button
                  key={entry.kind}
                  type="button"
                  className={`deploy-pick ${active ? 'active' : ''}`}
                  style={kindStyle(entry.color)}
                  onClick={() => selectTarget(entry.kind)}
                  aria-pressed={active}
                >
                  <span className="deploy-pick-icon"><Icon size={20} strokeWidth={1.9} /></span>
                  <span className="deploy-pick-text">
                    <strong>{entry.shortLabel}</strong>
                    <span>{entry.description}</span>
                  </span>
                  <span className="deploy-pick-count">
                    {count === 0 ? 'Aucune intégration' : count === 1 ? '1 intégration' : `${count} intégrations`}
                  </span>
                </button>
              );
            })}
          </div>

          {target ? (
            available.length === 0 ? (
              <InlineNotice
                tone="warning"
                title="Aucune intégration compatible"
                action={
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onConnect(target.integrationKind)}>
                    Connecter
                  </button>
                }
              >
                Connectez d’abord un service {target.integrationKind === 'proxmox' ? 'Proxmox' : target.integrationKind === 'pterodactyl' ? 'Pterodactyl' : 'FeatherPanel'} pour créer cette ressource.
              </InlineNotice>
            ) : (
              <div className="deploy-integration-list" role="radiogroup" aria-label="Intégration cible">
                {available.map((entry) => (
                  <label key={entry.id} className={`deploy-integration-option ${integrationId === entry.id ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="deploy-integration"
                      checked={integrationId === entry.id}
                      onChange={() => setIntegrationId(entry.id)}
                    />
                    <KindIcon kind={entry.kind} size="sm" />
                    <span className="deploy-integration-name">{entry.name}</span>
                    {entry.description ? <small>{entry.description}</small> : null}
                  </label>
                ))}
              </div>
            )
          ) : (
            <div className="deploy-picker-hint">
              <Info size={15} />
              <span>Sélectionnez un type de ressource pour voir les intégrations disponibles.</span>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span className="footer-note"><ShieldCheck size={14} /> La création utilise les identifiants chiffrés de l’intégration.</span>
          <div className="form-footer-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Annuler</button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!kind || !integrationId}
              onClick={() => setStep('form')}
            >
              Continuer <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  if (step === 'done' && result) {
    return (
      <Modal onClose={onClose} size="md" labelledBy="deploy-done-title">
        <div className="modal-header">
          <div>
            <div className="modal-eyebrow">Déploiement terminé</div>
            <h2 id="deploy-done-title" className="modal-title">Ressource créée</h2>
          </div>
          <ModalCloseButton onClose={onClose} />
        </div>
        <div className="modal-scroll">
          <div className="deploy-success">
            <span className="deploy-success-icon"><CheckCircle2 size={30} /></span>
            <h3>{result.message}</h3>
            {result.detail ? <p>{result.detail}</p> : null}
            <div className="deploy-success-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose}>Fermer</button>
              <button type="button" className="btn btn-primary" onClick={() => onOpenIntegration(integrationId)}>
                Voir l’intégration <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </div>
      </Modal>
    );
  }

  const isProxmox = kind === 'proxmox_vm' || kind === 'proxmox_lxc';
  const isLxc = kind === 'proxmox_lxc';
  const isPterodactyl = kind === 'pterodactyl_server';
  const groups = Array.from(new Set((options?.eggs ?? []).map((entry) => entry.group)));

  return (
    <Modal onClose={onClose} size="xl" labelledBy="deploy-form-title" dismissible={!submitting}>
      <div className="modal-header modal-header-kind" style={kindStyle(target.color)}>
        <span className="kind-icon kind-icon-lg" style={kindStyle(target.color)}>
          <target.icon size={22} strokeWidth={1.9} />
        </span>
        <div className="grow">
          <div className="modal-eyebrow">Déploiement · {target.shortLabel}</div>
          <h2 id="deploy-form-title" className="modal-title">{integration?.name ?? 'Nouvelle ressource'}</h2>
        </div>
        {!preset ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep('target')} disabled={submitting}>
            <ArrowLeft size={14} /> Changer
          </button>
        ) : null}
        <ModalCloseButton onClose={onClose} />
      </div>

      <div className="modal-scroll form-scroll">
        {loading && !options ? (
          <div className="deploy-loading">
            <Spinner size={20} />
            <span>Lecture des nœuds, stockages et modèles…</span>
          </div>
        ) : loadError ? (
          <InlineNotice
            tone="danger"
            title="Lecture impossible"
            action={
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load({ node: form.node, eggId: form.eggId })}>
                Réessayer
              </button>
            }
          >
            {loadError}
          </InlineNotice>
        ) : options ? (
          <div className="deploy-form">
            <div className="form-divider"><span>Identité et emplacement</span></div>
            <div className="form-grid-2">
              <Field label="Nom de la ressource" required help={isProxmox ? 'Les espaces sont remplacés par des tirets dans Proxmox.' : 'Ce nom apparaît dans le panneau.'}>
                <input
                  className="input"
                  type="text"
                  value={form.name}
                  maxLength={80}
                  placeholder={isProxmox ? 'web-prod-01' : 'minecraft-survie'}
                  onChange={(event) => setField('name', event.target.value)}
                  aria-label="Nom de la ressource"
                  autoFocus
                  autoComplete="off"
                />
              </Field>
              <Field label="Nœud" required help={options.nodes.length === 0 ? 'Aucun nœud disponible.' : undefined}>
                <select className="input select" value={form.node} onChange={(event) => handleNodeChange(event.target.value)} aria-label="Nœud">
                  {options.nodes.length === 0 ? <option value="">Aucun nœud</option> : null}
                  {options.nodes.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}{entry.hint ? ` — ${entry.hint}` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            <div className="form-divider"><span>Ressources</span></div>
            <div className="form-grid-2">
              {isProxmox ? (
                <Field label="VMID" required help="Identifiant unique proposé par Proxmox.">
                  <input
                    className="input mono-input"
                    type="number"
                    min={100}
                    value={form.vmid}
                    onChange={(event) => setField('vmid', event.target.value)}
                    aria-label="VMID"
                  />
                </Field>
              ) : null}
              <Field label="Mémoire (Mo)" required>
                <div className="input-with-icon">
                  <span className="input-leading-icon"><MemoryStick size={15} /></span>
                  <input
                    className="input input-has-leading mono-input"
                    type="number"
                    min={128}
                    step={128}
                    value={form.memoryMb}
                    onChange={(event) => setField('memoryMb', event.target.value)}
                    aria-label="Mémoire en mégaoctets"
                  />
                </div>
              </Field>
              <Field label="Disque (Go)" required>
                <div className="input-with-icon">
                  <span className="input-leading-icon"><HardDrive size={15} /></span>
                  <input
                    className="input input-has-leading mono-input"
                    type="number"
                    min={1}
                    value={form.diskGb}
                    onChange={(event) => setField('diskGb', event.target.value)}
                    aria-label="Disque en gigaoctets"
                  />
                </div>
              </Field>
              {isProxmox ? (
                <Field label="Cœurs" required>
                  <div className="input-with-icon">
                    <span className="input-leading-icon"><Cpu size={15} /></span>
                    <input
                      className="input input-has-leading mono-input"
                      type="number"
                      min={1}
                      max={128}
                      value={form.cores}
                      onChange={(event) => setField('cores', event.target.value)}
                      aria-label="Nombre de cœurs"
                    />
                  </div>
                </Field>
              ) : (
                <Field label="Limite CPU (%)" help="100 % = un cœur. 0 = aucune limite.">
                  <input
                    className="input mono-input"
                    type="number"
                    min={0}
                    max={6400}
                    value={form.cpuPercent}
                    onChange={(event) => setField('cpuPercent', event.target.value)}
                    aria-label="Limite CPU en pourcentage"
                  />
                </Field>
              )}
            </div>

            <div className="form-divider"><span>{isProxmox ? 'Stockage et réseau' : 'Propriétaire et modèle'}</span></div>
            <div className="form-grid-2">
              {isProxmox ? (
                <>
                  <Field label="Stockage du disque" required help={options.storages.length === 0 ? 'Aucun stockage compatible.' : undefined}>
                    <select className="input select" value={form.storage} onChange={(event) => setField('storage', event.target.value)} aria-label="Stockage du disque">
                      {options.storages.length === 0 ? <option value="">Aucun stockage</option> : null}
                      {options.storages.map((entry) => (
                        <option key={entry.value} value={entry.value}>{entry.label}{entry.hint ? ` — ${entry.hint}` : ''}</option>
                      ))}
                    </select>
                  </Field>
                  {isLxc ? (
                    <Field label="Modèle de conteneur" required help={options.templates.length === 0 ? 'Téléchargez un modèle vztmpl dans Proxmox.' : undefined}>
                      <select className="input select" value={form.template} onChange={(event) => setField('template', event.target.value)} aria-label="Modèle de conteneur">
                        {options.templates.length === 0 ? <option value="">Aucun modèle</option> : null}
                        {options.templates.map((entry) => (
                          <option key={entry.value} value={entry.value}>{entry.label}{entry.hint ? ` — ${entry.hint}` : ''}</option>
                        ))}
                      </select>
                    </Field>
                  ) : (
                    <Field label="Image ISO (optionnelle)" help="Sans ISO, la VM démarre sans média d’installation.">
                      <select className="input select" value={form.iso} onChange={(event) => setField('iso', event.target.value)} aria-label="Image ISO">
                        <option value="">Aucune ISO</option>
                        {options.isos.map((entry) => (
                          <option key={entry.value} value={entry.value}>{entry.label}{entry.hint ? ` — ${entry.hint}` : ''}</option>
                        ))}
                      </select>
                    </Field>
                  )}
                  {kind === 'proxmox_vm' ? (
                    <Field label="Type de système">
                      <select className="input select" value={form.ostype} onChange={(event) => setField('ostype', event.target.value)} aria-label="Type de système">
                        <option value="l26">Linux 6.x / 5.x (recommandé)</option>
                        <option value="l24">Linux 2.6 – 4.x</option>
                        <option value="win11">Windows 11 / Server 2022</option>
                        <option value="win10">Windows 10 / Server 2016-2019</option>
                        <option value="win8">Windows 8 / Server 2012</option>
                        <option value="win7">Windows 7 / Server 2008 R2</option>
                        <option value="other">Autre</option>
                      </select>
                    </Field>
                  ) : null}
                  <Field label="Pont réseau" required>
                    <select className="input select" value={form.bridge} onChange={(event) => setField('bridge', event.target.value)} aria-label="Pont réseau">
                      {options.bridges.map((entry) => (
                        <option key={entry.value} value={entry.value}>{entry.label}{entry.hint ? ` — ${entry.hint}` : ''}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="VLAN (optionnel)" help="1 à 4094. Laisser vide pour aucun VLAN.">
                    <input
                      className="input mono-input"
                      type="number"
                      min={1}
                      max={4094}
                      value={form.vlan}
                      placeholder="Aucun"
                      onChange={(event) => setField('vlan', event.target.value)}
                      aria-label="VLAN"
                    />
                  </Field>
                  {isLxc ? (
                    <Field label="Mot de passe root (optionnel)" help="Laissez vide pour créer le conteneur sans mot de passe.">
                      <input
                        className="input"
                        type="password"
                        value={form.password}
                        maxLength={128}
                        placeholder="••••••••"
                        onChange={(event) => setField('password', event.target.value)}
                        aria-label="Mot de passe root du conteneur"
                        autoComplete="new-password"
                      />
                    </Field>
                  ) : null}
                </>
              ) : (
                <>
                  <Field label="Propriétaire" required help={options.users.length === 0 ? 'Aucun utilisateur trouvé.' : undefined}>
                    <select className="input select" value={form.userId} onChange={(event) => setField('userId', event.target.value)} aria-label="Propriétaire du serveur">
                      {options.users.length === 0 ? <option value="">Aucun utilisateur</option> : null}
                      {options.users.map((entry) => (
                        <option key={entry.value} value={entry.value}>{entry.label}{entry.hint ? ` — ${entry.hint}` : ''}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={isPterodactyl ? 'Œuf (egg)' : 'Sort (spell)'} required help={options.eggs.length === 0 ? 'Aucun modèle installé sur ce panneau.' : undefined}>
                    <select className="input select" value={form.eggId} onChange={(event) => handleEggChange(event.target.value)} aria-label="Modèle du serveur">
                      {options.eggs.length === 0 ? <option value="">Aucun modèle</option> : null}
                      {groups.map((group) => (
                        <optgroup key={group} label={group}>
                          {options.eggs.filter((entry) => entry.group === group).map((entry) => (
                            <option key={entry.id} value={entry.id}>{entry.name}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </Field>
                  <Field label="Allocation" required help={options.allocations.length === 0 ? 'Aucune allocation libre sur ce nœud.' : undefined}>
                    <select className="input select" value={form.allocationId} onChange={(event) => setField('allocationId', event.target.value)} aria-label="Allocation réseau">
                      {options.allocations.length === 0 ? <option value="">Aucune allocation</option> : null}
                      {options.allocations.map((entry) => (
                        <option key={entry.value} value={entry.value}>{entry.label}{entry.hint ? ` — ${entry.hint}` : ''}</option>
                      ))}
                    </select>
                  </Field>
                  {isPterodactyl ? (
                    <>
                      <Field label="Bases de données" help="Nombre de bases que le propriétaire peut créer.">
                        <input
                          className="input mono-input"
                          type="number"
                          min={0}
                          max={100}
                          value={form.databases}
                          onChange={(event) => setField('databases', event.target.value)}
                          aria-label="Limite de bases de données"
                        />
                      </Field>
                      <Field label="Sauvegardes" help="Nombre de sauvegardes autorisées.">
                        <input
                          className="input mono-input"
                          type="number"
                          min={0}
                          max={100}
                          value={form.backups}
                          onChange={(event) => setField('backups', event.target.value)}
                          aria-label="Limite de sauvegardes"
                        />
                      </Field>
                    </>
                  ) : null}
                </>
              )}
            </div>

            {!isProxmox ? (
              <>
                <div className="form-divider"><span>Configuration du serveur</span></div>
                <div className="form-fields-stack">
                  <Field label="Image Docker" required help="Préremplie depuis le modèle. Vous pouvez la remplacer.">
                    <input
                      className="input mono-input"
                      type="text"
                      value={form.dockerImage}
                      maxLength={255}
                      placeholder="ghcr.io/pterodactyl/yolks:java_21"
                      onChange={(event) => setField('dockerImage', event.target.value)}
                      aria-label="Image Docker"
                      spellCheck={false}
                    />
                  </Field>
                  <Field label="Commande de démarrage" required help="Préremplie depuis le modèle. Les variables sont remplacées par le panneau.">
                    <input
                      className="input mono-input"
                      type="text"
                      value={form.startup}
                      maxLength={4096}
                      placeholder="java -Xms128M -Xmx{{SERVER_MEMORY}}M -jar {{SERVER_JARFILE}}"
                      onChange={(event) => setField('startup', event.target.value)}
                      aria-label="Commande de démarrage"
                      spellCheck={false}
                    />
                  </Field>
                </div>

                <div className="form-divider"><span>Variables du modèle</span></div>
                {selectedEgg && selectedEgg.variables.length > 0 ? (
                  <div className="form-grid-2">
                    {selectedEgg.variables.map((variable) => (
                      <Field key={variable.env} label={variable.label} required={variable.required} help={variable.env}>
                        <input
                          className="input mono-input"
                          type="text"
                          value={variables[variable.env] ?? ''}
                          placeholder={variable.defaultValue}
                          onChange={(event) => {
                            setVariables((previous) => ({ ...previous, [variable.env]: event.target.value }));
                            setError('');
                          }}
                          aria-label={variable.label}
                          spellCheck={false}
                        />
                      </Field>
                    ))}
                  </div>
                ) : (
                  <div className="deploy-variables-empty">
                    <Info size={14} />
                    <span>Ce modèle ne demande aucune variable, ou elles n’ont pas pu être lues. Le panneau appliquera ses valeurs par défaut.</span>
                  </div>
                )}
              </>
            ) : null}

            <div className="form-divider"><span>Options</span></div>
            <div className="form-field form-field-toggle">
              <div className="toggle-text">
                <div className="field-label">Démarrer après la création</div>
                <div className="field-help">
                  {isProxmox
                    ? 'Proxmox lance la ressource dès que la création est acceptée.'
                    : 'Le panneau lance l’installation puis démarre le serveur.'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.start}
                aria-label="Démarrer après la création"
                className={`switch ${form.start ? 'switch-on' : ''}`}
                onClick={() => setField('start', !form.start)}
              >
                <span className="switch-thumb" />
              </button>
            </div>

            {options.notes.length > 0 ? (
              <InlineNotice tone="info" title="Informations">
                <ul className="deploy-notes">
                  {options.notes.map((note) => <li key={note}>{note}</li>)}
                </ul>
              </InlineNotice>
            ) : null}

          </div>
        ) : null}
      </div>

      {error ? (
        <div className="feedback-bar feedback-error" role="alert">
          <span className="feedback-icon"><XCircle size={18} /></span>
          <div className="grow">
            <div className="feedback-title">Création impossible</div>
            <div className="feedback-message">{error}</div>
          </div>
        </div>
      ) : null}

      <div className="modal-footer form-footer">
        <span className="footer-note">
          {isProxmox ? <Server size={14} /> : <Network size={14} />}
          {isProxmox ? 'Création via l’API Proxmox' : 'Création via l’API du panneau'}
        </span>
        <div className="form-footer-right">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={submitting}>Annuler</button>
          <button type="button" className="btn btn-primary" onClick={() => void submit()} disabled={submitting || loading || !options}>
            {submitting ? <Spinner size={15} /> : <Rocket size={15} />}
            {submitting ? 'Création en cours…' : 'Créer la ressource'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
