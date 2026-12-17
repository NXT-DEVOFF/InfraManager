import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Camera, RotateCcw, ShieldAlert, Trash2 } from 'lucide-react';
import type { IntegrationPublic, ProxmoxGuest, ProxmoxSnapshot } from '../../shared/types';
import { formatDateTime } from '../lib/format';
import { kindStyle } from '../catalog';
import { useConfirm } from './Confirm';
import { Modal, ModalCloseButton } from './Modal';
import { useToast } from './Toast';
import { EmptyBlock, InlineNotice, Spinner } from './ui';

interface SnapshotsModalProps {
  integration: IntegrationPublic;
  guest: ProxmoxGuest;
  onClose: () => void;
  onRefresh: () => void;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function SnapshotsModal({ integration, guest, onClose, onRefresh }: SnapshotsModalProps) {
  const confirm = useConfirm();
  const pushToast = useToast();
  const [snapshots, setSnapshots] = useState<ProxmoxSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const guestLabel = guest.name || `${guest.type === 'qemu' ? 'VM' : 'conteneur'} ${guest.vmid}`;

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      setSnapshots(await window.infra.listSnapshots(integration.id, guest.node, guest.type, guest.vmid));
    } catch (error) {
      setLoadError(errorText(error, 'Impossible de lire les sauvegardes.'));
    } finally {
      setLoading(false);
    }
  }, [integration.id, guest.node, guest.type, guest.vmid]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const snapname = name.trim();
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(snapname)) {
      setFormError('Le nom doit contenir 1 à 40 lettres, chiffres, tirets ou tirets bas.');
      return;
    }
    setBusy('create');
    setFormError('');
    try {
      const result = await window.infra.createSnapshot(integration.id, guest.node, guest.type, guest.vmid, snapname, description.trim() || undefined);
      pushToast('success', 'Sauvegarde créée', result.message);
      setName('');
      setDescription('');
      await load();
      onRefresh();
    } catch (error) {
      setFormError(errorText(error, 'La sauvegarde a échoué.'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (snapshot: ProxmoxSnapshot) => {
    if (busy) return;
    const accepted = await confirm({
      title: `Supprimer la sauvegarde « ${snapshot.name} » ?`,
      message: 'La sauvegarde sera retirée du stockage Proxmox. La ressource elle-même n’est pas modifiée.',
      confirmLabel: 'Supprimer la sauvegarde',
      tone: 'danger',
    });
    if (!accepted) return;
    setBusy(`delete:${snapshot.name}`);
    try {
      const result = await window.infra.deleteSnapshot(integration.id, guest.node, guest.type, guest.vmid, snapshot.name);
      pushToast('success', 'Sauvegarde supprimée', result.message);
      await load();
    } catch (error) {
      pushToast('error', 'Suppression impossible', errorText(error, 'Proxmox a refusé la suppression.'));
    } finally {
      setBusy(null);
    }
  };

  const rollback = async (snapshot: ProxmoxSnapshot) => {
    if (busy) return;
    const accepted = await confirm({
      title: `Restaurer « ${guestLabel} » à la sauvegarde « ${snapshot.name} » ?`,
      message: 'La ressource revient à l’état enregistré dans cette sauvegarde. Les changements effectués depuis seront perdus définitivement. Pour conserver l’état actuel, annulez et créez d’abord une nouvelle sauvegarde.',
      confirmLabel: 'Restaurer la sauvegarde',
      tone: 'danger',
    });
    if (!accepted) return;
    setBusy(`rollback:${snapshot.name}`);
    try {
      const result = await window.infra.rollbackSnapshot(integration.id, guest.node, guest.type, guest.vmid, snapshot.name);
      pushToast('success', 'Restauration demandée', result.message);
      await load();
      onRefresh();
    } catch (error) {
      pushToast('error', 'Restauration impossible', errorText(error, 'Proxmox a refusé la restauration.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal onClose={onClose} size="lg" labelledBy="snapshots-title" dismissible={!busy}>
      <div className="modal-header">
        <span className="kind-icon kind-icon-lg" style={kindStyle('#E5484D')}>
          <Camera size={22} strokeWidth={1.9} />
        </span>
        <div className="grow">
          <div className="modal-eyebrow">Sauvegardes · {guest.node}</div>
          <h2 id="snapshots-title" className="modal-title">{guestLabel}</h2>
        </div>
        <ModalCloseButton onClose={onClose} />
      </div>

      <div className="modal-scroll">
        <form className="snapshot-form" onSubmit={create}>
          <div className="form-grid-2">
            <div className="form-field">
              <div className="field-label">Nom de la sauvegarde <span className="field-required" aria-hidden="true">*</span></div>
              <input
                className="input mono-input"
                type="text"
                value={name}
                maxLength={40}
                placeholder="avant-mise-a-jour"
                onChange={(event) => {
                  setName(event.target.value);
                  setFormError('');
                }}
                aria-label="Nom de la sauvegarde"
                spellCheck={false}
                autoComplete="off"
              />
            </div>
            <div className="form-field">
              <div className="field-label">Description <span className="field-optional">(optionnel)</span></div>
              <input
                className="input"
                type="text"
                value={description}
                maxLength={240}
                placeholder="Mise à jour du serveur web"
                onChange={(event) => setDescription(event.target.value)}
                aria-label="Description de la sauvegarde"
                autoComplete="off"
              />
            </div>
          </div>
          {formError ? <div className="field-error">{formError}</div> : null}
          <div className="snapshot-form-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={Boolean(busy) || !name.trim()}>
              {busy === 'create' ? <Spinner size={14} /> : <Camera size={14} />}
              {busy === 'create' ? 'Création…' : 'Créer la sauvegarde'}
            </button>
          </div>
        </form>

        <div className="form-divider"><span>Sauvegardes existantes</span></div>

        {loadError ? (
          <InlineNotice
            tone="danger"
            title="Lecture impossible"
            action={<button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>Réessayer</button>}
          >
            {loadError}
          </InlineNotice>
        ) : loading ? (
          <div className="deploy-loading"><Spinner size={18} /><span>Lecture des sauvegardes…</span></div>
        ) : snapshots.length === 0 ? (
          <EmptyBlock
            icon={<Camera size={22} />}
            title="Aucune sauvegarde"
            text="Créez une sauvegarde avant une mise à jour ou un changement important. Elle capture l’état du disque de la ressource."
          />
        ) : (
          <ul className="snapshot-list">
            {snapshots.map((snapshot) => {
              const deleting = busy === `delete:${snapshot.name}`;
              const restoring = busy === `rollback:${snapshot.name}`;
              return (
                <li key={snapshot.name} className={deleting || restoring ? 'is-busy' : ''}>
                  <span className="snapshot-icon"><Camera size={15} /></span>
                  <div className="grow">
                    <div className="snapshot-name mono">{snapshot.name}</div>
                    {snapshot.description ? <div className="snapshot-description">{snapshot.description}</div> : null}
                    <div className="snapshot-meta">
                      {snapshot.snaptime ? formatDateTime(new Date(snapshot.snaptime * 1000)) : 'Date inconnue'}
                      {snapshot.parent ? ` · parent ${snapshot.parent}` : ''}
                    </div>
                  </div>
                  <div className="snapshot-actions">
                    <button
                      type="button"
                      className="table-action-btn is-restart"
                      title="Restaurer cette sauvegarde"
                      aria-label={`Restaurer ${snapshot.name}`}
                      disabled={Boolean(busy)}
                      onClick={() => void rollback(snapshot)}
                    >
                      {restoring ? <Spinner size={14} /> : <RotateCcw size={14} />}
                    </button>
                    <button
                      type="button"
                      className="table-action-btn is-force"
                      title="Supprimer cette sauvegarde"
                      aria-label={`Supprimer ${snapshot.name}`}
                      disabled={Boolean(busy)}
                      onClick={() => void remove(snapshot)}
                    >
                      {deleting ? <Spinner size={14} /> : <Trash2 size={14} />}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="snapshot-warning">
          <ShieldAlert size={15} />
          <span>La restauration remet la ressource dans l’état de la sauvegarde. Les changements plus récents sont perdus.</span>
        </div>
      </div>

      <div className="modal-footer">
        <span className="footer-note">Sauvegardes Proxmox · {guest.type === 'qemu' ? 'VM' : 'conteneur LXC'} #{guest.vmid}</span>
        <button type="button" className="btn btn-secondary" onClick={onClose}>Fermer</button>
      </div>
    </Modal>
  );
}
