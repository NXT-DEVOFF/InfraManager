import { Suspense, useState } from 'react';
import {
  Activity,
  Clock,
  Copy,
  Cpu,
  Globe,
  HardDrive,
  MemoryStick,
  Server,
  SquareTerminal,
} from 'lucide-react';
import type { SshData } from '../../../shared/types';
import { Badge, EmptyBlock, Meter, SectionHeader, StatCard } from '../../components/ui';
import { useToast } from '../../components/Toast';
import { formatBytes, formatNumber, formatPercent, formatUptime, pluralize, ratioPercent } from '../../lib/format';
import { lazyNamed } from '../../lib/lazy';
import type { DetailProps } from './types';

// Le terminal et sa bibliothèque d’émulation sont chargés seulement à l’ouverture.
const SshTerminalModal = lazyNamed(() => import('../../components/SshTerminalModal'), 'SshTerminalModal');

export function SshDetail({ integration, data }: DetailProps<SshData>) {
  const pushToast = useToast();
  const [terminalOpen, setTerminalOpen] = useState(false);

  const config = integration.config;
  const username = typeof config.username === 'string' ? config.username : '';
  const host = typeof config.host === 'string' ? config.host : data.hostname;
  const port = config.port !== undefined ? String(config.port) : '22';
  const sshCommand = `ssh -p ${port} ${username ? `${username}@` : ''}${host}`;

  const memPercent = data.memory ? ratioPercent(data.memory.usedBytes, data.memory.totalBytes) : null;
  const loadOne = data.load?.[0];
  const loadRatio = loadOne !== undefined && data.cpuCount && data.cpuCount > 0 ? loadOne / data.cpuCount : null;
  const loadTone = loadRatio === null ? 'info' : loadRatio >= 1.5 ? 'danger' : loadRatio >= 0.8 ? 'warning' : 'success';

  const copyCommand = async () => {
    try {
      await window.infra.copyText(sshCommand);
      pushToast('success', 'Commande SSH copiée', sshCommand);
    } catch (error) {
      pushToast('error', 'Copie impossible', error instanceof Error ? error.message : 'Le presse-papiers n’a pas pu être mis à jour.');
    }
  };

  return (
    <div className="detail-stack">
      <div className="stats-grid">
        <StatCard
          label="Serveur"
          value={<span className="value-clamp" title={data.hostname}>{data.hostname}</span>}
          sub={data.os ?? 'Système Linux'}
          icon={<Server size={18} />}
          tone="success"
        />
        <StatCard
          label="Uptime"
          value={formatUptime(data.uptimeSeconds)}
          sub={data.kernel ? `Noyau ${data.kernel}` : 'Depuis le dernier démarrage'}
          icon={<Clock size={18} />}
          tone="info"
        />
        <StatCard
          label="Charge système"
          value={loadOne !== undefined ? formatNumber(loadOne, 2) : '—'}
          sub={data.load ? `5 min ${formatNumber(data.load[1], 2)} · 15 min ${formatNumber(data.load[2], 2)}${data.cpuCount ? ` · ${data.cpuCount} vCPU` : ''}` : 'Charge non communiquée'}
          icon={<Activity size={18} />}
          tone={loadTone}
        />
        <StatCard
          label="Mémoire utilisée"
          value={memPercent !== null ? formatPercent(memPercent) : '—'}
          sub={data.memory ? `${formatBytes(data.memory.usedBytes)} sur ${formatBytes(data.memory.totalBytes)}` : 'Mémoire non communiquée'}
          icon={<MemoryStick size={18} />}
          tone={(memPercent ?? 0) >= 90 ? 'danger' : (memPercent ?? 0) >= 75 ? 'warning' : 'success'}
        />
      </div>

      <div className="ssh-grid">
        <section className="card ssh-resources-card">
          <SectionHeader
            title="Ressources système"
            subtitle="Métriques lues en direct via une commande SSH en lecture seule."
            icon={<Cpu size={17} />}
          />
          <div className="ssh-mem-block">
            <div className="metric-bar-head">
              <span className="metric-bar-label">Mémoire vive</span>
              <span className="metric-bar-value">
                {data.memory ? `${formatBytes(data.memory.usedBytes)} / ${formatBytes(data.memory.totalBytes)} (${formatPercent(memPercent)})` : 'Non communiquée'}
              </span>
            </div>
            <Meter percent={memPercent} thin />
            {data.memory ? <div className="metric-bar-sub">{formatBytes(data.memory.availableBytes)} disponibles</div> : null}
          </div>

          <div className="ssh-disks">
            <div className="ssh-subtitle"><HardDrive size={15} /> Systèmes de fichiers</div>
            {data.disks.length === 0 ? (
              <EmptyBlock
                icon={<HardDrive size={20} />}
                title="Aucune partition retournée"
                text="La commande df n’a renvoyé aucun système de fichiers lisible sur ce serveur."
              />
            ) : (
              data.disks.map((disk) => (
                <div key={`${disk.filesystem}:${disk.mount}`} className="disk-row">
                  <div className="disk-row-head">
                    <div className="disk-identity">
                      <span className="disk-mount">{disk.mount}</span>
                      <span className="disk-fs mono" title={disk.filesystem}>{disk.filesystem}</span>
                    </div>
                    <span className="disk-usage">{formatPercent(disk.usePercent)}</span>
                  </div>
                  <Meter percent={disk.usePercent} thin />
                  <div className="disk-row-foot">
                    <span>{formatBytes(disk.usedBytes)} utilisés sur {formatBytes(disk.sizeBytes)}</span>
                    <span>{formatBytes(disk.availableBytes)} libres</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <div className="ssh-side">
          <section className="card ssh-access-card">
            <SectionHeader
              title="Accès et terminal"
              subtitle="Ouvrez une session interactive directement dans InfraManager."
              icon={<SquareTerminal size={17} />}
            />
            <div className="ssh-identity-list">
              <div className="ssh-identity-row">
                <span className="ssh-identity-label">Système</span>
                <span className="ssh-identity-value">{data.os ?? 'Non communiqué'}</span>
              </div>
              <div className="ssh-identity-row">
                <span className="ssh-identity-label">Noyau</span>
                <span className="ssh-identity-value mono">{data.kernel ?? '—'}</span>
              </div>
              <div className="ssh-identity-row">
                <span className="ssh-identity-label">Cible SSH</span>
                <span className="ssh-identity-value mono">{sshCommand}</span>
              </div>
              <div className="ssh-identity-row">
                <span className="ssh-identity-label">Processeurs</span>
                <span className="ssh-identity-value">{data.cpuCount ? pluralize(data.cpuCount, 'vCPU') : '—'}{data.load ? ` · charge ${formatNumber(data.load[0], 2)} / ${formatNumber(data.load[1], 2)} / ${formatNumber(data.load[2], 2)}` : ''}</span>
              </div>
              <div className="ssh-identity-row">
                <span className="ssh-identity-label">Adresses IP</span>
                <div className="ip-chips">
                  {data.ips.length === 0 ? (
                    <span className="muted-text">Aucune adresse retournée</span>
                  ) : (
                    data.ips.map((ip) => (
                      <Badge key={ip} tone="neutral" icon={<Globe size={12} />}>
                        <span className="mono">{ip}</span>
                      </Badge>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="terminal-preview" aria-hidden="true">
              <div className="terminal-preview-bar">
                <span /><span /><span />
                <em>{username || 'user'}@{data.hostname}</em>
              </div>
              <div className="terminal-preview-body">
                <div><span className="tp-green">{username || 'user'}@{data.hostname}</span><span className="tp-blue">:~$</span> <span className="tp-dim">uptime -p</span></div>
                <div className="tp-dim">up {formatUptime(data.uptimeSeconds)}</div>
                <div><span className="tp-green">{username || 'user'}@{data.hostname}</span><span className="tp-blue">:~$</span> <span className="tp-cursor">▍</span></div>
              </div>
            </div>

            <div className="ssh-actions">
              <button type="button" className="btn btn-primary" onClick={() => setTerminalOpen(true)}>
                <SquareTerminal size={16} /> Ouvrir un terminal
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => void copyCommand()}>
                <Copy size={15} /> Copier la commande SSH
              </button>
            </div>
            <p className="ssh-security-note">
              La connexion utilise directement votre clé ou votre mot de passe chiffré. Aucun mot de passe n’est écrit dans le terminal.
            </p>
          </section>
        </div>
      </div>

      {terminalOpen ? (
        <Suspense fallback={null}>
          <SshTerminalModal integration={integration} onClose={() => setTerminalOpen(false)} />
        </Suspense>
      ) : null}
    </div>
  );
}
