// Data-quality contract. Every data provider reports what its data really is; real-time decisions
// (qualifying a setup, buy tickets, auto exits, pricing an extended-hours sell) are allowed only on
// data that is real-time AND consolidated (all US exchanges / NBBO-grade). Delayed or partial data
// can still be viewed, never acted on. The 7 entry-gate checks themselves are not changed.

export const QUALITY_LABEL = {
  ok: 'REAL-TIME',
  partial: 'PARTIAL',
  delayed: 'DELAYED',
  verifying: 'VERIFYING',
  unavailable: 'NO DATA',
  simulated: 'SIMULATED',
};

/**
 * @param {'ok'|'partial'|'delayed'|'verifying'|'unavailable'|'simulated'} status
 * @param {{source: string, feed?: string, reason?: string}} info
 */
export function quality(status, { source, feed = '', reason = '' }) {
  return {
    status,
    label: QUALITY_LABEL[status],
    source,
    feed,
    reason,
    realtime: status === 'ok' || status === 'partial' || status === 'verifying',
    // Simulated (demo) data keeps its original behavior: it is not delayed market data.
    decisionGrade: status === 'ok' || status === 'simulated',
  };
}

/** Quality of a provider right now (test doubles without dataQuality() count as decision-grade). */
export function qualityOf(provider) {
  return typeof provider?.dataQuality === 'function'
    ? provider.dataQuality()
    : quality('ok', { source: provider?.name || 'unknown' });
}

/** Overlay on an evaluated gate: on non-decision-grade data nothing qualifies (checks untouched). */
export function lockOnData(gate, q) {
  if (!q || q.decisionGrade) return gate;
  return {
    ...gate,
    qualified: false,
    dataLocked: true,
    action: gate.excluded ? gate.action : 'WAIT',
    statusText: `DATA LOCK (${q.label}) — buying stays locked until the data source is real-time and consolidated. ${gate.statusText}`,
  };
}

/** One-line warning for the scanner's warning bar. */
export function qualityWarning(q) {
  if (!q || q.decisionGrade) return null;
  return `DATA ${q.label} (${q.source}${q.feed ? ` · ${q.feed}` : ''}) — ${q.reason} Buying and auto exits are locked.`;
}
