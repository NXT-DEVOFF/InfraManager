import { useState } from 'react';
import { Save, ShieldCheck } from 'lucide-react';
import type { DiscordRole } from '../../shared/types';
import { DISCORD_PERMISSIONS } from '../../shared/discordPermissions';
import { botAction, discordError, roleColorHex } from '../lib/discord';
import { Modal, ModalCloseButton } from './Modal';
import { useToast } from './Toast';
import { Spinner } from './ui';

interface DiscordRoleModalProps {
  integrationId: string;
  guildId: string;
  guildName: string;
  role: DiscordRole;
  onClose: () => void;
  onChanged: () => void;
}

function parsePermissions(raw: string): bigint {
  try {
    const value = BigInt(raw || '0');
    return value > 0n ? value : 0n;
  } catch {
    return 0n;
  }
}

export function DiscordRoleModal({ integrationId, guildId, guildName, role, onClose, onChanged }: DiscordRoleModalProps) {
  const pushToast = useToast();
  const [name, setName] = useState(role.name);
  const [color, setColor] = useState(role.color > 0 ? roleColorHex(role.color) : '#E5484D');
  const [colorless, setColorless] = useState(role.color === 0);
  const [hoist, setHoist] = useState(role.hoist);
  const [mentionable, setMentionable] = useState(role.mentionable);
  const [permissions, setPermissions] = useState<bigint>(() => parsePermissions(role.permissions));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const togglePermission = (bit: bigint) => {
    setPermissions((previous) => ((previous & bit) === bit ? previous & ~bit : previous | bit));
  };

  const save = async () => {
    if (saving) return;
    const clean = name.trim();
    if (!clean) {
      setError('Le nom du rôle est requis.');
      return;
    }
    if (clean.length > 100) {
      setError('Le nom ne doit pas dépasser 100 caractères.');
      return;
    }
    const colorValue = colorless ? 0 : Number.parseInt(color.slice(1), 16);
    setSaving(true);
    setError('');
    try {
      const response = await botAction(integrationId, 'bot.role.update', {
        guildId,
        roleId: role.id,
        name: clean,
        color: Number.isFinite(colorValue) ? colorValue : 0,
        hoist,
        mentionable,
        permissions: permissions.toString(),
      });
      pushToast('success', 'Rôle mis à jour', response.message);
      onChanged();
      onClose();
    } catch (caught) {
      setError(discordError(caught, 'Discord a refusé la modification du rôle.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose} size="md" labelledBy="dr-title" dismissible={!saving}>
      <div className="modal-header dm-header">
        <span className="dg-row-icon dg-role-icon">
          <ShieldCheck size={20} />
        </span>
        <div className="grow">
          <div className="modal-eyebrow">Rôle · {guildName}</div>
          <h2 id="dr-title" className="modal-title">{role.name}</h2>
        </div>
        <ModalCloseButton onClose={onClose} />
      </div>

      <div className="modal-scroll">
        <section className="dm-section">
          <h3>Nom et apparence</h3>
          <div className="dm-inline">
            <div className="form-field">
              <div className="field-label">Nom du rôle</div>
              <input
                className="input"
                type="text"
                maxLength={100}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setError('');
                }}
                aria-label="Nom du rôle"
                autoComplete="off"
              />
            </div>
          </div>
          <div className="dm-inline dm-role-flags">
            <div className="form-field dm-field-narrow">
              <div className="field-label">Couleur</div>
              <div className="dg-color-row">
                <input
                  type="color"
                  className="dg-color-input"
                  value={color}
                  disabled={colorless}
                  onChange={(event) => setColor(event.target.value)}
                  aria-label="Couleur du rôle"
                />
                <span className="dg-color-hex mono">{colorless ? 'Aucune' : color.toUpperCase()}</span>
              </div>
            </div>
            <label className="dg-check">
              <input type="checkbox" checked={colorless} onChange={(event) => setColorless(event.target.checked)} /> Sans couleur
            </label>
            <label className="dg-check">
              <input type="checkbox" checked={hoist} onChange={(event) => setHoist(event.target.checked)} /> Affiché à part
            </label>
            <label className="dg-check">
              <input type="checkbox" checked={mentionable} onChange={(event) => setMentionable(event.target.checked)} /> Mentionnable
            </label>
          </div>
        </section>

        <section className="dm-section">
          <h3>Permissions</h3>
          <p className="dm-help">
            Cochez les droits accordés aux membres qui portent ce rôle. « Administrateur » donne tous les droits et rend les autres cases inutiles.
          </p>
          <div className="role-perm-grid">
            {DISCORD_PERMISSIONS.map((permission) => {
              const active = (permissions & permission.bit) === permission.bit;
              return (
                <label
                  key={permission.key}
                  className={`role-perm ${active ? 'is-on' : ''} ${permission.danger ? 'is-danger' : ''}`.trim()}
                  title={permission.description}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => togglePermission(permission.bit)}
                    aria-label={permission.label}
                  />
                  <span className="role-perm-text">
                    <strong>{permission.label}</strong>
                    <span>{permission.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
          <p className="dg-footnote">Les autres permissions Discord non listées ici (réactions, fichiers, usage des commandes…) sont conservées telles quelles.</p>
        </section>
      </div>

      {error ? <div className="dg-error-bar" role="alert">{error}</div> : null}

      <div className="modal-footer">
        <span className="footer-note">
          <ShieldCheck size={14} /> Rôle · {guildName}
        </span>
        <div className="form-footer-right">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>Annuler</button>
          <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving}>
            {saving ? <Spinner size={15} /> : <Save size={15} />} {saving ? 'Enregistrement…' : 'Enregistrer le rôle'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
