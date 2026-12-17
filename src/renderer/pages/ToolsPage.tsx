import { useState, type FormEvent } from 'react';
import { CheckCircle2, Globe2, Network, Radar, Search, ShieldCheck, XCircle } from 'lucide-react';
import type { DnsLookupResult, HttpCheckResult, PortCheckResult } from '../../shared/types';
import { formatLatency } from '../lib/format';
import { Spinner } from '../components/ui';

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function ToolError({ message }: { message: string }) {
  return (
    <div className="tool-error" role="alert">
      <XCircle size={15} />
      <span>{message}</span>
    </div>
  );
}

export function ToolsPage() {
  const [dnsHost, setDnsHost] = useState('');
  const [dnsResult, setDnsResult] = useState<DnsLookupResult | null>(null);
  const [dnsError, setDnsError] = useState('');
  const [dnsBusy, setDnsBusy] = useState(false);

  const [portHost, setPortHost] = useState('');
  const [portNumber, setPortNumber] = useState('443');
  const [portResult, setPortResult] = useState<PortCheckResult | null>(null);
  const [portError, setPortError] = useState('');
  const [portBusy, setPortBusy] = useState(false);

  const [httpUrl, setHttpUrl] = useState('');
  const [httpResult, setHttpResult] = useState<HttpCheckResult | null>(null);
  const [httpError, setHttpError] = useState('');
  const [httpBusy, setHttpBusy] = useState(false);

  const runDns = async (event: FormEvent) => {
    event.preventDefault();
    if (dnsBusy || !dnsHost.trim()) return;
    setDnsBusy(true);
    setDnsError('');
    setDnsResult(null);
    try {
      setDnsResult(await window.infra.networkDns(dnsHost.trim()));
    } catch (error) {
      setDnsError(errorText(error, 'La résolution DNS a échoué.'));
    } finally {
      setDnsBusy(false);
    }
  };

  const runPort = async (event: FormEvent) => {
    event.preventDefault();
    if (portBusy || !portHost.trim()) return;
    setPortBusy(true);
    setPortError('');
    setPortResult(null);
    try {
      setPortResult(await window.infra.networkPort(portHost.trim(), Number(portNumber)));
    } catch (error) {
      setPortError(errorText(error, 'Le test du port a échoué.'));
    } finally {
      setPortBusy(false);
    }
  };

  const runHttp = async (event: FormEvent) => {
    event.preventDefault();
    if (httpBusy || !httpUrl.trim()) return;
    setHttpBusy(true);
    setHttpError('');
    setHttpResult(null);
    try {
      setHttpResult(await window.infra.networkHttp(httpUrl.trim()));
    } catch (error) {
      setHttpError(errorText(error, 'La vérification HTTP a échoué.'));
    } finally {
      setHttpBusy(false);
    }
  };

  return (
    <div className="page tools-page">
      <div className="page-hero">
        <div className="page-hero-title">
          <span className="page-title-icon"><Radar size={24} /></span>
          <div>
            <div className="page-eyebrow">Outils · Diagnostic réseau</div>
            <h1>Diagnostic réseau</h1>
            <p>Vérifiez un nom de domaine, un port ou une adresse HTTP depuis ce PC, sans quitter InfraManager.</p>
          </div>
        </div>
      </div>

      <div className="tools-grid">
        <section className="card tool-card">
          <div className="tool-card-head">
            <span className="tool-card-icon"><Globe2 size={19} /></span>
            <div>
              <h2>Résolution DNS</h2>
              <p>Adresses IPv4 et IPv6, alias, serveurs de messagerie et serveurs de noms.</p>
            </div>
          </div>
          <form className="tool-form" onSubmit={runDns}>
            <input
              className="input mono-input"
              type="text"
              value={dnsHost}
              placeholder="exemple.com"
              onChange={(event) => setDnsHost(event.target.value)}
              aria-label="Nom de domaine à résoudre"
              spellCheck={false}
              autoComplete="off"
            />
            <button type="submit" className="btn btn-primary" disabled={dnsBusy || !dnsHost.trim()}>
              {dnsBusy ? <Spinner size={15} /> : <Search size={15} />}
              {dnsBusy ? 'Résolution…' : 'Résoudre'}
            </button>
          </form>
          {dnsError ? <ToolError message={dnsError} /> : null}
          {dnsResult ? (
            <div className="tool-result">
              <div className="tool-result-head">
                <strong>{dnsResult.host}</strong>
                <span>{formatLatency(dnsResult.durationMs)}</span>
              </div>
              {dnsResult.addresses.length > 0 ? (
                <div className="tool-records">
                  {dnsResult.addresses.map((record) => (
                    <div key={`${record.hint}-${record.value}`} className="tool-record">
                      <span className="tool-record-tag">{record.hint ?? 'IP'}</span>
                      <span className="mono">{record.value}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="tool-empty">Aucune adresse IP retournée.</div>
              )}
              {dnsResult.cname ? (
                <div className="tool-record">
                  <span className="tool-record-tag">CNAME</span>
                  <span className="mono">{dnsResult.cname}</span>
                </div>
              ) : null}
              {dnsResult.mail.length > 0 ? (
                <div className="tool-record-group">
                  <span className="tool-record-label">Messagerie</span>
                  {dnsResult.mail.map((record) => (
                    <div key={record.value} className="tool-record">
                      <span className="tool-record-tag">MX</span>
                      <span className="mono">{record.value}</span>
                      {record.hint ? <span className="tool-record-hint">{record.hint}</span> : null}
                    </div>
                  ))}
                </div>
              ) : null}
              {dnsResult.nameServers.length > 0 ? (
                <div className="tool-record-group">
                  <span className="tool-record-label">Serveurs de noms</span>
                  <div className="tool-tags">
                    {dnsResult.nameServers.map((server) => <span key={server} className="tag-chip mono">{server}</span>)}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className="card tool-card">
          <div className="tool-card-head">
            <span className="tool-card-icon"><Network size={19} /></span>
            <div>
              <h2>Test de port TCP</h2>
              <p>Vérifiez qu’un service accepte les connexions sur un hôte et un port.</p>
            </div>
          </div>
          <form className="tool-form tool-form-split" onSubmit={runPort}>
            <input
              className="input mono-input"
              type="text"
              value={portHost}
              placeholder="192.168.1.20 ou vps.exemple.com"
              onChange={(event) => setPortHost(event.target.value)}
              aria-label="Hôte à tester"
              spellCheck={false}
              autoComplete="off"
            />
            <input
              className="input mono-input tool-port-input"
              type="number"
              min={1}
              max={65535}
              value={portNumber}
              onChange={(event) => setPortNumber(event.target.value)}
              aria-label="Port à tester"
            />
            <button type="submit" className="btn btn-primary" disabled={portBusy || !portHost.trim()}>
              {portBusy ? <Spinner size={15} /> : <Search size={15} />}
              {portBusy ? 'Test…' : 'Tester'}
            </button>
          </form>
          {portError ? <ToolError message={portError} /> : null}
          {portResult ? (
            <div className={`tool-result tool-port-result ${portResult.open ? 'is-open' : 'is-closed'}`}>
              <div className="tool-port-status">
                {portResult.open ? <CheckCircle2 size={22} /> : <XCircle size={22} />}
                <div>
                  <strong>{portResult.open ? 'Port ouvert' : 'Port fermé ou filtré'}</strong>
                  <span className="mono">{portResult.host}:{portResult.port}</span>
                </div>
                <span className="tool-port-latency">{formatLatency(portResult.latencyMs)}</span>
              </div>
              <p>{portResult.message}</p>
            </div>
          ) : null}
        </section>

        <section className="card tool-card">
          <div className="tool-card-head">
            <span className="tool-card-icon"><ShieldCheck size={19} /></span>
            <div>
              <h2>Vérification HTTP</h2>
              <p>Code de réponse, latence, serveur et redirection finale.</p>
            </div>
          </div>
          <form className="tool-form" onSubmit={runHttp}>
            <input
              className="input mono-input"
              type="text"
              value={httpUrl}
              placeholder="https://exemple.com/health"
              onChange={(event) => setHttpUrl(event.target.value)}
              aria-label="Adresse HTTP à vérifier"
              spellCheck={false}
              autoComplete="off"
            />
            <button type="submit" className="btn btn-primary" disabled={httpBusy || !httpUrl.trim()}>
              {httpBusy ? <Spinner size={15} /> : <Search size={15} />}
              {httpBusy ? 'Vérification…' : 'Vérifier'}
            </button>
          </form>
          {httpError ? <ToolError message={httpError} /> : null}
          {httpResult ? (
            <div className="tool-result">
              <div className="tool-http-head">
                <span className={`tool-http-code ${httpResult.status >= 200 && httpResult.status < 400 ? 'is-ok' : 'is-warn'}`}>
                  {httpResult.status}
                </span>
                <div className="grow">
                  <strong>{httpResult.statusText || 'Réponse HTTP'}</strong>
                  <span className="mono">{httpResult.finalUrl}</span>
                </div>
                <span className="tool-port-latency">{formatLatency(httpResult.latencyMs)}</span>
              </div>
              <div className="tool-records">
                {httpResult.server ? (
                  <div className="tool-record">
                    <span className="tool-record-tag">Serveur</span>
                    <span className="mono">{httpResult.server}</span>
                  </div>
                ) : null}
                {httpResult.contentType ? (
                  <div className="tool-record">
                    <span className="tool-record-tag">Type</span>
                    <span className="mono">{httpResult.contentType}</span>
                  </div>
                ) : null}
                {httpResult.redirect ? (
                  <div className="tool-record">
                    <span className="tool-record-tag">Redirection</span>
                    <span className="mono">{httpResult.redirect}</span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      </div>

      <div className="tools-note">
        <ShieldCheck size={15} />
        <span>Ces tests partent de ce PC. Ils ne passent par aucun serveur intermédiaire et ne modifient rien sur la cible.</span>
      </div>
    </div>
  );
}
