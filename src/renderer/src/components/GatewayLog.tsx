import type { GatewayRequestLog } from '../../../shared/types'
import { makeT } from '../i18n'

const L = makeT({
  'Log request terakhir': 'Recent request log',
  '{n} request tersimpan (runtime)': '{n} requests stored (runtime)',
  'Belum ada request gateway.': 'No gateway requests yet.'
})

/** Tabel ringkas log request gateway terakhir (runtime, maks 15 baris). */
export function GatewayLog({ requests }: { requests: GatewayRequestLog[] }) {
  const lang = document.documentElement.lang === 'en' ? 'en-US' : 'id-ID'
  return (
    <div className="gw-log">
      <div className="gw-log-head">
        <strong>{L('Log request terakhir')}</strong>
        <span className="settings-note" style={{ margin: 0 }}>
          {L('{n} request tersimpan (runtime)', { n: requests.length })}
        </span>
      </div>
      {requests.length === 0 ? (
        <p className="settings-note" style={{ margin: 0 }}>
          {L('Belum ada request gateway.')}
        </p>
      ) : (
        <div className="gw-log-rows">
          {requests.slice(0, 15).map((r, i) => (
            <div className={`gw-log-row${r.ok ? '' : ' is-err'}`} key={`${r.at}:${i}`}>
              <span className="gw-log-time">{new Date(r.at).toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              <span className="gw-log-ep">{r.endpoint}</span>
              <span className="gw-log-key" title={r.keyLabel}>
                {r.keyLabel}
              </span>
              <span className="gw-log-status">{r.status}</span>
              <span className="gw-log-ms">{r.ms} ms</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
